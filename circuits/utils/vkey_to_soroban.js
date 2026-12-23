// Legacy byte-array wrapper around circuits/conversion-utils.js.
//
// The canonical CAP-74 big-endian / G2 imaginary-first logic lives in
// conversion-utils.js. This module keeps the historical
// `convertVerificationKey()` signature (byte arrays instead of hex strings).

const fs = require("fs");
const {
    convertVKeyToSoroban,
    convertG1Point,
    convertG2Point,
    hexToBytes,
} = require("../conversion-utils.js");

function g1ToBytes(point) {
    return hexToBytes(convertG1Point(point));
}

function g2ToBytes(point) {
    return hexToBytes(convertG2Point(point));
}

function convertVerificationKey(vkeyPath) {
    const vkey = JSON.parse(fs.readFileSync(vkeyPath, "utf8"));
    const canonical = convertVKeyToSoroban(vkey);

    return {
        protocol: vkey.protocol,
        curve: vkey.curve,
        nPublic: vkey.nPublic,
        alpha: hexToBytes(canonical.alpha),
        beta: hexToBytes(canonical.beta),
        gamma: hexToBytes(canonical.gamma),
        delta: hexToBytes(canonical.delta),
        ic: canonical.ic.map(hexToBytes),
    };
}

function toHexString(bytes) {
    return Buffer.from(bytes).toString("hex");
}

function toRustBytes(bytes) {
    return `[${bytes.join(", ")}]`;
}

if (require.main === module) {
    const vkeyPath = process.argv[2] || "build/verification_key.json";

    if (!fs.existsSync(vkeyPath)) {
        console.error(`Error: Verification key not found at ${vkeyPath}`);
        console.error("Run ./compile.sh first to generate the verification key");
        process.exit(1);
    }

    console.log("Converting verification key to Soroban format...\n");

    const sorobanVkey = convertVerificationKey(vkeyPath);

    console.log("=== Verification Key (Hex) ===");
    console.log(`Alpha (G1, 64 bytes): ${toHexString(sorobanVkey.alpha)}`);
    console.log(`Beta  (G2, 128 bytes): ${toHexString(sorobanVkey.beta)}`);
    console.log(`Gamma (G2, 128 bytes): ${toHexString(sorobanVkey.gamma)}`);
    console.log(`Delta (G2, 128 bytes): ${toHexString(sorobanVkey.delta)}`);
    console.log(`IC (${sorobanVkey.ic.length} G1 points):`);
    sorobanVkey.ic.forEach((ic, i) => {
        console.log(`  IC[${i}]: ${toHexString(ic)}`);
    });

    const outputPath = vkeyPath.replace(".json", "_soroban.json");
    fs.writeFileSync(outputPath, JSON.stringify({
        alpha: toHexString(sorobanVkey.alpha),
        beta: toHexString(sorobanVkey.beta),
        gamma: toHexString(sorobanVkey.gamma),
        delta: toHexString(sorobanVkey.delta),
        ic: sorobanVkey.ic.map(toHexString),
    }, null, 2));

    console.log(`\nSaved to ${outputPath}`);

    console.log("\n=== Rust Code Snippet ===");
    console.log(`
// In your Soroban contract:
let vk = VerificationKey {
    alpha: BytesN::from_array(&env, &hex::decode("${toHexString(sorobanVkey.alpha)}").unwrap().try_into().unwrap()),
    beta: BytesN::from_array(&env, &hex::decode("${toHexString(sorobanVkey.beta)}").unwrap().try_into().unwrap()),
    gamma: BytesN::from_array(&env, &hex::decode("${toHexString(sorobanVkey.gamma)}").unwrap().try_into().unwrap()),
    delta: BytesN::from_array(&env, &hex::decode("${toHexString(sorobanVkey.delta)}").unwrap().try_into().unwrap()),
    ic: vec![&env,
        ${sorobanVkey.ic.map((ic) =>
          `BytesN::from_array(&env, &hex::decode("${toHexString(ic)}").unwrap().try_into().unwrap())`
        ).join(",\n        ")}
    ],
};
  `);
}

module.exports = {
    convertVerificationKey,
    g1ToBytes,
    g2ToBytes,
    toHexString,
    toRustBytes,
};
