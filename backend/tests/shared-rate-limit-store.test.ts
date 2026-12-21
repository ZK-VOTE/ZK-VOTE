/**
 * Shared rate-limit store (#1096).
 *
 * Two SharedRateLimitStore instances over the same database file stand in for
 * two relay instances behind a load balancer. The aggregate budget must hold,
 * and a store outage must refuse requests instead of admitting them uncounted.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import rateLimit from "express-rate-limit";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import {
  SharedRateLimitStore,
  failClosedOnStoreError,
  sweepExpiredRateLimitCounters,
} from "../src/services/sharedRateLimitStore.js";

const WINDOW_MS = 60_000;
const LIMIT = 5;

function openKysely(file: string): Kysely<any> {
  return new Kysely<any>({
    dialect: new SqliteDialect({ database: new Database(file) }),
  });
}

describe("SharedRateLimitStore (#1096)", () => {
  let dir: string;
  let file: string;
  let a: Kysely<any>;
  let b: Kysely<any>;

  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "rl-shared-"));
    file = path.join(dir, "rl.sqlite");
    a = openKysely(file);
    b = openKysely(file);
  });

  after(async () => {
    await a.destroy();
    await b.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("enforces one aggregate limit across two instances", async () => {
    const storeA = new SharedRateLimitStore(a, "vote-aggregate", LIMIT);
    const storeB = new SharedRateLimitStore(b, "vote-aggregate", LIMIT);
    storeA.init({ windowMs: WINDOW_MS } as any);
    storeB.init({ windowMs: WINDOW_MS } as any);

    const stores = [storeA, storeB, storeA, storeB, storeA, storeB];
    const hits: number[] = [];
    for (const s of stores) {
      hits.push((await s.increment("wallet-1")).totalHits);
    }

    assert.deepEqual(hits, [1, 2, 3, 4, 5, 6]);
    assert.equal(hits.filter((h) => h > LIMIT).length, 1);
  });

  it("keeps keys and limiters isolated", async () => {
    const store = new SharedRateLimitStore(a, "isolation", LIMIT);
    store.init({ windowMs: WINDOW_MS } as any);
    await store.increment("wallet-x");
    await store.increment("wallet-x");
    assert.equal((await store.increment("wallet-y")).totalHits, 1);

    const other = new SharedRateLimitStore(a, "other-limiter", LIMIT);
    other.init({ windowMs: WINDOW_MS } as any);
    assert.equal((await other.increment("wallet-x")).totalHits, 1);
  });

  it("resets the counter once the window has passed and sweeps the row", async () => {
    const store = new SharedRateLimitStore(a, "short-window", LIMIT);
    store.init({ windowMs: 20 } as any);
    await store.increment("k");
    await new Promise((r) => setTimeout(r, 30));
    assert.equal((await store.increment("k")).totalHits, 1);

    await sweepExpiredRateLimitCounters(a, Date.now() + WINDOW_MS * 10);
    const rows = await a
      .selectFrom("rate_limit_counters" as any)
      .select("key" as any)
      .where("limiter" as any, "=", "short-window")
      .execute();
    assert.equal(rows.length, 0);
  });

  it("refuses with 503 when the store is unavailable (fail closed)", async () => {
    const closed = new Database(":memory:");
    closed.close();
    const dead = new Kysely<any>({
      dialect: new SqliteDialect({ database: closed }),
    });
    const store = new SharedRateLimitStore(dead, "outage", LIMIT);

    let handlerRan = false;
    const app = express();
    app.get(
      "/",
      failClosedOnStoreError(
        rateLimit({ windowMs: WINDOW_MS, limit: LIMIT, store }),
      ),
      (_req, res) => {
        handlerRan = true;
        res.send("ok");
      },
    );

    const res = await request(app).get("/");
    assert.equal(res.status, 503);
    assert.equal(res.headers["retry-after"], "1");
    assert.equal(handlerRan, false);
  });
});
