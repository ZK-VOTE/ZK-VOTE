/**
 * Rate Limiting Middleware
 *
 * Provides rate limiting with IP hashing for privacy.
 * Disabled in test mode (RELAYER_TEST_MODE=true) to allow test suite to run without rate limit interference.
 */

import rateLimit from "express-rate-limit";
import type {
  Store,
  ClientRateLimitInfo,
  Options as RateLimitOptions,
} from "express-rate-limit";
import slowDown from "express-slow-down";
import crypto from "crypto";
import cluster from "node:cluster";
import type { Request, Response, NextFunction, RequestHandler } from "express";
import { config } from "../config.js";
import { log } from "../services/logger.js";
import { ClusterRateLimitStore } from "../services/cluster.js";
import { kysely } from "../services/kysely.js";
import {
  SharedRateLimitStore,
  failClosedOnStoreError,
  startSharedRateLimitSweeper,
} from "../services/sharedRateLimitStore.js";
import { isCriticalRequest } from "../priority/priorityConfig.js";
import {
  membershipRegistrationLimited,
  rate_limit_store_size,
  rateLimitRejectionsTotal,
} from "../services/metrics.js";

const isTestMode = process.env.RELAYER_TEST_MODE === "true";
const METRIC_LIMITER_LABELS = new Set([
  "vote",
  "query",
  "ipfsUpload",
  "ipfsRead",
  "payment",
  "claim",
  "commitment-registration",
  "other",
]);

// Maximum tracked keys per limiter before LRU eviction (#598). Bounded so a
// per-IP flood cannot grow the default MemoryStore without limit and OOM the
// relayer; the oldest idle buckets are evicted first.
export const RATE_LIMIT_MAX_KEYS =
  Number(process.env.RATE_LIMIT_MAX_KEYS ?? 10000) || 10000;

const boundedStores = new Map<string, BoundedMemoryStore>();

/**
 * Bounded in-process rate-limit store with LRU eviction (#598).
 *
 * express-rate-limit's default MemoryStore never evicts keys, so a flood of
 * distinct IPs (or hashed wallet buckets) grows memory without bound. This
 * store mirrors the MemoryStore semantics (sliding window hit counts) but
 * caps the key count and reports its size to `zkvote_rate_limit_store_size`.
 */
export class BoundedMemoryStore implements Store {
  readonly limiterName: string;
  private options!: RateLimitOptions;
  private hits = new Map<string, { totalHits: number; resetTime: Date }>();
  private readonly maxKeys: number;

  constructor(limiterName: string, maxKeys: number = RATE_LIMIT_MAX_KEYS) {
    this.limiterName = limiterName;
    this.maxKeys = maxKeys;
  }

  init(options: RateLimitOptions): void {
    this.options = options;
  }

  private touch(key: string): void {
    // Refresh LRU order: re-insert so the oldest entry is always first.
    const entry = this.hits.get(key);
    if (entry) {
      this.hits.delete(key);
      this.hits.set(key, entry);
    }
  }

  private evictIfNeeded(): number {
    let evicted = 0;
    while (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next();
      if (oldest.done) break;
      this.hits.delete(oldest.value);
      evicted++;
    }
    return evicted;
  }

  private syncGauge(): void {
    try {
      let total = 0;
      for (const s of boundedStores.values()) total += s.size;
      rate_limit_store_size.set(total);
    } catch {
      // metrics registry may be unavailable in unit tests
    }
  }

  get size(): number {
    return this.hits.size;
  }

  async increment(key: string): Promise<ClientRateLimitInfo> {
    const windowMs = this.options?.windowMs ?? 60_000;
    const now = Date.now();
    const existing = this.hits.get(key);
    if (existing && existing.resetTime.getTime() > now) {
      existing.totalHits++;
      this.touch(key);
      this.syncGauge();
      return { totalHits: existing.totalHits, resetTime: existing.resetTime };
    }
    if (existing) this.hits.delete(key);
    const resetTime = new Date(now + windowMs);
    this.hits.set(key, { totalHits: 1, resetTime });
    const evicted = this.evictIfNeeded();
    if (evicted > 0) {
      log("warn", "rate_limit_store_evicted", {
        limiter: this.limiterName,
        evicted,
        size: this.hits.size,
        maxKeys: this.maxKeys,
      });
    }
    this.syncGauge();
    return { totalHits: 1, resetTime };
  }

  async decrement(key: string): Promise<void> {
    const entry = this.hits.get(key);
    if (entry && entry.totalHits > 0) entry.totalHits--;
  }

  async resetKey(key: string): Promise<void> {
    this.hits.delete(key);
    this.syncGauge();
  }
}

/** Total tracked keys across all bounded in-process limiters. */
export function getBoundedRateLimitStoreSize(): number {
  let total = 0;
  for (const s of boundedStores.values()) total += s.size;
  return total;
}

// Exposed for JobScheduler's `rate_limit:maintenance` tick without creating
// a middleware <-> scheduler import cycle.
(globalThis as { __rateLimitStoreSize?: () => number }).__rateLimitStoreSize =
  getBoundedRateLimitStoreSize;

function getStore(name: string) {
  if (config.clusterEnabled && cluster.isWorker) {
    return new ClusterRateLimitStore(name);
  }
  let store = boundedStores.get(name);
  if (!store) {
    store = new BoundedMemoryStore(name);
    boundedStores.set(name, store);
  }
  return store;
}

// Security-sensitive limiters count in the shared database when RATE_LIMIT_STORE=database,
// so every instance enforces one budget (#1096). Best-effort limiters keep getStore().
function getSecureStore(name: string, max: number) {
  if (config.rateLimitStore === "database") {
    startSharedRateLimitSweeper(kysely);
    return new SharedRateLimitStore(kysely, name, max);
  }
  return getStore(name);
}

// N11 hardening: RELAYER_TEST_MODE neuters auth + rate limits AND stubs the
// relayer keypair (stellar.ts). Refusing to start in this configuration in
// production prevents a post-foothold env flip from silently breaking every
// guardrail at the next restart.
if (process.env.NODE_ENV === "production" && isTestMode) {
  console.error(
    "[fatal] RELAYER_TEST_MODE=true is forbidden when NODE_ENV=production",
  );
  process.exit(1);
}

// CORS hardening: exact-match allowlist; no wildcards in production.
const corsOriginList = String(config.corsOrigins || "*")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

if (process.env.NODE_ENV === "production" && corsOriginList.includes("*")) {
  console.error(
    "[fatal] CORS_ORIGIN='*' is forbidden when NODE_ENV=production",
  );
  process.exit(1);
}

/**
 * Strict CORS options for the `cors` middleware.
 * Validates against an exact list, restricts methods/headers, caches preflight.
 */
export const corsOptions = {
  origin(
    origin: string | undefined,
    callback: (err: Error | null, allow?: unknown) => void,
  ): void {
    if (!origin) {
      callback(null, true);
      return;
    }
    if (corsOriginList.includes("*") && process.env.NODE_ENV !== "production") {
      callback(null, true);
      return;
    }
    if (corsOriginList.includes(origin)) {
      callback(null, true);
      return;
    }
    log("warn", "cors_origin_rejected", { origin });
    callback(new Error(`Origin "${origin}" is not allowed by CORS`));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "X-Wallet-Address",
    "X-CSRF-Token",
  ],
  credentials: true,
  maxAge: 3600,
};

/**
 * No-op middleware for test mode - skips rate limiting
 */
const noopMiddleware = (_req: Request, _res: Response, next: NextFunction) =>
  next();

/**
 * Hash an IP address to avoid storing raw IPs
 */
function hashIp(ip: string | undefined): string {
  return crypto
    .createHash("sha256")
    .update(ip || "")
    .digest("hex");
}

/**
 * Key generator for rate limiters - uses hashed IP
 */
const keyGenerator = (req: Express.Request): string =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hashIp((req as any).ip || "");

// ============================================
// PER-ENDPOINT METRICS (#193)
// ============================================

interface RateLimitMetricEntry {
  total: number;
  blocked: number;
}

const rateLimitMetrics: Record<string, RateLimitMetricEntry> = {};
const observedRateLimitKeys = new Map<string, number>();
const RATE_LIMIT_OBSERVATION_TTL_MS = 60_000;
const MAX_OBSERVED_RATE_LIMIT_KEYS = 50_000;
let lastRateLimitKeySweep = 0;

function recordRequest(name: string): void {
  const entry = (rateLimitMetrics[name] ??= { total: 0, blocked: 0 });
  entry.total++;
}

function recordBlocked(name: string): void {
  const entry = (rateLimitMetrics[name] ??= { total: 0, blocked: 0 });
  entry.blocked++;
}

export function updateRateLimitStoreMetric(now = Date.now()): number {
  if (now - lastRateLimitKeySweep >= 10_000) {
    for (const [key, expiresAt] of observedRateLimitKeys) {
      if (expiresAt <= now) observedRateLimitKeys.delete(key);
    }
    lastRateLimitKeySweep = now;
  }
  rate_limit_store_size.set(observedRateLimitKeys.size);
  return observedRateLimitKeys.size;
}

function recordObservedRateLimitKey(name: string, req: Request): void {
  const now = Date.now();
  updateRateLimitStoreMetric(now);

  const wallet =
    (req as any).body?.walletAddress || req.headers["x-wallet-address"];
  const principal = wallet
    ? `wallet:${String(wallet)}`
    : `ip:${String(req.ip || "")}`;
  const key = `${name}:${crypto.createHash("sha256").update(principal).digest("hex")}`;
  if (observedRateLimitKeys.has(key) || observedRateLimitKeys.size < MAX_OBSERVED_RATE_LIMIT_KEYS) {
    observedRateLimitKeys.set(key, now + RATE_LIMIT_OBSERVATION_TTL_MS);
  }
  updateRateLimitStoreMetric(now);
}

/**
 * Get per-limiter request/block counts (in-process, resets on restart).
 * Surfaced via GET /health for authenticated callers.
 */
export function getRateLimitMetrics(): Record<
  string,
  RateLimitMetricEntry & { blockRate: number }
> {
  const out: Record<string, RateLimitMetricEntry & { blockRate: number }> = {};
  for (const [name, m] of Object.entries(rateLimitMetrics)) {
    out[name] = {
      ...m,
      blockRate:
        m.total > 0 ? Math.round((m.blocked / m.total) * 100) / 100 : 0,
    };
  }
  return out;
}

/**
 * Wrap a limiter to count every request that passes through it (allowed or blocked).
 */
function withMetrics(name: string, limiter: RequestHandler): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    recordRequest(name);
    recordObservedRateLimitKey(name, req);
    limiter(req, res, next);
  };
}

/**
 * Build a 429 handler that includes structured rate-limit info in the body
 * (limit/remaining/retryAfter/resetTime), on top of the standard headers
 * express-rate-limit already sets (RateLimit-*, X-RateLimit-*, Retry-After).
 */
function makeHandler(name: string, message: string) {
  return (req: Request, res: Response): void => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const info = (req as any).rateLimit as
      | { limit: number; remaining: number; resetTime?: Date }
      | undefined;
    const resetTime = info?.resetTime;
    const retryAfter = resetTime
      ? Math.max(0, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
      : 60;

    recordBlocked(name);
    rateLimitRejectionsTotal.inc({
      limiter: METRIC_LIMITER_LABELS.has(name) ? name : "other",
    });
    log("warn", "rate_limit_exceeded", { limiter: name, path: req.path });

    res.status(429).json({
      error: message,
      limiter: name,
      limit: info?.limit,
      remaining: info?.remaining ?? 0,
      retryAfter,
      resetTime: resetTime ? resetTime.toISOString() : undefined,
    });
  };
}

/**
 * Shared header config: both the modern RateLimit-* (draft-6) headers and the
 * legacy X-RateLimit-* headers are sent, since API consumers may expect either.
 */
const headerOptions = {
  standardHeaders: true as const,
  legacyHeaders: true,
};

/**
 * Key generator for wallet address rate limiter
 *
 * Wallet-only: no IP fallback. Anonymous relay/Tor clients share egress IPs,
 * so keying on IP would both leak linkability and false-positive under the
 * MPC submitter / cover-traffic scheduler.
 */
const walletKeyGenerator = (req: Express.Request): string => {
  const wallet =
    (req as any).body?.walletAddress ||
    (req as any).headers?.["x-wallet-address"] ||
    "";
  return crypto.createHash("sha256").update(String(wallet)).digest("hex");
};

/**
 * Rate limiter for vote submissions per wallet address
 * Default 5 per minute per wallet address
 *
 * NOTE (#131): this and every limiter below use express-rate-limit's default
 * in-memory MemoryStore (or ClusterRateLimitStore when RELAYER_CLUSTER is
 * enabled, which only shares state across worker processes on the *same*
 * host). Neither is a true distributed store: when the backend runs as
 * multiple separate instances behind a load balancer (e.g. Fly.io scaling
 * across machines), each instance still counts independently, so the
 * effective limit is multiplied by the instance count. Fixing that requires
 * a shared external store (e.g. Redis via `rate-limit-redis`), which is a
 * new runtime dependency and real infra work — intentionally out of scope
 * for this pass. What's included here instead: both limiters now emit the
 * standard `RateLimit-*` headers plus the legacy `X-RateLimit-Remaining` /
 * `X-RateLimit-Reset` headers (previously only some limiters set the legacy
 * form), so clients can see and react to their remaining budget regardless
 * of which store ends up backing this later.
 */
export const walletRateLimiter = isTestMode
  ? noopMiddleware
  : withMetrics(
      "wallet",
      failClosedOnStoreError(
      rateLimit({
        windowMs: 60 * 1000,
        max: 5,
        message: {
          error:
            "Too many proof submissions for this wallet address, please try again later",
        },
        standardHeaders: true,
        legacyHeaders: true,
        keyGenerator: walletKeyGenerator,
        store: getSecureStore("wallet", 5),
      }),
      ),
    );

/**
 * Rate limiter for vote submissions
 * 10 votes per minute per wallet
 */
export const voteLimiter = isTestMode
  ? noopMiddleware
  : withMetrics(
      "vote",
      failClosedOnStoreError(
        rateLimit({
          windowMs: 60 * 1000, // 1 minute
          max: 10,
          ...headerOptions,
          store: getSecureStore("vote", 10),
          keyGenerator: walletKeyGenerator,
          handler: makeHandler(
            "vote",
            "Too many vote requests, please try again later",
          ),
        }),
      ),
    );

/**
 * Rate limiter for general queries
 * 60 requests per minute per IP
 */
export const queryLimiter = isTestMode
  ? noopMiddleware
  : withMetrics(
      "query",
      rateLimit({
        windowMs: 60 * 1000, // 1 minute
        max: 60,
        ...headerOptions,
        store: getStore("query"),
        keyGenerator,
        handler: makeHandler(
          "query",
          "Too many requests, please try again later",
        ),
      }),
    );

/**
 * Rate limiter for IPFS uploads
 * 10 uploads per minute per IP
 */
export const ipfsUploadLimiter = isTestMode
  ? noopMiddleware
  : withMetrics(
      "ipfsUpload",
      rateLimit({
        windowMs: 60 * 1000, // 1 minute
        max: 10,
        ...headerOptions,
        store: getStore("ipfsUpload"),
        keyGenerator,
        handler: makeHandler(
          "ipfsUpload",
          "Too many upload requests, please try again later",
        ),
      }),
    );

/**
 * Rate limiter for IPFS reads (more generous, cached content)
 * 200 reads per minute per IP
 */
export const ipfsReadLimiter = isTestMode
  ? noopMiddleware
  : withMetrics(
      "ipfsRead",
      rateLimit({
        windowMs: 60 * 1000, // 1 minute
        max: 200,
        ...headerOptions,
        store: getStore("ipfsRead"),
        keyGenerator,
        handler: makeHandler(
          "ipfsRead",
          "Too many requests, please try again later",
        ),
      }),
    );

/**
 * Rate limiter for comment submissions
 * 20 comments per minute per IP
 */
export const commentLimiter = isTestMode
  ? noopMiddleware
  : withMetrics(
      "comment",
      rateLimit({
        windowMs: 60 * 1000, // 1 minute
        max: 20,
        ...headerOptions,
        store: getStore("comment"),
        keyGenerator,
        handler: makeHandler(
          "comment",
          "Too many comment requests, please try again later",
        ),
      }),
    );

/**
 * Graduated throttling — applied globally, ahead of the per-route hard limiters.
 * Adds an increasing delay once a client crosses 40 requests/minute, capped at
 * 3s, so clients slow down before they get hard-blocked by a route's limiter.
 */
export const graduatedSlowDown = isTestMode
  ? noopMiddleware
  : slowDown({
      windowMs: 60 * 1000,
      delayAfter: 40,
      delayMs: (used: number) => Math.min((used - 40) * 100, 3000),
      maxDelayMs: 3000,
      store: getStore("slowDown") as any,
      keyGenerator,
      validate: { delayMs: false },
      // A comment/query burst must not consume a vote's global slowdown
      // budget. Vote endpoints retain their stricter wallet + vote limiters.
      skip: (req) => isCriticalRequest(req.method, req.path),
    });

/**
 * Rate limiter for vote-to-earn claim submissions
 * 10 claims per minute per wallet (same as vote, anonymity-sensitive)
 */
export const claimLimiter = isTestMode
  ? noopMiddleware
  : failClosedOnStoreError(
      rateLimit({
        windowMs: 60 * 1000, // 1 minute
        max: 10,
        message: { error: "Too many claim requests, please try again later" },
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: walletKeyGenerator,
        store: getSecureStore("claim", 10),
      }),
    );

/**
 * Rate limiter for blind signature issuance (end-to-end RSA blind-signature
 * credentials). Limit is intentionally strict to prevent signature farming:
 * each voter should only need one blind signature per election/campaign.
 * Keyed by wallet address so rate limit buckets are tied to a pseudonymous
 * identity, never the raw IP.
 */
export const blindSignLimiter = isTestMode
  ? noopMiddleware
  : failClosedOnStoreError(
        rateLimit({
          windowMs: 60 * 1000, // 1 minute
          max: 5,
          message: {
            error: "Too many blind signature requests, please try again later",
          },
          store: getSecureStore("blindSign", 5),
          standardHeaders: true,
          legacyHeaders: false,
          keyGenerator: walletKeyGenerator,
        }),
      );

// ============================================
// PER-MEMBER RATE LIMITING (#371)
// ============================================

/**
 * Key generator for per-member limiters. Uses the explicit `caller` address
 * from the request body (the member registering a commitment), falling back
 * to the wallet address header and finally to a hashed IP.
 */
const memberKeyGenerator = (req: Express.Request): string => {
  const member =
    (req as any).body?.caller ||
    (req as any).body?.walletAddress ||
    (req as any).headers?.["x-wallet-address"] ||
    (req as any).ip ||
    "";
  return crypto.createHash("sha256").update(String(member)).digest("hex");
};

interface PerMemberLimiterOptions {
  name: string;
  max: number;
  windowMs: number;
  message: string;
  onBlocked?: (req: Request, res: Response) => void;
}

/**
 * Build a per-member rate limiter (exports the `commitmentRegistrationLimiter`
 * singleton below). Exported as a factory so the {@link #371} route tests can
 * exercise real limiting behavior with a small window without test mode.
 */
export function createPerMemberLimiter(
  opts: PerMemberLimiterOptions,
): RequestHandler {
  const structuredHandler = makeHandler(opts.name, opts.message);
  return withMetrics(
    opts.name,
    failClosedOnStoreError(
      rateLimit({
        windowMs: opts.windowMs,
        max: opts.max,
        ...headerOptions,
        store: getSecureStore(opts.name, opts.max),
        keyGenerator: memberKeyGenerator,
        handler: (req, res) => {
          opts.onBlocked?.(req, res);
          structuredHandler(req, res);
        },
      }),
    ),
  );
}

/**
 * Rate limiter for commitment registration submissions, keyed per member.
 * Config-driven (COMMITMENT_REGISTRATION_RATE_LIMIT /
 * COMMITMENT_REGISTRATION_RATE_WINDOW_MS); mirrors the on-chain per-member
 * cooldown in the membership-tree contract (#371).
 */
export const commitmentRegistrationLimiter = isTestMode
  ? noopMiddleware
  : createPerMemberLimiter({
      name: "commitmentRegistration",
      max: config.commitmentRegistrationRateLimit,
      windowMs: config.commitmentRegistrationRateWindowMs,
      message:
        "Too many commitment registrations for this member, please try again later",
      onBlocked: () =>
        membershipRegistrationLimited.inc({ reason: "api_rate_limit" }),
    });

/**
 * Rate limiter for tally proof verification requests.
 * Verification is public (any observer can check final tallies), but the
 * endpoint performs expensive SNARK/pairing checks, so it is still capped.
 */
export const verifyTallyProofLimiter = isTestMode
  ? noopMiddleware
  : withMetrics(
      "verifyTallyProof",
      failClosedOnStoreError(
        rateLimit({
          windowMs: 60 * 1000, // 1 minute
          max: 30,
          ...headerOptions,
          store: getSecureStore("verifyTallyProof", 30),
          keyGenerator,
          handler: makeHandler(
            "verifyTallyProof",
            "Too many tally proof verification requests, please try again later",
          ),
        }),
      ),
    );

// ============================================
// COST-BASED RATE LIMITING (#525)
// ============================================

/**
 * Cost-based rate limiter for batch operations that amplify a single HTTP
 * request into multiple operations. Prevents bypass of per-IP limits via
 * batch endpoints (e.g., POST /pay/batch with 100 ops counts as 100 cost).
 *
 * Usage:
 *   router.post('/pay/batch', costBasedLimiter({ maxCost: 100 }), handler)
 *
 * The handler must call req.rateLimit.cost(n) to set the cost for the request.
 */
export function costBasedLimiter(opts: {
  name: string;
  maxCost: number;
  windowMs: number;
  message: string;
}): RequestHandler {
  const costTracking = new Map<string, { cost: number; resetTime: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key = keyGenerator(req);
    const now = Date.now();
    const windowEnd = now + opts.windowMs;

    // Clean up expired entries
    for (const [k, v] of costTracking.entries()) {
      if (v.resetTime < now) {
        costTracking.delete(k);
      }
    }

    // Get or create tracking entry
    let entry = costTracking.get(key);
    if (!entry || entry.resetTime < now) {
      entry = { cost: 0, resetTime: windowEnd };
      costTracking.set(key, entry);
    }

    // Attach cost function to request
    (req as any).rateLimit = {
      ...(req as any).rateLimit,
      cost: (n: number) => {
        if (!entry) return;
        entry.cost += n;
        recordRequest(opts.name);

        // Check if over limit
        if (entry.cost > opts.maxCost) {
          recordBlocked(opts.name);
          const retryAfter = Math.ceil((entry.resetTime - Date.now()) / 1000);
          log("warn", "cost_rate_limit_exceeded", {
            limiter: opts.name,
            path: req.path,
            cost: entry.cost,
            maxCost: opts.maxCost,
          });

          res.status(429).json({
            error: opts.message,
            limiter: opts.name,
            cost: entry.cost,
            maxCost: opts.maxCost,
            retryAfter,
            resetTime: new Date(entry.resetTime).toISOString(),
          });
          return true; // Blocked
        }
        return false; // Not blocked
      },
    };

    next();
  };
}

/**
 * Cost-based limiter for payment batch operations.
 * Max 100 operations per minute per IP (each op counts as 1 cost).
 */
export const paymentBatchCostLimiter = isTestMode
  ? noopMiddleware
  : costBasedLimiter({
      name: "paymentBatch",
      maxCost: 100,
      windowMs: 60 * 1000,
      message:
        "Too many payment operations, please try again later. Batch operations count toward your rate limit.",
    });

/**
 * WebSocket rate limiter for WS connections.
 * Limits connections per IP to prevent WebSocket flooding.
 */
export const wsConnectionLimiter = isTestMode
  ? noopMiddleware
  : rateLimit({
      windowMs: 60 * 1000, // 1 minute
      max: 10, // 10 new connections per minute per IP
      ...headerOptions,
      store: getStore("wsConnection"),
      keyGenerator,
      handler: makeHandler(
        "wsConnection",
        "Too many WebSocket connection attempts, please try again later",
      ),
    });
