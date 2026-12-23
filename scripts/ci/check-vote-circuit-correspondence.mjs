import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relative) => readFileSync(path.join(root, relative), "utf8");
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const circuit = read("circuits/vote_template.circom");
const wrapper = read("circuits/vote.circom");
const merkle = read("circuits/merkle_tree.circom");
const coq = read("formal-model/vote/VoteRelation.v");
const r1csPath = path.join(root, "circuits/build/formal-vote/vote.r1cs");
const wasmPath = path.join(root, "circuits/build/formal-vote/vote_js/vote.wasm");
const failures = [];

const publicList = wrapper.match(/component\s+main\s*\{\s*public\s*\[([^\]]+)\]\s*\}/s)?.[1]
  ?.split(",")
  .map((signal) => signal.trim());
const expectedPublicList = [
  "root",
  "nullifier",
  "daoId",
  "proposalId",
  "voteChoice",
  "numCandidates",
];
if (JSON.stringify(publicList) !== JSON.stringify(expectedPublicList)) {
  failures.push(`vote.circom public input order changed: ${JSON.stringify(publicList)}`);
}

const requiredCircuitMappings = [
  ["private commitment inputs", /Poseidon\(4\)[\s\S]*?commitmentHasher\.inputs\[0\] <== DOMAIN_TAG;[\s\S]*?commitmentHasher\.inputs\[1\] <== secret;[\s\S]*?commitmentHasher\.inputs\[2\] <== salt;[\s\S]*?commitmentHasher\.inputs\[3\] <== blindingFactor;/],
  ["commitment is Merkle leaf", /commitment <== commitmentHasher\.out;[\s\S]*?merkleProof\.leaf <== commitment;/],
  ["Merkle path witness wiring", /merkleProof\.pathElements\[i\] <== pathElements\[i\];[\s\S]*?merkleProof\.pathIndices\[i\] <== pathIndices\[i\];/],
  ["root equality", /root === merkleProof\.root;/],
  ["election-scoped nullifier hash", /Poseidon\(3\)[\s\S]*?nullifierHasher\.inputs\[0\] <== secret;[\s\S]*?nullifierHasher\.inputs\[1\] <== daoId;[\s\S]*?nullifierHasher\.inputs\[2\] <== proposalId;[\s\S]*?nullifier === nullifierHasher\.out;/],
  ["zero-nullifier rejection", /nullifierIsZero\.in <== nullifier;\s*nullifierIsZero\.out === 0;/],
  ["32-bit vote-choice range", /Num2Bits\(32\)[\s\S]*?voteChoiceBits\.in <== voteChoice;/],
  ["32-bit candidate-count range", /Num2Bits\(32\)[\s\S]*?numCandidatesBits\.in <== numCandidates;/],
  ["candidate ordering", /validChoice\.in\[0\] <== voteChoice;\s*validChoice\.in\[1\] <== numCandidates;\s*validChoice\.out === 1;/],
];
for (const [label, pattern] of requiredCircuitMappings) {
  if (!pattern.test(circuit)) failures.push(`Missing circuit constraint mapping: ${label}`);
}

for (const [label, pattern] of [
  ["boolean Merkle directions", /pathIndices\[i\] \* \(pathIndices\[i\] - 1\) === 0;/],
  ["leaf domain separation", /leafHasher\.inputs\[0\] <== LEAF_DOMAIN;[\s\S]*?leafHasher\.inputs\[1\] <== leaf;/],
  ["Merkle selector wiring", /selectors\[i\]\.s <== pathIndices\[i\];[\s\S]*?hashers\[i\]\.inputs\[0\] <== selectors\[i\]\.out\[0\];[\s\S]*?hashers\[i\]\.inputs\[1\] <== selectors\[i\]\.out\[1\];/],
  ["Merkle root output", /root <== currentHash\[levels\];/],
]) {
  if (!pattern.test(merkle)) failures.push(`Missing Merkle constraint mapping: ${label}`);
}

for (const [label, pattern] of [
  ["six ordered public inputs", /root[\s\S]*nullifier[\s\S]*dao_id[\s\S]*proposal_id[\s\S]*vote_choice[\s\S]*num_candidates/],
  ["field and 32-bit range predicates", /in_fr[\s\S]*word32_modulus/],
  ["nullifier election binding", /poseidon3 \(secret w\) \(dao_id p\) \(proposal_id p\)/],
  ["Merkle eligibility relation", /merkle_member[\s\S]*root p/],
  ["election-scoped duplicate prevention boundary", /protocol_accepts[\s\S]*used_votes[\s\S]*dao_id p, proposal_id p, nullifier p/],
]) {
  if (!pattern.test(coq)) failures.push(`Missing Coq model mapping: ${label}`);
}

if (failures.length) {
  for (const failure of failures) console.error(`::error::${failure}`);
  process.exit(1);
}

let r1cs;
let wasm;
try {
  r1cs = readFileSync(r1csPath);
  wasm = readFileSync(wasmPath);
} catch {
  console.error(`::error::Compiled vote R1CS/WASM missing under ${path.relative(root, path.dirname(r1csPath))}`);
  process.exit(1);
}

const manifest = {
  circuit: "circuits/vote.circom",
  template: "circuits/vote_template.circom",
  publicSignals: expectedPublicList,
  circuitSourceSha256: sha256(Buffer.from(wrapper)),
  templateSourceSha256: sha256(Buffer.from(circuit)),
  merkleSourceSha256: sha256(Buffer.from(merkle)),
  coqModelSha256: sha256(Buffer.from(coq)),
  compiledR1csSha256: sha256(r1cs),
  compiledWasmSha256: sha256(wasm),
  coverageNote: "Hashes and source guards are review aids; they are not a semantic proof that the compiled R1CS implements the Coq relation.",
};

const output = process.argv[2];
if (output) writeFileSync(path.resolve(output), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify(manifest, null, 2));