/**
 * Negative forgery tests for vote.circom and exclusion_proof.circom (#1102).
 * Harness spec: docs/CIRCUIT_AUDIT_CHECKLIST.md §3.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { buildPoseidon } = require("circomlibjs");

const DEPTH = 18;
const FIELD_PRIME =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const DOMAIN_TAG =
  19666041591797403834655481403982443037438503980743793537655983658411276515161n;

let poseidon;
let outDir;
const hash = (inputs) => poseidon.F.toObject(poseidon(inputs));

async function compile(name) {
  execFileSync(
    "circom",
    [`${name}.circom`, "--r1cs", "--wasm", "-o", outDir],
    { cwd: __dirname, stdio: "pipe" },
  );
  const js = path.join(outDir, `${name}_js`);
  const build = require(path.join(js, "witness_calculator.js"));
  const calculator = await build(fs.readFileSync(path.join(js, `${name}.wasm`)));
  // sanityCheck = true: throw on any unsatisfied constraint.
  return (input) => calculator.calculateWitness(input, true);
}

/** Leaf 1 of an otherwise empty tree, so the path has a 1 bit and 0 bits. */
function merklePath(leaf, sibling = 0n) {
  const pathElements = [hash([1n, sibling])];
  const pathIndices = [1];
  let node = hash([pathElements[0], hash([1n, leaf])]);
  let zero = hash([1n, 0n]);
  for (let level = 1; level < DEPTH; level++) {
    zero = hash([zero, zero]);
    pathElements.push(zero);
    pathIndices.push(0);
    node = hash([node, zero]);
  }
  return { root: node, pathElements, pathIndices };
}

const secret = 111n;
const salt = 222n;
const blindingFactor = 333n;
const daoId = 1n;
const proposalId = 2n;

beforeAll(async () => {
  poseidon = await buildPoseidon();
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), "zkvote-soundness-"));
});

afterAll(() => fs.rmSync(outDir, { recursive: true, force: true }));

describe("vote.circom soundness", () => {
  let witness;
  let valid;

  beforeAll(async () => {
    witness = await compile("vote");
    const commitment = hash([DOMAIN_TAG, secret, salt, blindingFactor]);
    const tree = merklePath(commitment);
    valid = {
      ...tree,
      nullifier: hash([secret, daoId, proposalId]),
      daoId,
      proposalId,
      voteChoice: 1n,
      numCandidates: 3n,
      secret,
      salt,
      blindingFactor,
    };
  }, 120_000);

  test("accepts an honest witness", async () => {
    await expect(witness(valid)).resolves.toBeDefined();
  });

  test.each([
    ["voteChoice = numCandidates", { voteChoice: 3n }],
    ["voteChoice = p - 1", { voteChoice: FIELD_PRIME - 1n }],
    ["voteChoice = 2^32", { voteChoice: 1n << 32n }],
    ["numCandidates = 2^32", { numCandidates: 1n << 32n }],
    ["numCandidates = p - 1", { numCandidates: FIELD_PRIME - 1n }],
  ])("rejects %s", async (_name, forged) => {
    await expect(witness({ ...valid, ...forged })).rejects.toThrow();
  });

  test("rejects a non-binary path bit", async () => {
    const pathIndices = [2, ...valid.pathIndices.slice(1)];
    await expect(witness({ ...valid, pathIndices })).rejects.toThrow();
  });
});

describe("exclusion_proof.circom soundness", () => {
  let witness;
  let valid;

  beforeAll(async () => {
    witness = await compile("exclusion_proof");
    const commitment = hash([DOMAIN_TAG, secret, salt, blindingFactor]);
    const before = merklePath(commitment);
    const after = merklePath(0n);
    valid = {
      historicalRoot: before.root,
      currentRoot: after.root,
      daoId,
      leafIndex: 1n,
      commitment,
      historicalPathElements: before.pathElements,
      historicalPathIndices: before.pathIndices,
      currentPathElements: after.pathElements,
      currentPathIndices: after.pathIndices,
      secret,
      salt,
      blindingFactor,
    };
  }, 120_000);

  test("accepts an honest revocation witness", async () => {
    await expect(witness(valid)).resolves.toBeDefined();
  });

  test("rejects a leafIndex that does not match the path", async () => {
    await expect(witness({ ...valid, leafIndex: 0n })).rejects.toThrow();
  });

  test("rejects 'revoking' a live member via an empty neighbour's path", async () => {
    // The member is still at position 1; position 0 is empty. A consistent
    // path to position 0 must not prove anything about leafIndex 1.
    await expect(
      witness({
        ...valid,
        currentRoot: valid.historicalRoot,
        currentPathElements: [
          hash([1n, valid.commitment]),
          ...valid.historicalPathElements.slice(1),
        ],
        currentPathIndices: valid.historicalPathIndices.map(() => 0),
      }),
    ).rejects.toThrow();
  });

  test.each(["historicalPathIndices", "currentPathIndices"])(
    "rejects non-binary %s",
    async (key) => {
      const bits = [2, ...valid[key].slice(1)];
      await expect(witness({ ...valid, [key]: bits })).rejects.toThrow();
    },
  );
});
