/**
 * Verify that the committed Soroban verification-key artifacts are exactly
 * what circuits/conversion-utils.js produces and that both published copies
 * are byte-identical. Fails CI on any checksum mismatch.
 */

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const scriptsDir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(scriptsDir, "..");

const checksumFile = path.join(root, "circuits", "checksums.sha256");
const sourceRel = "frontend/public/circuits/comment/verification_key.json";
const sorobanRel = "frontend/public/circuits/comment/verification_key_soroban.json";
const buildRel = "build/verification_key_soroban.json";

const { convertVKeyToSoroban } = require(path.join(root, "circuits", "conversion-utils.js"));

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

const sourceBytes = fs.readFileSync(path.join(root, sourceRel));
const vkey = JSON.parse(sourceBytes.toString("utf8"));
const sorobanPayload = JSON.stringify(convertVKeyToSoroban(vkey), null, 2) + "\n";

// The artifact must be JSON, never a log banner from the converter.
const parsed = JSON.parse(sorobanPayload);
for (const key of ["alpha", "beta", "gamma", "delta"]) {
  if (typeof parsed[key] !== "string") throw new Error(`Soroban VK is missing ${key}`);
}
if (!Array.isArray(parsed.ic)) throw new Error("Soroban VK is missing ic");

const expected = new Map([
  [sourceRel, sha256(sourceBytes)],
  [sorobanRel, sha256(sorobanPayload)],
  [buildRel, sha256(sorobanPayload)],
]);

const checksums = new Map();
for (const line of fs.readFileSync(checksumFile, "utf8").split("\n")) {
  if (!line.trim()) continue;
  const match = line.match(/^([0-9a-f]{64})\s{2}(.+)$/);
  if (!match) throw new Error(`Malformed checksum line: ${line}`);
  checksums.set(match[2], match[1]);
}

let failed = false;
for (const [rel, hash] of expected) {
  const recorded = checksums.get(rel);
  if (!recorded) {
    console.error(`  - missing checksum for ${rel}`);
    failed = true;
  } else if (recorded !== hash) {
    console.error(`  - checksum mismatch for ${rel}: recorded ${recorded}, expected ${hash}`);
    failed = true;
  }
}

if (failed) {
  console.error("VK artifact checksum verification failed.");
  process.exit(1);
}

console.log(
  `VK artifacts verified: source + ${sorobanRel} and ${buildRel} are byte-identical (${expected.get(sorobanRel)}).`,
);
