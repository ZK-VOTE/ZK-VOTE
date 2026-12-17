import test from "node:test";
import assert from "node:assert/strict";
import { sampleRecords } from "../src/services/archive-restore-drill.js";

test("sampleRecords: returns k distinct items", () => {
  const items = ["a", "b", "c", "d", "e"];
  const picked = sampleRecords(items, 3, () => Math.random());
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked).size, 3);
});

test("sampleRecords: caps at the number of available items", () => {
  assert.deepEqual(sampleRecords([1, 2], 3).sort(), [1, 2]);
  assert.deepEqual(sampleRecords([], 3), []);
});

test("sampleRecords: is deterministic for a seeded random source", () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  const seq = [0.05, 0.55, 0.95];
  let i = 0;
  const seeded = () => seq[i++ % seq.length]!;
  assert.deepEqual(sampleRecords(items, 3, seeded), [0, 5, 9]);
});
