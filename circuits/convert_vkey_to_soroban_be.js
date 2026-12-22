#!/usr/bin/env node
// Convert snarkjs verification key to Soroban format (BIG-ENDIAN)
//
// After PR #1614, Soroban's BN254 host functions use BIG-ENDIAN byte order
// per CAP-74 and EIP-196/197 (Ethereum precompile format).
//
// G1 format: be_bytes(X) || be_bytes(Y)
// G2 format: be_bytes(X.c1) || be_bytes(X.c0) || be_bytes(Y.c1) || be_bytes(Y.c0)
//
// snarkjs outputs G2 as [[c0, c1], [c0, c1]], so we need to swap within each pair.
//
// The actual conversion lives in conversion-utils.js (shared with the parity
// test suite) so the tested code path is byte-for-byte the one used here.

const fs = require("fs");
const path = require("path");
const { convertVKeyToSoroban } = require("./conversion-utils.js");

const args = process.argv.slice(2);
const singleWriter = args.includes("--single-writer");
const copyDirIndex = args.indexOf("--copy-dir");
const copyDir =
    copyDirIndex >= 0 ? args[copyDirIndex + 1] : path.join(__dirname, "..");
const positional = args.filter(
    (arg, index) =>
        !arg.startsWith("--") &&
        !(copyDirIndex >= 0 && index === copyDirIndex + 1),
);

const vkeyFile = positional[0] || "build/verification_key.json";
const vkey = JSON.parse(fs.readFileSync(vkeyFile, "utf8"));

console.log(
    "Converting verification key to Soroban format (BIG-ENDIAN per PR #1614)...\n",
);

const sorobanVK = convertVKeyToSoroban(vkey);
const { alpha, beta, gamma, delta, ic } = sorobanVK;

console.log("=== Verification Key (Hex, BIG-ENDIAN) ===");
console.log(`Alpha (G1, 64 bytes): ${alpha}`);
console.log(`Beta  (G2, 128 bytes): ${beta}`);
console.log(`Gamma (G2, 128 bytes): ${gamma}`);
console.log(`Delta (G2, 128 bytes): ${delta}`);
console.log(`IC (${ic.length} G1 points):`);
ic.forEach((point, i) => {
    console.log(`  IC[${i}]: ${point}`);
});
console.log("");

// One payload, written by this script only. Every copy is byte-identical.
const payload = JSON.stringify(sorobanVK, null, 2) + "\n";
const outputFile =
    positional[1] || path.join(__dirname, "build", "verification_key_soroban.json");

function writeCopy(target) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, payload);
    console.log(`Saved to ${target}`);
}

writeCopy(outputFile);

if (singleWriter) {
    const copies = [
        path.join(copyDir, "build", "verification_key_soroban.json"),
        path.join(
            copyDir,
            "frontend",
            "public",
            "circuits",
            "verification_key_soroban.json",
        ),
        path.join(
            copyDir,
            "frontend",
            "src",
            "lib",
            "verification_key_soroban.json",
        ),
    ];
    for (const target of copies) {
        if (path.resolve(target) !== path.resolve(outputFile)) writeCopy(target);
    }
}

console.log("\n=== Encoding Notes ===");
console.log("- G1 points: X || Y (big-endian, 64 bytes total)");
console.log("- G2 points: X.c1 || X.c0 || Y.c1 || Y.c0 (big-endian, 128 bytes total)");
console.log("- Extension field: c1 (imaginary) before c0 (real) per CAP-74");
console.log("");
