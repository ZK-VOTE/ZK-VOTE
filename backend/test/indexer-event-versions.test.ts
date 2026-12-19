import test from "node:test";
import assert from "node:assert/strict";
import * as StellarSdk from "@stellar/stellar-sdk";
import { parseEventData } from "../src/services/indexer.js";

const symbol = (v: string) => StellarSdk.nativeToScVal(v, { type: "symbol" });
const u64 = (v: number) => StellarSdk.nativeToScVal(v, { type: "u64" });

/** A `#[contractevent]` value: a map keyed by field name, keys sorted. */
const map = (fields: Record<string, StellarSdk.xdr.ScVal>) =>
  StellarSdk.xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map(
        (key) =>
          new StellarSdk.xdr.ScMapEntry({
            key: symbol(key),
            val: fields[key],
          }),
      ),
  );

const vote = (extra: Record<string, StellarSdk.xdr.ScVal>) => ({
  topic: [symbol("vote_event"), u64(1), u64(2)],
  value: map({
    choice: StellarSdk.xdr.ScVal.scvBool(true),
    nullifier: StellarSdk.nativeToScVal(7n, { type: "u256" }),
    ...extra,
  }),
  ledger: 10,
  txHash: "tx",
});

const version = (v: number) => StellarSdk.nativeToScVal(v, { type: "u32" });

test("parses a version 1 event, which has no schema_version field", () => {
  const parsed = parseEventData(vote({}));
  assert.equal(parsed?.type, "vote_cast");
  assert.equal(parsed?.daoId, 1);
  assert.deepEqual(parsed?.data, {
    proposalId: 2,
    schema_version: 1,
    choice: true,
    nullifier: "7",
  });
});

test("parses a version 2 event and keeps fields it does not know", () => {
  const parsed = parseEventData(
    vote({ schema_version: version(2), added_later: version(5) }),
  );
  assert.equal(parsed?.type, "vote_cast");
  assert.equal(parsed?.data.schema_version, 2);
  assert.equal(parsed?.data.added_later, 5);
  assert.doesNotThrow(() => JSON.stringify(parsed?.data));
});

test("skips events that are not indexed", () => {
  assert.equal(parseEventData({ topic: [symbol("unheard_of_event")] }), null);
});

test("an address topic is not mistaken for a DAO id", () => {
  const address = StellarSdk.nativeToScVal(
    StellarSdk.Keypair.random().publicKey(),
    { type: "address" },
  );
  const parsed = parseEventData({ topic: [symbol("transfer_event"), address] });
  assert.equal(parsed?.type, "token_transfer");
  assert.equal(parsed?.daoId, null);
});
