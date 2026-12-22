/**
 * Known-answer tests for circuits/vote_v2.circom (#349, #1074).
 *
 * The authoritative commitment scheme is domain-separated with a blinding
 * factor: Poseidon(DOMAIN_TAG, secret, salt, blindingFactor). v1, v2 and the
 * comment circuits must all agree; `scripts/drift-guard.mjs` guards the
 * wiring so a test/circuit mismatch fails instead of silently assuming the
 * legacy 2-input Poseidon(secret, salt) form.
 *
 * Run with: npm test -- --testPathPattern=vote_v2
 * Requires the `circom` compiler (>= 2.1.8) on PATH.
 */
const fs = require("fs");
const path = require("path");
const os = require("os");

const extraPaths = [
  path.join(os.homedir(), ".cargo", "bin"),
  "/home/runner/.cargo/bin",
  "/usr/local/bin",
  "/usr/bin",
];
for (const p of extraPaths) {
  if (
    fs.existsSync(path.join(p, "circom")) &&
    !(process.env.PATH || "").includes(p)
  ) {
    process.env.PATH = `${p}:${process.env.PATH || ""}`;
  }
}

const wasm_tester = require("circom_tester").wasm;
const { buildPoseidon } = require("circomlibjs");

const LEVELS = 18; // matches `component main = VoteV2(18)` in vote_v2.circom
const DOMAIN_TAG =
  19666041591797403834655481403982443037438503980743793537655983658411276515161n;

const PUBLIC_SIGNALS = [
  "root",
  "nullifier",
  "familyNullifier",
  "daoId",
  "proposalId",
  "voteChoice",
  "numCandidates",
  "chainId",
  "nonce",
  "relayerAddress",
];

let poseidon;
let F;

function hash(inputs) {
  return F.toObject(poseidon(inputs.map((x) => BigInt(x))));
}

function merkleForLeafZero(leaf, levels) {
  const zeros = [0n];
  for (let i = 0; i < levels; i++) {
    zeros.push(hash([zeros[i], zeros[i]]));
  }
  const pathElements = [];
  const pathIndices = [];
  let cur = hash([1n, BigInt(leaf)]); // LEAF_DOMAIN = 1 (merkle_tree.circom)
  for (let i = 0; i < levels; i++) {
    pathElements.push(zeros[i]);
    pathIndices.push(0);
    cur = hash([cur, zeros[i]]);
  }
  return { root: cur, pathElements, pathIndices };
}

function buildVoteV2Input(overrides = {}) {
  const secret = 111n;
  const salt = 222n;
  const blindingFactor = 333n;
  const daoId = 1n;
  const proposalId = 7n;
  const chainId = 1n;
  const nonce = 0n;
  const voteChoice = 1n;
  const numCandidates = 3n;
  const relayerAddress = 0n;

  const commitment = hash([DOMAIN_TAG, secret, salt, blindingFactor]);
  const { root, pathElements, pathIndices } = merkleForLeafZero(
    commitment,
    LEVELS,
  );
  const familyNullifier = hash([secret, daoId, proposalId, chainId]);
  const nullifier = hash([secret, daoId, proposalId, chainId, nonce]);

  return {
    root,
    nullifier,
    familyNullifier,
    daoId,
    proposalId,
    voteChoice,
    numCandidates,
    chainId,
    nonce,
    relayerAddress,
    secret,
    salt,
    blindingFactor,
    pathElements,
    pathIndices,
    ...overrides,
  };
}

beforeAll(async () => {
  poseidon = await buildPoseidon();
  F = poseidon.F;
}, 30000);

test("all identity circuits share the DOMAIN_TAG constant", () => {
  const files = [
    "vote_template.circom",
    "comment.circom",
    "vote_v2.circom",
    "comment_v2.circom",
  ];
  for (const file of files) {
    const src = fs.readFileSync(path.join(__dirname, file), "utf8");
    const match = src.match(/var DOMAIN_TAG = (\d+);/);
    expect(match).not.toBeNull();
    expect(BigInt(match[1])).toBe(DOMAIN_TAG);
  }
});

describe("vote_v2.circom (real circom toolchain)", () => {
  let circuit;

  beforeAll(async () => {
    circuit = await wasm_tester(path.join(__dirname, "vote_v2.circom"), {
      include: [path.join(__dirname, "node_modules")],
    });
  }, 180000);

  test("declares the expected public signal set", () => {
    const src = fs.readFileSync(path.join(__dirname, "vote_v2.circom"), "utf8");
    const match = src.match(/component main \{public \[([^\]]+)\]\}/);
    expect(match).not.toBeNull();
    expect(match[1].split(",").map((s) => s.trim())).toEqual(PUBLIC_SIGNALS);
  });

  test("accepts a correctly-constructed vote proof", async () => {
    const witness = await circuit.calculateWitness(buildVoteV2Input(), true);
    await circuit.checkConstraints(witness);
  });

  test("accepts a revote with a distinct nonce", async () => {
    const witness = await circuit.calculateWitness(
      buildVoteV2Input({ nonce: 1n }),
      true,
    );
    await circuit.checkConstraints(witness);
  });

  test("rejects a non-binary voteChoice", async () => {
    let threw = false;
    try {
      const witness = await circuit.calculateWitness(
        buildVoteV2Input({ voteChoice: 5n }),
        true,
      );
      await circuit.checkConstraints(witness);
    } catch (e) {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  test("rejects a stale family nullifier", async () => {
    let threw = false;
    try {
      const witness = await circuit.calculateWitness(
        buildVoteV2Input({ familyNullifier: 999999n }),
        true,
      );
      await circuit.checkConstraints(witness);
    } catch (e) {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  test("rejects a commitment built with the legacy 2-input Poseidon(secret, salt)", async () => {
    const input = buildVoteV2Input();
    const { root, pathElements, pathIndices } = merkleForLeafZero(
      hash([input.secret, input.salt]),
      LEVELS,
    );
    input.root = root;
    input.pathElements = pathElements;
    input.pathIndices = pathIndices;

    let threw = false;
    try {
      const witness = await circuit.calculateWitness(input, true);
      await circuit.checkConstraints(witness);
    } catch (e) {
      threw = true;
    }
    expect(threw).toBe(true);
  });
});
