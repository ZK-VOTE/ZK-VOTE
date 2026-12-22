// Legacy byte-array wrapper around circuits/conversion-utils.js.
//
// The canonical CAP-74 big-endian / G2 imaginary-first logic lives in
// conversion-utils.js. This module keeps the historical `convertProof()`
// signature (byte arrays instead of hex strings) for existing callers.

const fs = require("fs");
const {
    convertProofToSoroban,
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

function convertProof(proofPath, publicPath) {
    const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
    const publicSignals = JSON.parse(fs.readFileSync(publicPath, "utf8"));
    const canonical = convertProofToSoroban(proof);

    return {
        proof: {
            a: hexToBytes(canonical.a),
            b: hexToBytes(canonical.b),
            c: hexToBytes(canonical.c),
        },
        publicSignals: publicSignals.map((s) => BigInt(s).toString()),
    };
}

function toHexString(bytes) {
    return Buffer.from(bytes).toString("hex");
}

if (require.main === module) {
    const proofPath = process.argv[2] || "proof.json";
    const publicPath = process.argv[3] || "public.json";

    if (!fs.existsSync(proofPath) || !fs.existsSync(publicPath)) {
        console.error(`Error: Proof files not found`);
        console.error("Run ./generate_proof.sh first");
        process.exit(1);
    }

    console.log("Converting proof to Soroban format...\n");

    const { proof, publicSignals } = convertProof(proofPath, publicPath);

    console.log("=== Proof (Hex) ===");
    console.log(`A (G1, 64 bytes): ${toHexString(proof.a)}`);
    console.log(`B (G2, 128 bytes): ${toHexString(proof.b)}`);
    console.log(`C (G1, 64 bytes): ${toHexString(proof.c)}`);

    console.log("\n=== Public Signals ===");
    console.log(`[0] Root:        ${publicSignals[0]}`);
    console.log(`[1] Nullifier:   ${publicSignals[1]}`);
    console.log(`[2] DAO ID:      ${publicSignals[2]}`);
    console.log(`[3] Proposal ID: ${publicSignals[3]}`);
    console.log(`[4] Vote Choice: ${publicSignals[4]} (${publicSignals[4] === "1" ? "YES" : "NO"})`);

    const outputPath = "proof_soroban.json";
    fs.writeFileSync(outputPath, JSON.stringify({
        proof: {
            a: toHexString(proof.a),
            b: toHexString(proof.b),
            c: toHexString(proof.c),
        },
        publicSignals,
    }, null, 2));

    console.log(`\nSaved to ${outputPath}`);

    console.log("\n=== Stellar CLI Vote Command ===");
    console.log(`
stellar contract invoke \\
  --id <VOTING_CONTRACT_ID> \\
  --source-account relayer \\
  -- vote \\
  --dao_id ${publicSignals[2]} \\
  --proposal_id ${publicSignals[3]} \\
  --vote_choice ${publicSignals[4] === "1"} \\
  --nullifier ${publicSignals[1]} \\
  --root ${publicSignals[0]} \\
  --proof '{"a": "${toHexString(proof.a)}", "b": "${toHexString(proof.b)}", "c": "${toHexString(proof.c)}"}'
  `);
}

module.exports = { convertProof, g1ToBytes, g2ToBytes, toHexString };
