#!/usr/bin/env node
/**
 * Standalone verifier for ZKVote election audit bundles (#1092).
 *
 * Usage: node scripts/audit/verify-bundle.mjs <bundle-dir> [--vk-sha256 <hex>]
 *
 * --vk-sha256 pins the verification key to a value the observer obtained
 * independently of the bundle. Without it the pin is the one in manifest.json,
 * which only proves the bundle is self-consistent.
 *
 * Runs offline and trusts only the bytes in the bundle plus the verification
 * key hash pinned in manifest.json. It never contacts the relayer. Checks run
 * in a fixed order and stop at the first failure. Exit code 0 means every check
 * passed; 1 means a check failed (the JSON report names the check and reason);
 * 2 means the bundle directory could not be read.
 *
 * Format: see docs/audit-bundle-format.md.
 *
 * Cost: hashing is O(total bytes). The nullifier accumulator is N SHA-256
 * calls, O(N) time and O(1) extra space. The event chain is O(E). The Groth16
 * check is a fixed number of pairings plus O(l) for l public signals.
 */

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FORMAT = "zkvote-audit-bundle";
export const VERSION = 1;
export const COMPONENTS = [
  "audit-head.json",
  "commitments.json",
  "events.json",
  "membership-roots.json",
  "nullifiers.json",
  "proposal.json",
  "tally.json",
];
const GENESIS = "0".repeat(64);
const AUDIT_FIELDS = [
  "timestamp",
  "action",
  "endpoint",
  "authTokenId",
  "ipHash",
  "requestId",
  "params",
  "statusCode",
  "prevHash",
];

export class BundleCheckError extends Error {
  constructor(check, reason) {
    super(reason);
    this.check = check;
    this.reason = reason;
  }
}

/** Canonical JSON: sorted keys, no whitespace. Identical input gives identical bytes. */
export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const body = Object.keys(value)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`)
    .join(",");
  return `{${body}}`;
}

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

/** Big-endian 32-byte encoding of a U256 value, as the contract serialises it. */
function toBe32(value) {
  return Buffer.from(value.toString(16).padStart(64, "0"), "hex");
}

/** Mirrors the contract's accumulate_nullifier: acc' = SHA256(acc || nullifier). */
export function nullifierAccumulator(nullifiers) {
  let acc = 0n;
  for (const n of nullifiers) {
    const digest = createHash("sha256").update(toBe32(acc)).update(toBe32(n)).digest("hex");
    acc = BigInt(`0x${digest}`);
  }
  return acc;
}

/** Parse a decimal U256 string and reject anything outside the field-sized range. */
function parseU256(text, check) {
  if (typeof text !== "string" || !/^\d+$/.test(text)) {
    throw new BundleCheckError(check, `not a decimal integer: ${String(text).slice(0, 80)}`);
  }
  const v = BigInt(text);
  if (v >= 1n << 256n) throw new BundleCheckError(check, "value exceeds 256 bits");
  return v;
}

function readCanonical(dir, name) {
  const check = `component:${name}`;
  const raw = readFileSync(join(dir, name), "utf8");
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new BundleCheckError(check, "file is not valid JSON");
  }
  if (canonicalJson(parsed) !== raw) {
    throw new BundleCheckError(check, "file is not in canonical form");
  }
  return { raw, parsed };
}

/**
 * Convert the contract's G1/G2 byte encodings to snarkjs JSON form.
 * G2 is stored as x_c1||x_c0||y_c1||y_c0 (see scripts/utils/convert-vk-to-hex.js).
 */
function g1ToSnark(hex) {
  return [BigInt(`0x${hex.slice(0, 64)}`).toString(), BigInt(`0x${hex.slice(64)}`).toString(), "1"];
}
function g2ToSnark(hex) {
  const part = (i) => BigInt(`0x${hex.slice(i * 64, (i + 1) * 64)}`).toString();
  return [
    [part(1), part(0)],
    [part(3), part(2)],
    ["1", "0"],
  ];
}

/** Default Groth16 verifier: snarkjs pairing check on the bundle's VK and proof. */
export async function groth16Verify(vk, proof, publicSignals) {
  const { groth16 } = await import("snarkjs");
  const snarkVk = {
    protocol: "groth16",
    curve: "bn128",
    nPublic: vk.ic.length - 1,
    vk_alpha_1: g1ToSnark(vk.alpha),
    vk_beta_2: g2ToSnark(vk.beta),
    vk_gamma_2: g2ToSnark(vk.gamma),
    vk_delta_2: g2ToSnark(vk.delta),
    IC: vk.ic.map(g1ToSnark),
  };
  const snarkProof = {
    protocol: "groth16",
    curve: "bn128",
    pi_a: g1ToSnark(proof.a),
    pi_b: g2ToSnark(proof.b),
    pi_c: g1ToSnark(proof.c),
  };
  return groth16.verify(snarkVk, publicSignals, snarkProof);
}

/**
 * Verify a bundle directory. Throws BundleCheckError on the first failing check.
 * @param dir Bundle directory.
 * @param options.verifyProof Groth16 verifier; injectable for tests.
 * @param options.vkSha256 Independently obtained verification-key hash.
 * @returns The list of checks that passed, in order.
 */
export async function verifyBundle(dir, { verifyProof = groth16Verify, vkSha256 } = {}) {
  const passed = [];
  const pass = (check) => passed.push(check);

  // 1. Manifest format and the exact component set.
  const { parsed: manifest } = readCanonical(dir, "manifest.json");
  if (manifest.format !== FORMAT || manifest.version !== VERSION) {
    throw new BundleCheckError("manifest", `unsupported format ${manifest.format} v${manifest.version}`);
  }
  const listed = Object.keys(manifest.components).sort();
  if (listed.join() !== [...COMPONENTS].sort().join()) {
    throw new BundleCheckError("manifest", "component list does not match the format");
  }
  pass("manifest");

  // 2. Each component's bytes hash to the manifest value, and parse canonically.
  const docs = {};
  for (const name of COMPONENTS) {
    const { raw, parsed } = readCanonical(dir, name);
    if (sha256Hex(raw) !== manifest.components[name]) {
      throw new BundleCheckError(`component:${name}`, "hash does not match manifest");
    }
    docs[name] = parsed;
    pass(`component:${name}`);
  }

  // 3. The bundle hash commits to every component hash in fixed order.
  const bundleHash = sha256Hex(COMPONENTS.map((n) => manifest.components[n]).join(""));
  if (bundleHash !== manifest.bundleSha256) {
    throw new BundleCheckError("bundle-hash", "bundle hash does not match component hashes");
  }
  pass("bundle-hash");

  // 4. The bundle describes the proposal the manifest names.
  const proposal = docs["proposal.json"];
  const tally = docs["tally.json"];
  const nullifiers = docs["nullifiers.json"];
  const commitments = docs["commitments.json"];
  const events = docs["events.json"];
  if (proposal.daoId !== manifest.daoId || proposal.proposalId !== manifest.proposalId) {
    throw new BundleCheckError("proposal", "proposal ids do not match the manifest");
  }
  pass("proposal");

  // 5. The verification key is the one pinned in the manifest.
  if (sha256Hex(canonicalJson(tally.vk)) !== (vkSha256 ?? manifest.vkSha256).toLowerCase()) {
    throw new BundleCheckError("vk-pin", "verification key does not match the pinned hash");
  }
  pass("vk-pin");

  // 6. Nullifier set: recompute the accumulator the contract committed to.
  const nullifierValues = nullifiers.nullifiers.map((n) => parseU256(n, "nullifiers"));
  if (nullifierAccumulator(nullifierValues) !== parseU256(tally.finalNullifierAccumulator, "tally")) {
    throw new BundleCheckError("nullifier-set", "accumulator over the nullifier list does not match the tally");
  }
  pass("nullifier-set");

  // 7. Vote commitments cover exactly the same nullifiers, in the same order.
  const entries = commitments.entries;
  if (entries.length !== nullifiers.nullifiers.length) {
    throw new BundleCheckError("commitments", "commitment count differs from nullifier count");
  }
  for (let i = 0; i < entries.length; i++) {
    if (entries[i].nullifier !== nullifiers.nullifiers[i]) {
      throw new BundleCheckError("commitments", `commitment ${i} is for a different nullifier`);
    }
  }
  pass("commitments");

  // 8. Counts: yes + no = total votes = nullifiers used.
  const yes = BigInt(tally.yes);
  const no = BigInt(tally.no);
  const total = BigInt(tally.numVotes);
  if (yes + no !== total || total !== BigInt(nullifiers.nullifiers.length)) {
    throw new BundleCheckError("tally-counts", "yes + no, numVotes and nullifier count disagree");
  }
  pass("tally-counts");

  // 9. Event continuity: each event hashes its payload and the previous hash.
  let prev = GENESIS;
  let prevLedger = events.fromLedger;
  for (let i = 0; i < events.events.length; i++) {
    const e = events.events[i];
    if (e.ledger < prevLedger || e.ledger > events.toLedger) {
      throw new BundleCheckError("events", `event ${i} is outside the ledger range or out of order`);
    }
    if (e.prevHash !== prev) {
      throw new BundleCheckError("events", `event ${i} does not chain to the previous event`);
    }
    const expected = sha256Hex(prev + canonicalJson({ ledger: e.ledger, txHash: e.txHash, type: e.type, payload: e.payload }));
    if (e.hash !== expected) {
      throw new BundleCheckError("events", `event ${i} hash does not match its contents`);
    }
    prev = e.hash;
    prevLedger = e.ledger;
  }
  if (events.headHash !== prev) {
    throw new BundleCheckError("events", "event chain head does not match events.headHash");
  }
  pass("events");

  // 10. The nullifiers and membership roots are exactly those in the events.
  const voted = events.events.filter((e) => e.type === "vote_cast").map((e) => String(e.payload.nullifier));
  if (canonicalJson(voted) !== canonicalJson(nullifiers.nullifiers)) {
    throw new BundleCheckError("events-nullifiers", "nullifier list differs from the vote events");
  }
  pass("events-nullifiers");
  const roots = events.events
    .filter((e) => e.payload.new_root !== undefined || e.payload.empty_root !== undefined)
    .map((e) => ({ ledger: e.ledger, root: String(e.payload.new_root ?? e.payload.empty_root) }));
  if (canonicalJson(roots) !== canonicalJson(docs["membership-roots.json"].roots)) {
    throw new BundleCheckError("membership-roots", "root history differs from the membership events");
  }
  pass("membership-roots");

  // 11. Audit-log chain: recompute every row hash exactly as the relayer does.
  const audit = docs["audit-head.json"];
  let auditPrev = "genesis";
  for (let i = 0; i < audit.rows.length; i++) {
    const row = audit.rows[i];
    const material = JSON.stringify(Object.fromEntries(AUDIT_FIELDS.map((f) => [f, row[f]])));
    if (row.prevHash !== auditPrev || sha256Hex(material) !== row.hash) {
      throw new BundleCheckError("audit-chain", `audit chain is broken at row ${i}`);
    }
    auditPrev = row.hash;
  }
  if (audit.headHash !== auditPrev) {
    throw new BundleCheckError("audit-chain", "audit chain head does not match the last row");
  }
  pass("audit-chain");

  // 12. Groth16 tally proof against the public signals the contract recomputes.
  const signals = [proposal.daoId, proposal.proposalId, tally.numVotes, tally.yes, tally.no, tally.finalNullifierAccumulator].map(
    String,
  );
  const ok = await verifyProof(tally.vk, tally.proof, signals);
  if (ok !== true) {
    throw new BundleCheckError("tally-proof", "Groth16 verification failed");
  }
  pass("tally-proof");

  return passed;
}

async function main(argv) {
  const [dir, flag, vkSha256] = argv.slice(2);
  if (!dir || (flag !== undefined && (flag !== "--vk-sha256" || !/^[0-9a-fA-F]{64}$/.test(vkSha256 ?? "")))) {
    process.stderr.write("usage: verify-bundle.mjs <bundle-dir> [--vk-sha256 <hex>]\n");
    return 2;
  }
  let checks;
  try {
    checks = await verifyBundle(dir, { vkSha256 });
  } catch (err) {
    if (err instanceof BundleCheckError) {
      process.stdout.write(`${JSON.stringify({ ok: false, check: err.check, reason: err.reason })}\n`);
      return 1;
    }
    if (err?.code === "ENOENT" || err?.code === "EACCES") {
      process.stderr.write(`cannot read bundle: ${err.message}\n`);
      return 2;
    }
    throw err;
  }
  const vkPin = vkSha256 ? "observer" : "manifest";
  process.stdout.write(`${JSON.stringify({ ok: true, vkPin, checks })}\n`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv);
}
