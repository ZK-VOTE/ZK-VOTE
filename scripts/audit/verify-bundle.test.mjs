import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  BundleCheckError,
  COMPONENTS,
  FORMAT,
  VERSION,
  canonicalJson,
  nullifierAccumulator,
  verifyBundle,
} from "./verify-bundle.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const GENESIS = "0".repeat(64);
const accepts = async () => true;

/** A two-row audit chain hashed the way the relayer hashes it. */
function auditSection() {
  let prevHash = "genesis";
  const rows = ["r1", "r2"].map((requestId) => {
    const row = { timestamp: "t", action: "a", endpoint: "/x", authTokenId: null, ipHash: null, requestId, params: null, statusCode: 200, prevHash };
    const hash = sha(JSON.stringify(row));
    prevHash = hash;
    return { ...row, hash };
  });
  return { rows, headHash: prevHash };
}

/** Build a self-consistent bundle as plain objects; tests mutate these, then re-seal. */
function makeDocs() {
  const nullifiers = ["11", "22", "33"];
  const acc = nullifierAccumulator(nullifiers.map(BigInt));
  const events = [
    { ledger: 100, txHash: "a0", type: "tree_init", payload: { empty_root: "ab" } },
    ...nullifiers.map((nullifier, i) => ({ ledger: 110 + i, txHash: `a${i}`, type: "vote_cast", payload: { nullifier } })),
  ];
  let prev = GENESIS;
  const chained = events.map((e) => {
    const hash = sha(prev + canonicalJson(e));
    const out = { ...e, prevHash: prev, hash };
    prev = hash;
    return out;
  });
  return {
    "proposal.json": { daoId: 7, proposalId: 3, title: "Budget" },
    "tally.json": {
      yes: 2,
      no: 1,
      numVotes: 3,
      finalNullifierAccumulator: acc.toString(),
      vk: { alpha: "00", beta: "00", gamma: "00", delta: "00", ic: ["00"] },
      proof: { a: "00", b: "00", c: "00" },
    },
    "nullifiers.json": { nullifiers },
    "commitments.json": { entries: nullifiers.map((n, i) => ({ nullifier: n, commitment: `c${i}` })) },
    "events.json": { fromLedger: 100, toLedger: 200, events: chained, headHash: prev },
    "membership-roots.json": { roots: [{ ledger: 100, root: "ab" }] },
    "audit-head.json": auditSection(),
  };
}

/**
 * Write docs canonically and seal the manifest, as an exporter (or attacker) would.
 * `pinDocs` supplies the verification key the manifest pins; an attacker who
 * swaps the key cannot update that pin without the original value.
 */
function seal(dir, docs, pinDocs = docs) {
  const components = {};
  for (const name of COMPONENTS) {
    const raw = canonicalJson(docs[name]);
    writeFileSync(join(dir, name), raw);
    components[name] = sha(raw);
  }
  const bundleSha256 = sha(COMPONENTS.map((n) => components[n]).join(""));
  const manifest = {
    format: FORMAT,
    version: VERSION,
    daoId: docs["proposal.json"].daoId,
    proposalId: docs["proposal.json"].proposalId,
    components,
    bundleSha256,
    vkSha256: sha(canonicalJson(pinDocs["tally.json"].vk)),
  };
  writeFileSync(join(dir, "manifest.json"), canonicalJson(manifest));
}

function bundle(mutate = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), "zkv-bundle-"));
  const docs = makeDocs();
  mutate(docs);
  seal(dir, docs);
  return dir;
}

async function expectFailure(dir, check, verifier = accepts) {
  try {
    await verifyBundle(dir, { verifyProof: verifier });
    assert.fail(`expected failure at ${check}`);
  } catch (err) {
    assert.ok(err instanceof BundleCheckError, `unexpected error: ${err.message}`);
    assert.equal(err.check, check);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("valid bundle passes every check in order", async () => {
  const dir = bundle();
  try {
    const checks = await verifyBundle(dir, { verifyProof: accepts });
    assert.equal(checks.at(-1), "tally-proof");
    assert.ok(checks.includes("nullifier-set") && checks.includes("events"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a byte changed without resealing fails the component hash", async () => {
  const dir = bundle();
  const path = join(dir, "tally.json");
  writeFileSync(path, readFileSync(path, "utf8").replace('"yes":2', '"yes":3'));
  await expectFailure(dir, "component:tally.json");
});

test("non-canonical formatting is rejected", async () => {
  const dir = bundle();
  const path = join(dir, "proposal.json");
  writeFileSync(path, JSON.stringify(JSON.parse(readFileSync(path, "utf8")), null, 2));
  await expectFailure(dir, "component:proposal.json");
});

test("a reordered nullifier list fails the accumulator", async () => {
  await expectFailure(
    bundle((d) => {
      d["nullifiers.json"].nullifiers.reverse();
    }),
    "nullifier-set",
  );
});

test("an edited audit row breaks the audit chain", async () => {
  await expectFailure(
    bundle((d) => {
      d["audit-head.json"].rows[0].action = "b";
    }),
    "audit-chain",
  );
});

test("a root history that differs from the events is rejected", async () => {
  await expectFailure(
    bundle((d) => {
      d["membership-roots.json"].roots[0].root = "ff";
    }),
    "membership-roots",
  );
});

test("a dropped event breaks event continuity", async () => {
  await expectFailure(
    bundle((d) => {
      d["events.json"].events = [];
    }),
    "events",
  );
});

test("an edited event payload breaks its hash", async () => {
  await expectFailure(
    bundle((d) => {
      d["events.json"].events[0].payload = { empty_root: "cd" };
    }),
    "events",
  );
});

test("changing the tally counts fails the count check", async () => {
  await expectFailure(
    bundle((d) => {
      d["tally.json"].yes = 3;
    }),
    "tally-counts",
  );
});

test("a replaced verification key fails the pin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zkv-bundle-"));
  const original = makeDocs();
  const swapped = makeDocs();
  swapped["tally.json"].vk.ic = ["01"];
  seal(dir, swapped, original);
  await expectFailure(dir, "vk-pin");
});

test("a proof the verifier rejects fails the tally-proof check", async () => {
  await expectFailure(bundle(), "tally-proof", async () => false);
});

test("the verifier receives the public signals in contract order", async () => {
  const dir = bundle();
  let seen;
  try {
    await verifyBundle(dir, {
      verifyProof: async (_vk, _proof, signals) => {
        seen = signals;
        return true;
      },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.deepEqual(seen, ["7", "3", "3", "2", "1", nullifierAccumulator([11n, 22n, 33n]).toString()]);
});
