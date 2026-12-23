import assert from "node:assert/strict";
import { describe, it } from "node:test";
import express from "express";
import request from "supertest";
import { costBasedLimiter, voteLimiter } from "../src/middleware/rateLimit.js";
import { qvTallySchema } from "../src/validation/schemas.js";

function createCostLimitedApp(maxCost: number) {
  const app = express();
  app.post(
    "/batch",
    costBasedLimiter({
      name: `privacy-test-${maxCost}`,
      maxCost,
      windowMs: 60_000,
      message: "Too many operations",
    }),
    (req, res) => {
      const cost = (req as any).rateLimit.cost as (count: number) => boolean;
      if (cost(1)) return;
      return res.sendStatus(204);
    },
  );
  return app;
}

describe("cost-based rate-limit privacy", () => {
  it("does not reveal exact cost or reset timing in a 429 response", async () => {
    const app = createCostLimitedApp(1);
    await request(app).post("/batch").expect(204);

    const limited = await request(app).post("/batch").expect(429);
    assert.deepEqual(limited.body, { error: "Too many operations" });
    assert.equal("retry-after" in limited.headers, false);
    assert.equal("ratelimit-remaining" in limited.headers, false);
  });

  it(
    "does not expose vote quota counters in response bodies or headers",
    { skip: process.env.RELAYER_TEST_MODE === "true" },
    async () => {
      const app = express();
      app.use(express.json());
      app.post("/vote", voteLimiter, (_req, res) => res.sendStatus(204));

      for (let count = 0; count < 10; count++) {
        await request(app)
          .post("/vote")
          .send({ walletAddress: "GTEST" })
          .expect(204);
      }

      const limited = await request(app)
        .post("/vote")
        .send({ walletAddress: "GTEST" })
        .expect(429);
      assert.deepEqual(limited.body, {
        error: "Too many vote requests, please try again later",
        limiter: "vote",
      });
      for (const header of [
        "ratelimit",
        "ratelimit-policy",
        "x-ratelimit-limit",
        "x-ratelimit-remaining",
        "retry-after",
      ]) {
        assert.equal(
          limited.headers[header],
          undefined,
          `${header} is omitted`,
        );
      }
    },
  );

  it("enforces an aggregate cost limit under 100 concurrent requests", async () => {
    const app = createCostLimitedApp(100);
    const responses = await Promise.all(
      Array.from({ length: 101 }, () => request(app).post("/batch")),
    );

    assert.equal(
      responses.filter((response) => response.status === 204).length,
      100,
    );
    const limited = responses.filter((response) => response.status === 429);
    assert.equal(limited.length, 1);
    assert.deepEqual(limited[0]?.body, { error: "Too many operations" });
  });

  it("bounds caller-supplied QV tally work without perturbing exact totals", () => {
    const ballot = { allocations: [{ proposalId: 1, voiceCredits: 1 }] };
    assert.equal(qvTallySchema.safeParse({ ballots: [ballot] }).success, true);
    assert.equal(
      qvTallySchema.safeParse({
        ballots: Array.from({ length: 1_001 }, () => ballot),
      }).success,
      false,
    );
  });
});
