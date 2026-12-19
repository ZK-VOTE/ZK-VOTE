/**
 * Dependency fault-injection and recovery drills (#1093).
 * Run with `npm run drill:faults`.
 */
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { EndpointPool } from "../../src/services/endpoint-pool.js";
import { executeWithRetry, configureWalResilience } from "../../src/services/walResilience.js";
import {
  SubmissionStateMachine,
  SUBMISSION_LEASE_MS,
} from "../../src/services/submission-state-machine.js";
import { fetchContractEvents } from "../../src/services/indexer.js";
import { faultyDependency } from "./faults.js";

/** Degraded-election latency ceiling, docs/epics/EPIC-003-ELECTION-DAY-DRILL.md. */
const RECOVERY_SLO_MS = 30_000;

type Dependency = ReturnType<typeof faultyDependency>;

let drill = 0;
function poolFor(deps: Dependency[], delays: number[] = []) {
  return new EndpointPool<Dependency>({
    // Unique per drill so one drill's open breaker cannot leak into the next.
    dependency: `drill${++drill}`,
    urls: deps.map((_, i) => `http://drill-${i}.invalid`),
    clientFactory: (url) => deps[Number(new URL(url).hostname.match(/\d+/)![0])],
    requestTimeoutMs: 50,
    register: false,
    random: () => 0,
    sleep: async (ms) => void delays.push(ms),
  });
}

async function withinSlo<T>(fn: () => Promise<T>): Promise<T> {
  const started = Date.now();
  const result = await fn();
  assert.ok(Date.now() - started < RECOVERY_SLO_MS, "recovery exceeded SLO");
  return result;
}

const realFetch = globalThis.fetch;
before(() => {
  assert.notEqual(process.env.NODE_ENV, "production", "drills must not run in production");
  globalThis.fetch = async () => {
    throw new Error("drills must not reach the network");
  };
});
after(() => {
  globalThis.fetch = realFetch;
});

describe("vote submission under RPC faults", () => {
  it("survives a timeout and a lost reply and applies the envelope once", async () => {
    // One fault per endpoint: the third attempt succeeds whichever is picked first.
    const primary = faultyDependency(["hang"]);
    const standby = faultyDependency(["lost_reply"]);
    const pool = poolFor([primary, standby]);
    await withinSlo(() => pool.execute("submit_idempotent", (c) => c.call("envelope-1")));
    const effects = new Set([...primary.applied, ...standby.applied]);
    assert.deepEqual([...effects], ["envelope-1"]);
  });

  it("returns the existing record when the client retries the same vote", () => {
    const db = submissionDb();
    const machine = new SubmissionStateMachine(db);
    machine.create("vote-key", "nullifier-1");
    machine.transition("vote-key", { to: "CONFIRMED", txHash: "abc", leaseExpiresAt: null });
    assert.equal(machine.create("vote-key", "nullifier-1").state, "CONFIRMED");
    assert.equal(machine.transition("vote-key", { to: "SUBMITTED" }), false);
    db.close();
  });
});

describe("tally reads during a full RPC outage", () => {
  it("fails closed, then recovers", async () => {
    const script = Array.from({ length: 3 }, () => ({ status: 500 }));
    const rpc = faultyDependency(script);
    const pool = poolFor([rpc]);
    await assert.rejects(pool.execute("consistent_read", (c) => c.call("tally")));
    assert.equal(rpc.applied.size, 0);
    await withinSlo(() => pool.execute("consistent_read", (c) => c.call("tally")));
  });
});

describe("payment under Horizon faults", () => {
  for (const fault of ["lost_reply", "hang", { status: 500 }] as const) {
    it(`never retries a non-idempotent payment after ${JSON.stringify(fault)}`, async () => {
      const horizon = faultyDependency([fault]);
      // One endpoint: the script is then empty, so any retry would succeed.
      const pool = poolFor([horizon]);
      await assert.rejects(pool.execute("submit_non_idempotent", (c) => c.call("payment-1")));
      assert.equal(horizon.state.calls, 1);
      assert.ok(horizon.applied.size <= 1);
    });
  }

  for (const status of [429, 503]) {
    it(`retries after ${status} without paying twice`, async () => {
      const delays: number[] = [];
      const horizon = faultyDependency([{ status, retryAfterMs: 1 }]);
      const pool = poolFor([horizon], delays);
      await withinSlo(() => pool.execute("submit_non_idempotent", (c) => c.call("payment-1")));
      assert.equal(horizon.state.calls, 2);
      assert.equal(horizon.applied.size, 1);
    });
  }
});

describe("indexer catch-up", () => {
  const events = Array.from({ length: 150 }, (_, i) => ({ ledger: i + 1, id: `e${i}` }));

  it("returns nothing partial when a page fails, then catches up completely", async () => {
    let failSecondPage = true;
    const server = {
      getEvents: async (req: { cursor?: string }) => {
        if (req.cursor && failSecondPage) {
          failSecondPage = false;
          throw Object.assign(new Error("injected 503"), { status: 503 });
        }
        const from = req.cursor ? 100 : 0;
        return { events: events.slice(from, from + 100), cursor: `c${from}` };
      },
    } as any;
    const run = () =>
      fetchContractEvents(server, "C1", 1, 200, new AbortController().signal);
    await assert.rejects(run());
    const caughtUp = await withinSlo(run);
    assert.equal(caughtUp.events.length, 150);
    assert.equal(new Set(caughtUp.events.map((e) => e.id)).size, 150);
  });
});

function submissionDb(file = ":memory:") {
  const db = new Database(file, { timeout: 0 });
  db.exec(
    fs.readFileSync(
      new URL("../../src/migrations/019_submission_state_machine.up.sql", import.meta.url),
      "utf8",
    ),
  );
  return db;
}

describe("database faults", () => {
  let dir: string;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "drill-db-"));
    configureWalResilience({ retryCount: 3, retryBaseDelayMs: 1, retryMaxDelayMs: 2 });
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("retries a locked database and writes once when the lock clears", () => {
    const file = path.join(dir, "lock.sqlite");
    const db = submissionDb(file);
    const holder = new Database(file);
    holder.exec("BEGIN EXCLUSIVE");
    let attempts = 0;
    executeWithRetry(db, (d) => {
      if (++attempts === 3) holder.exec("COMMIT");
      new SubmissionStateMachine(d).create("k", "n");
    });
    assert.equal(attempts, 3);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM submission_state").pluck().get(), 1);
    holder.close();
    db.close();
  });

  it("fails closed when the lock never clears", () => {
    const file = path.join(dir, "stuck.sqlite");
    const db = submissionDb(file);
    const holder = new Database(file);
    holder.exec("BEGIN EXCLUSIVE");
    assert.throws(
      () => executeWithRetry(db, (d) => new SubmissionStateMachine(d).create("k", "n")),
      /locked|busy/i,
    );
    holder.exec("COMMIT");
    assert.equal(db.prepare("SELECT COUNT(*) FROM submission_state").pluck().get(), 0);
    holder.close();
    db.close();
  });

  it("rejects writes on a full disk without partial rows, then recovers", () => {
    const db = submissionDb();
    const pages = db.pragma("page_count", { simple: true });
    db.pragma(`max_page_count = ${pages}`);
    const write = () =>
      executeWithRetry(db, (d) => new SubmissionStateMachine(d).create("k", "n".repeat(20_000)));
    assert.throws(write, /full/i);
    assert.equal(db.prepare("SELECT COUNT(*) FROM submission_state").pluck().get(), 0);
    db.pragma("max_page_count = 100000");
    write();
    assert.equal(db.prepare("SELECT COUNT(*) FROM submission_state").pluck().get(), 1);
    db.close();
  });
});

describe("clock skew between replicas", () => {
  const skewed = (ms: number) => {
    const now = Date.now();
    return () => now + ms;
  };

  it("keeps a live lease when skew is within the lease window", (t) => {
    const db = submissionDb();
    const machine = new SubmissionStateMachine(db);
    machine.create("k", "n");
    t.mock.method(Date, "now", skewed(SUBMISSION_LEASE_MS / 2));
    assert.equal(machine.expireLeased(), 0);
    db.close();
  });

  it("never revives a lease that a fast clock expired", (t) => {
    const db = submissionDb();
    const machine = new SubmissionStateMachine(db);
    machine.create("k", "n");
    t.mock.method(Date, "now", skewed(SUBMISSION_LEASE_MS * 2));
    assert.equal(machine.expireLeased(), 1);
    assert.equal(machine.transition("k", { to: "SUBMITTED" }), false);
    db.close();
  });
});
