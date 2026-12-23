/**
 * End to end: contract-encoded events -> indexer decoding -> export -> offline
 * verification with a real snarkjs pairing check.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import * as StellarSdk from "@stellar/stellar-sdk";
import { buildBn128 } from "ffjavascript";
import { addEvent, closeDb, initDb } from "../src/services/db.js";
import { recordAuditLog } from "../src/services/audit.js";
import { parseEventData } from "../src/services/indexer.js";
import { AuditBundleError, buildAuditBundle, dataKey, type ContractReader } from "../src/services/audit-bundle.js";
import auditRoutes from "../src/routes/audit.js";
// @ts-expect-error standalone script without type declarations
import { nullifierAccumulator, verifyBundle } from "../../scripts/audit/verify-bundle.mjs";

const DAO = 7;
const PROPOSAL = 3;
const R = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zkv-bundle-e2e-"));
const { nativeToScVal, xdr } = StellarSdk;

// The contract requires the accumulator to be a field element.
let NULLIFIERS = [1n, 2n, 3n];
while (nullifierAccumulator(NULLIFIERS) >= R) NULLIFIERS = NULLIFIERS.map((n) => n + 3n);
const ACC: bigint = nullifierAccumulator(NULLIFIERS);

const hex = (n: bigint) => n.toString(16).padStart(64, "0");
const struct = (fields: Record<string, StellarSdk.xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((k) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: fields[k]! })),
  );
const bytes = (h: string) => xdr.ScVal.scvBytes(Buffer.from(h, "hex"));
const u64 = (n: number) => nativeToScVal(n, { type: "u64" });
const u256 = (n: bigint) => nativeToScVal(n, { type: "u256" });

/**
 * A valid Groth16 instance with known scalars, encoded as the contract stores
 * it (G2 as x_c1||x_c0||y_c1||y_c0): r*s = a*b + vk_x*g + c*d.
 */
async function groth16Fixture(signals: bigint[]) {
  const curve = await buildBn128();
  const g1 = (k: bigint) => {
    const [x, y] = curve.G1.toObject(curve.G1.toAffine(curve.G1.timesScalar(curve.G1.g, k)));
    return hex(x) + hex(y);
  };
  const g2 = (k: bigint) => {
    const [x, y] = curve.G2.toObject(curve.G2.toAffine(curve.G2.timesScalar(curve.G2.g, k)));
    return hex(x[1]) + hex(x[0]) + hex(y[1]) + hex(y[0]);
  };
  const mod = (n: bigint) => ((n % R) + R) % R;
  const inverse = (n: bigint) => {
    let result = 1n;
    for (let base = n, e = R - 2n; e > 0n; e >>= 1n, base = mod(base * base)) {
      if (e & 1n) result = mod(result * base);
    }
    return result;
  };
  const [a, b, g, d, r, s] = [11n, 13n, 17n, 19n, 23n, 29n];
  const ic = [31n, 37n, 41n, 43n, 47n, 53n, 59n];
  const x = mod(signals.reduce((sum, v, i) => sum + v * ic[i + 1]!, ic[0]!));
  const c = mod((r * s - a * b - x * g) * inverse(d));
  const fixture = {
    vk: { alpha: g1(a), beta: g2(b), gamma: g2(g), delta: g2(d), ic: ic.map(g1) },
    proof: { a: g1(r), b: g2(s), c: g1(c) },
  };
  await curve.terminate();
  return fixture;
}

let read: ContractReader;

test.before(async () => {
  initDb(path.join(dir, "test.db"));

  // Events exactly as Soroban emits them: snake_case names, U256 values.
  NULLIFIERS.forEach((nullifier, i) => {
    const parsed = parseEventData({
      topic: [xdr.ScVal.scvSymbol("vote_event"), u64(DAO), u64(PROPOSAL)],
      value: struct({ choice: xdr.ScVal.scvBool(i < 2), nullifier: u256(nullifier) }),
      ledger: 100 + i,
      txHash: `tx${i}`,
    })!;
    assert.equal(parsed.type, "vote_cast");
    assert.equal(addEvent({ ...parsed, daoId: DAO } as any), true);
  });
  for (const requestId of ["r1", "r2"]) {
    recordAuditLog({ action: "a", endpoint: "/x", authTokenId: null, ipHash: null, requestId, statusCode: 200 });
  }

  const signals = [BigInt(DAO), BigInt(PROPOSAL), 3n, 2n, 1n, ACC];
  const { vk, proof } = await groth16Fixture(signals);
  const entries = new Map<string, StellarSdk.xdr.ScVal>([
    [dataKey("Proposal", DAO, PROPOSAL).toXDR("base64"), struct({ id: u64(PROPOSAL) })],
    [
      dataKey("RecursiveTally", DAO, PROPOSAL).toXDR("base64"),
      struct({
        final_nullifier_acc: u256(ACC),
        finalized_at: u64(1),
        no_votes: u64(1),
        num_votes: u64(3),
        yes_votes: u64(2),
      }),
    ],
    [dataKey("TallyProof", DAO, PROPOSAL).toXDR("base64"), struct({ a: bytes(proof.a), b: bytes(proof.b), c: bytes(proof.c) })],
    [
      dataKey("TallyVk", DAO).toXDR("base64"),
      struct({
        alpha: bytes(vk.alpha),
        beta: bytes(vk.beta),
        delta: bytes(vk.delta),
        gamma: bytes(vk.gamma),
        ic: xdr.ScVal.scvVec(vk.ic.map(bytes)),
      }),
    ],
  ]);
  read = async (key) => entries.get(key.toXDR("base64")) ?? null;
});

test.after(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

const exportBundle = () => buildAuditBundle(DAO, PROPOSAL, read, { contractId: "C1", networkPassphrase: "test" });

async function write(files: Record<string, string>) {
  const out = fs.mkdtempSync(path.join(dir, "out-"));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(out, name), content);
  return out;
}

test("an exported bundle verifies with a real pairing check", async () => {
  const { files } = await exportBundle();
  const checks = await verifyBundle(await write(files));
  assert.equal(checks.at(-1), "tally-proof");
  assert.ok(!files["events.json"]!.includes('"choice"'), "vote choice must not be exported");
});

test("export is deterministic", async () => {
  assert.deepEqual((await exportBundle()).files, (await exportBundle()).files);
});

test("an observer-supplied key hash rejects a substituted key", async () => {
  const out = await write((await exportBundle()).files);
  await assert.rejects(verifyBundle(out, { vkSha256: "0".repeat(64) }), { check: "vk-pin" });
});

test("tampering with any exported component is rejected", async () => {
  const { files } = await exportBundle();
  for (const name of Object.keys(files).filter((n) => n !== "manifest.json")) {
    const out = await write({ ...files, [name]: files[name]!.replace("{", '{"x":1,') });
    await assert.rejects(verifyBundle(out), (err: any) => err.check === `component:${name}`, name);
  }
});

test("a proof for a different key fails the pairing check", async () => {
  const other = await groth16Fixture([1n, 1n, 1n, 1n, 0n, 1n]);
  const tampered: ContractReader = async (key) => {
    if (key.toXDR("base64") !== dataKey("TallyProof", DAO, PROPOSAL).toXDR("base64")) return read(key);
    return struct({ a: bytes(other.proof.a), b: bytes(other.proof.b), c: bytes(other.proof.c) });
  };
  const { files } = await buildAuditBundle(DAO, PROPOSAL, tampered, { contractId: "C1", networkPassphrase: "test" });
  await assert.rejects(verifyBundle(await write(files)), { check: "tally-proof" });
});

test("export refuses an unfinished or unknown proposal", async () => {
  await assert.rejects(
    buildAuditBundle(DAO, 99, read, { contractId: "C1", networkPassphrase: "test" }),
    (err) => err instanceof AuditBundleError && err.status === 404,
  );
  const open: ContractReader = async (key) =>
    key.toXDR("base64") === dataKey("RecursiveTally", DAO, PROPOSAL).toXDR("base64") ? null : read(key);
  await assert.rejects(
    buildAuditBundle(DAO, PROPOSAL, open, { contractId: "C1", networkPassphrase: "test" }),
    (err) => err instanceof AuditBundleError && err.status === 409,
  );
});

test("the export route rejects callers without the master key", async () => {
  const server = express().use(auditRoutes).listen(0);
  try {
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/audit/bundles/${DAO}/${PROPOSAL}`);
    assert.ok([401, 403].includes(res.status), `got ${res.status}`);
  } finally {
    server.close();
  }
});
