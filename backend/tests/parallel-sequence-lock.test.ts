import test from "node:test";
import assert from "node:assert/strict";
import * as StellarSdk from "@stellar/stellar-sdk";

process.env.NODE_ENV = "test";
process.env.RELAYER_TEST_MODE = "false";
process.env.RELAYER_SECRET_KEY = StellarSdk.Keypair.fromRawEd25519Seed(
  Buffer.alloc(32, 7),
).secret();

const stellar = await import("../src/services/stellar.js");

test("100 concurrent sequence-lock operations serialize and drain", async () => {
  let active = 0;
  let maximumActive = 0;
  let completed = 0;

  await Promise.all(
    Array.from({ length: 100 }, (_, index) =>
      stellar.withSequenceLock(async () => {
        active++;
        maximumActive = Math.max(maximumActive, active);
        await new Promise<void>((resolve) => setImmediate(resolve));
        completed++;
        active--;
        return index;
      }),
    ),
  );

  assert.equal(completed, 100);
  assert.equal(maximumActive, 1);
  assert.equal(active, 0);
  assert.equal(stellar.getPendingSequenceLockOps(), 0);
});