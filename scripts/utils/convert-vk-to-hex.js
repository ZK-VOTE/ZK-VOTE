// Convert snarkjs verification_key.json to Soroban hex format.
// Usage: node scripts/utils/convert-vk-to-hex.js <path-to-verification_key.json>
//
// All endianness / G2 limb-order logic lives in circuits/conversion-utils.js.

const fs = require("fs");
const {
    convertVKeyToSoroban,
} = require("../../circuits/conversion-utils.js");

const vkPath =
    process.argv[2] || "frontend/public/circuits/comment/verification_key.json";
const vk = JSON.parse(fs.readFileSync(vkPath, "utf8"));
const converted = convertVKeyToSoroban(vk);

console.log("# Verification key in hex format for Soroban");
console.log(`# Source: ${vkPath}`);
console.log(`# Public inputs: ${vk.nPublic}`);
console.log(`# IC points: ${converted.ic.length}`);
console.log("");

console.log(`ALPHA="${converted.alpha}"`);
console.log(`BETA="${converted.beta}"`);
console.log(`GAMMA="${converted.gamma}"`);
console.log(`DELTA="${converted.delta}"`);

converted.ic.forEach((ic, i) => {
    console.log(`IC${i}="${ic}"`);
});

console.log("");
console.log("# JSON format for stellar contract invoke:");
console.log(`IC_JSON='["${converted.ic.join('", "')}"]'`);
