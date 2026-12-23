/**
 * Cross-instance rate-limit store for security-sensitive limiters (#1096).
 *
 * Counters live in `rate_limit_counters` in the relay's own database, so every
 * instance behind the load balancer counts against the same budget. Each
 * increment is one upsert on the primary key `(limiter, key)`:
 *   - time: O(log N) per call (B-tree lookup), N = tracked keys
 *   - space: O(N) rows; expired rows are removed by `sweepExpired`
 * The upsert is a single statement, so concurrent instances cannot lose updates.
 *
 * Store outages are not swallowed here. `increment` rethrows after counting the
 * failure, and the limiter wrapper in rateLimit.ts decides the policy (fail closed).
 */

import { sql, type Kysely } from "kysely";
import type { Store, ClientRateLimitInfo, Options } from "express-rate-limit";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { rateLimitDecisions, rateLimitStoreErrors } from "./metrics.js";

const SWEEP_INTERVAL_MS = 60_000;

/**
 * Outage policy for security-sensitive limiters: when the shared store fails,
 * the request is refused with 503 rather than admitted uncounted. A store
 * outage therefore never raises the effective limit.
 */
export function failClosedOnStoreError(limiter: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) =>
    limiter(req, res, (err?: unknown) => {
      if (!err) return next();
      res
        .set("Retry-After", "1")
        .status(503)
        .json({ error: "Rate limiting unavailable, please retry shortly" });
    });
}

export async function ensureSharedRateLimitSchema(db: Kysely<any>): Promise<void> {
  await sql`CREATE TABLE IF NOT EXISTS rate_limit_counters (
    limiter TEXT NOT NULL,
    key TEXT NOT NULL,
    hits INTEGER NOT NULL,
    reset_at_ms BIGINT NOT NULL,
    PRIMARY KEY (limiter, key)
  )`.execute(db);
  await sql`CREATE INDEX IF NOT EXISTS idx_rate_limit_counters_reset
    ON rate_limit_counters (reset_at_ms)`.execute(db);
}

export async function sweepExpiredRateLimitCounters(
  db: Kysely<any>,
  now: number = Date.now(),
): Promise<void> {
  await sql`DELETE FROM rate_limit_counters WHERE reset_at_ms <= ${now}`.execute(db);
}

export class SharedRateLimitStore implements Store {
  private options!: Options;
  private schemaReady: Promise<void> | null = null;

  constructor(
    private readonly db: Kysely<any>,
    readonly limiterName: string,
    private readonly max: number,
  ) {}

  init(options: Options): void {
    this.options = options;
  }

  private ready(): Promise<void> {
    this.schemaReady ??= ensureSharedRateLimitSchema(this.db).catch((err) => {
      this.schemaReady = null;
      throw err;
    });
    return this.schemaReady;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const now = Date.now();
    const windowMs = this.options.windowMs;
    const resetAt = now + windowMs;
    try {
      await this.ready();
      const result = await sql<{ hits: number; reset_at_ms: number }>`
        INSERT INTO rate_limit_counters (limiter, key, hits, reset_at_ms)
        VALUES (${this.limiterName}, ${key}, 1, ${resetAt})
        ON CONFLICT (limiter, key) DO UPDATE SET
          hits = CASE WHEN rate_limit_counters.reset_at_ms > ${now}
                      THEN rate_limit_counters.hits + 1 ELSE 1 END,
          reset_at_ms = CASE WHEN rate_limit_counters.reset_at_ms > ${now}
                             THEN rate_limit_counters.reset_at_ms
                             ELSE excluded.reset_at_ms END
        RETURNING hits, reset_at_ms`.execute(this.db);
      const row = result.rows[0];
      const totalHits = Number(row.hits);
      rateLimitDecisions.inc({
        limiter: this.limiterName,
        decision: totalHits > this.max ? "blocked" : "allowed",
      });
      return { totalHits, resetTime: new Date(Number(row.reset_at_ms)) };
    } catch (err) {
      rateLimitStoreErrors.inc({ limiter: this.limiterName });
      throw err;
    }
  }

  async decrement(key: string): Promise<void> {
    await sql`UPDATE rate_limit_counters SET hits = hits - 1
      WHERE limiter = ${this.limiterName} AND key = ${key} AND hits > 0`.execute(this.db);
  }

  async resetKey(key: string): Promise<void> {
    await sql`DELETE FROM rate_limit_counters
      WHERE limiter = ${this.limiterName} AND key = ${key}`.execute(this.db);
  }
}

/**
 * One sweeper per database handle, shared by every limiter that uses it.
 * unref'd so it never keeps the process alive.
 */
const sweptHandles = new WeakSet<Kysely<any>>();

export function startSharedRateLimitSweeper(db: Kysely<any>): void {
  if (sweptHandles.has(db)) return;
  sweptHandles.add(db);
  setInterval(() => {
    sweepExpiredRateLimitCounters(db).catch(() => {
      // A missed sweep only delays cleanup; the next tick retries.
    });
  }, SWEEP_INTERVAL_MS).unref();
}
