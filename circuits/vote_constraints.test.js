const path = require("path");
const wasm_tester = require("circom_tester").wasm;
const { buildPoseidon } = require("circomlibjs");

const LEVELS = 18;
let poseidon;
let F;
let circuit;

function hash(inputs) {
  return F.toObject(poseidon(inputs.map((value) => BigInt(value))));
}

function merkleForLeafZero(leaf) {
  const zeros = [0n];
  for (let i = 0; i < LEVELS; i++) zeros.push(hash([zeros[i], zeros[i]]));
  const pathElements = [];
  const pathIndices = [];
  let current = hash([1n, BigInt(leaf)]);
  for (let i = 0; i < LEVELS; i++) {
    pathElements.push(zeros[i]);
    pathIndices.push(0);
    current = hash([current, zeros[i]]);
  }
  return { root: current, pathElements, pathIndices };
}

function validInput(overrides = {}) {
  const secret = 111n;
  const salt = 222n;
  const daoId = 1n;
  const proposalId = 7n;
  const blindingFactor = 333n;
  const commitment = hash([
    19666041591797403834655481403982443037438503980743793537655983658411276515161n,
    secret,
    salt,
    blindingFactor,
  ]);
  const { root, pathElements, pathIndices } = merkleForLeafZero(commitment);
  return {
    root,
    nullifier: hash([secret, daoId, proposalId]),
    daoId,
    proposalId,
    voteChoice: 2n,
    numCandidates: 3n,
    secret,
    salt,
    blindingFactor,
    pathElements,
    pathIndices,
    ...overrides,
  };
}

async function expectUnsatisfied(input) {
  await expect(circuit.calculateWitness(input, true)).rejects.toThrow();
}

beforeAll(async () => {
  poseidon = await buildPoseidon();
  F = poseidon.F;
  circuit = await wasm_tester(path.join(__dirname, "vote.circom"), {
    include: [path.join(__dirname, "node_modules")],
  });
}, 180000);

describe("vote_template.circom constraint boundaries", () => {
  test("accepts a valid depth-18 vote witness", async () => {
    const witness = await circuit.calculateWitness(validInput(), true);
    await circuit.checkConstraints(witness);
  });

  test("rejects a voteChoice outside the 32-bit integer range", async () => {
    await expectUnsatisfied(validInput({ voteChoice: 1n << 32n }));
  });

  test("rejects numCandidates outside the 32-bit integer range", async () => {
    await expectUnsatisfied(validInput({ numCandidates: (1n << 32n) + 1n }));
  });

  test("rejects an out-of-range candidate index", async () => {
    await expectUnsatisfied(validInput({ voteChoice: 3n, numCandidates: 3n }));
  });

  test("rejects a public root that does not match the private Merkle path", async () => {
    const input = validInput();
    input.root += 1n;
    await expectUnsatisfied(input);
  });

  test("rejects a zero or incorrectly derived nullifier", async () => {
    await expectUnsatisfied(validInput({ nullifier: 0n }));
    await expectUnsatisfied(validInput({ nullifier: 1n }));
  });

  test("rejects a non-boolean Merkle path index", async () => {
    const input = validInput();
    input.pathIndices = [...input.pathIndices];
    input.pathIndices[0] = 2n;
    await expectUnsatisfied(input);
  });
});