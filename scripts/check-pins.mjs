import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
for (const path of ["../package.json", "../backend/package.json", "../circuits/package.json", "../frontend/package.json", "../tests/e2e/package.json"]) {
  const manifest = read(path);
  const snarkjs = manifest.dependencies?.snarkjs ?? manifest.devDependencies?.snarkjs;
  if (snarkjs !== "0.7.5") throw new Error(`${path}: snarkjs must be pinned to 0.7.5 (got ${snarkjs})`);
}
for (const path of ["../backend/package.json", "../frontend/package.json", "../tests/e2e/package.json"]) {
  const manifest = read(path);
  const sdk = manifest.dependencies?.["@stellar/stellar-sdk"];
  if (sdk !== "15.1.0") throw new Error(`${path}: @stellar/stellar-sdk must be pinned to 15.1.0 (got ${sdk})`);
}
if (!readFileSync(new URL("../rust-toolchain.toml", import.meta.url), "utf8").includes('"wasm32v1-none"')) {
  throw new Error("rust-toolchain.toml must pin the wasm32v1-none target");
}
console.log("Pinned toolchain versions verified");
