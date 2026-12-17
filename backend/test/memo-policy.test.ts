import test from "node:test";
import assert from "node:assert/strict";
import {
  memoByteLength,
  sameMemo,
  validateHashMemo,
  validateTextMemo,
} from "../src/validation/memo-policy.js";
import { payRequestSchema, payBatchRequestSchema } from "../src/validation/schemas.js";

const DEST = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";
const op = (extra: Record<string, unknown> = {}) => ({
  destination: DEST,
  asset: "XLM",
  amount: "1.0000000",
  ...extra,
});

test("memo policy: accepts a plain text memo within 28 bytes", () => {
  assert.deepEqual(validateTextMemo("invoice-42", false), { ok: true });
});

test("memo policy: rejects over-length memos rather than truncating", () => {
  const r = validateTextMemo("a".repeat(29), false);
  assert.equal(r.ok, false);
  assert.equal(r.ok === false && r.code, "memo_too_long");
});

test("memo policy: counts UTF-8 bytes, not characters", () => {
  // 15 two-byte characters = 15 chars but 30 bytes.
  const memo = "é".repeat(15);
  assert.equal(memo.length, 15);
  assert.equal(memoByteLength(memo), 30);
  assert.equal(validateTextMemo(memo, false).ok, false);
});

test("memo policy: rejects Stellar addresses, emails and phone numbers", () => {
  for (const unsafe of [
    DEST.slice(0, 24),
    "send to alice@example.com",
    "call +1 555 123 4567",
    "0123456789012",
  ]) {
    const r = validateTextMemo(unsafe, false);
    assert.equal(r.ok, false, `expected rejection for ${unsafe}`);
    assert.equal(r.ok === false && r.code, "memo_personal_or_address_data");
  }
});

test("memo policy: rejects control characters even with an override", () => {
  const r = validateTextMemo("line\nbreak", true);
  assert.equal(r.ok === false && r.code, "memo_control_character");
});

test("memo policy: an override waives only the denylist", () => {
  assert.equal(validateTextMemo("alice@example.com", true).ok, true);
  assert.equal(validateTextMemo("a".repeat(29), true).ok, false);
});

test("memo policy: hash memo must be 64 hex characters", () => {
  assert.equal(validateHashMemo("ab".repeat(32)).ok, true);
  assert.equal(validateHashMemo("ab".repeat(31)).ok, false);
  assert.equal(validateHashMemo("zz".repeat(32)).ok, false);
});

test("payRequestSchema: validates memo and memoHash through the policy", () => {
  assert.equal(payRequestSchema.safeParse(op({ memo: "invoice-42" })).success, true);
  assert.equal(payRequestSchema.safeParse(op({ memo: "a".repeat(29) })).success, false);
  assert.equal(payRequestSchema.safeParse(op({ memo: "bob@example.com" })).success, false);
  assert.equal(
    payRequestSchema.safeParse(op({ memo: "bob@example.com", memoPolicyOverride: { reason: "customer receipt ref" } })).success,
    true,
  );
  assert.equal(payRequestSchema.safeParse(op({ memoHash: "ab".repeat(32) })).success, true);
  assert.equal(payRequestSchema.safeParse(op({ memoHash: "ab" })).success, false);
  assert.equal(
    payRequestSchema.safeParse(op({ memo: "x", memoHash: "ab".repeat(32) })).success,
    false,
    "memo and memoHash are mutually exclusive",
  );
});

test("payRequestSchema: an override needs a stated reason", () => {
  const r = payRequestSchema.safeParse(op({ memo: "bob@example.com", memoPolicyOverride: { reason: "short" } }));
  assert.equal(r.success, false);
});

test("payBatchRequestSchema: every op must carry the same memo", () => {
  const same = { ops: [op({ memo: "batch-1" }), op({ memo: "batch-1" })] };
  assert.equal(payBatchRequestSchema.safeParse(same).success, true);

  const mixed = { ops: [op({ memo: "batch-1" }), op({ memo: "batch-2" })] };
  assert.equal(payBatchRequestSchema.safeParse(mixed).success, false);

  const unsafeLate = {
    ops: [op({ memo: "batch-1" }), op({ memo: "batch-1" }), op({ memo: "x@y.io" })],
  };
  assert.equal(payBatchRequestSchema.safeParse(unsafeLate).success, false, "unsafe memo in any op rejects the batch");
});

test("sameMemo: treats absent and identical memos correctly", () => {
  assert.equal(sameMemo({}, {}), true);
  assert.equal(sameMemo({ memo: "a" }, {}), false);
  assert.equal(sameMemo({ memoHash: "ab" }, { memoHash: "ab" }), true);
});
