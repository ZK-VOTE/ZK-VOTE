#!/usr/bin/env node

/**
 * MPC Ceremony Verification and Parameter Extraction Tool
 *
 * Verifies:
 * - Configured minimum contributor count
 * - Local artifact hashes and contribution ordering
 * - Beacon-bound transcript hash construction
 * - Final zkey hash consistency
 *
 * Mathematical checks run by default against the finalized Powers of Tau,
 * configured R1CS, and final zkey. The external beacon source still requires
 * independent verification; the chain records its commitment, not an SPV proof.
 *
 * Extracts:
 * - Final verification key JSON
 * - vk_hash (SHA-256 of canonical VK representation)
 * - Registration payload for Soroban TranscriptRegistry
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const snarkjs = require("snarkjs");
const { fetchBitcoinBlockHash } = require("./random-beacon");
const { g1ToBytes, g2ToBytes } = require("../utils/vkey_to_soroban");
let program = null;
try {
  program = require("commander").program;
} catch (e) {
  // commander is optional
}

const config = require("./config.json");

function computeFileHash(filePath) {
  const fileBytes = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(fileBytes).digest("hex");
}

function isHash(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
}

function hashPair(left, right) {
  return crypto
    .createHash("sha256")
    .update(Buffer.concat([Buffer.from(left, "hex"), Buffer.from(right, "hex")]))
    .digest("hex");
}

function computeContributionChain(contributions) {
  let prevHash = "0".repeat(64);
  return contributions.map((contribution, index) => {
    if (!isHash(contribution.fileHash)) {
      throw new Error(`Invalid contribution hash at step ${index + 1}`);
    }
    const newHash = hashPair(prevHash, contribution.fileHash);
    const contributor = contribution.contributor || {};
    const contributorTag = crypto
      .createHash("sha256")
      .update(String(contributor.id || contributor.name || `contributor-${index + 1}`))
      .digest("hex");
    const record = {
      step: index + 1,
      prev_hash: prevHash,
      contribution_hash: contribution.fileHash.toLowerCase(),
      new_hash: newHash,
      contributor_tag: contributorTag,
    };
    prevHash = newHash;
    return record;
  });
}

function computeTranscriptHash(
  contributions,
  beaconHash,
  powersOfTauHash,
  finalZkeyHash,
  vkHash,
) {
  if (!isHash(beaconHash)) {
    throw new Error("A pinned 32-byte public beacon hash is required");
  }
  for (const [label, hash] of [
    ["Powers of Tau artifact", powersOfTauHash],
    ["final zkey artifact", finalZkeyHash],
    ["verification key", vkHash],
  ]) {
    if (!isHash(hash) || /^0+$/.test(hash)) {
      throw new Error(`A non-zero SHA-256 hash for the ${label} is required`);
    }
  }
  const chain = computeContributionChain(contributions);
  const chainTip = chain.length ? chain[chain.length - 1].new_hash : "0".repeat(64);
  const beaconBoundTip = hashPair(chainTip, beaconHash);
  const parameterHashes = hashPair(powersOfTauHash, finalZkeyHash);
  const artifactsHash = hashPair(parameterHashes, vkHash);
  return hashPair(beaconBoundTip, artifactsHash);
}

function computeVkHash(vk) {
  // Match Voting::hash_vk exactly: alpha, beta, gamma, delta, then IC points,
  // with coordinates encoded as 32-byte big-endian integers.
  const points = [
    g1ToBytes(vk.vk_alpha_1),
    g2ToBytes(vk.vk_beta_2),
    g2ToBytes(vk.vk_gamma_2),
    g2ToBytes(vk.vk_delta_2),
    ...vk.IC.map(g1ToBytes),
  ];
  return crypto
    .createHash("sha256")
    .update(Buffer.concat(points.map((point) => Buffer.from(point))))
    .digest("hex");
}

async function verifyCeremony(
  transcriptDir,
  { verifyCryptography = true, verifyBeaconSource = true } = {},
) {
  console.log("=== Verifying MPC Ceremony Transcript ===");
  const stateFile = path.join(transcriptDir, "coordinator-state.json");
  if (!fs.existsSync(stateFile)) {
    throw new Error(`State file not found at ${stateFile}`);
  }

  const state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
  console.log(`Phase: ${state.phase}`);
  console.log(`Total contributions: ${state.contributions ? state.contributions.length : 0}`);

  if (state.phase !== "COMPLETED") {
    throw new Error(`Ceremony is not finalized (phase: ${state.phase || "unknown"})`);
  }
  const beaconHash = state.beaconHash || (state.beacon && state.beacon.hash);
  if (!isHash(beaconHash) || /^0+$/.test(beaconHash)) {
    throw new Error("A non-zero, 32-byte public beacon hash is required");
  }
  if (
    !isHash(state.powersOfTauBeaconHash)
    || !isHash(state.zkeyBeaconHash)
    || /^0+$/.test(state.powersOfTauBeaconHash)
    || /^0+$/.test(state.zkeyBeaconHash)
    || state.powersOfTauBeaconHash === state.zkeyBeaconHash
    || hashPair(state.powersOfTauBeaconHash, state.zkeyBeaconHash) !== beaconHash
  ) {
    throw new Error("Powers of Tau and zkey beacon commitments are missing, reused, or inconsistent");
  }
  if (verifyBeaconSource) {
    const powersOfTauHeight = Number(config.powersOfTauBeaconBlock);
    const zkeyHeight = Number(config.bitcoinBeaconBlock);
    if (
      !Number.isSafeInteger(powersOfTauHeight)
      || powersOfTauHeight <= 0
      || !Number.isSafeInteger(zkeyHeight)
      || zkeyHeight <= 0
      || powersOfTauHeight === zkeyHeight
      || Number(state.powersOfTauBeaconBlock) !== powersOfTauHeight
      || Number(state.zkeyBeaconBlock) !== zkeyHeight
    ) {
      throw new Error("Pinned, distinct beacon block heights are missing or inconsistent");
    }
    const [expectedPowersOfTauBeacon, expectedZkeyBeacon] = await Promise.all([
      fetchBitcoinBlockHash(powersOfTauHeight),
      fetchBitcoinBlockHash(zkeyHeight),
    ]);
    if (
      state.powersOfTauBeaconHash.toLowerCase() !== expectedPowersOfTauBeacon
      || state.zkeyBeaconHash.toLowerCase() !== expectedZkeyBeacon
    ) {
      throw new Error("Recorded beacon hashes do not match the configured pinned Bitcoin blocks");
    }
  }

  const contributions = state.contributions || [];
  if (contributions.length < config.minContributors) {
    throw new Error(
      `Insufficient contributions: expected at least ${config.minContributors}, got ${contributions.length}`
    );
  }
  if (state.contributionCount !== contributions.length) {
    throw new Error("Contribution count does not match the recorded contribution list");
  }

  // Verify every locally available Phase 2 artifact and enforce gap-free ordering.
  for (let i = 0; i < contributions.length; i++) {
    const c = contributions[i];
    if (c.num !== i + 1 || !isHash(c.fileHash)) {
      throw new Error(`Invalid contribution sequence or hash at step ${i + 1}`);
    }
    console.log(`Verifying contribution #${c.num} (${c.contributor ? c.contributor.name : "anonymous"})...`);

    const zkeyFile = path.join(transcriptDir, `phase2_${c.num}.zkey`);
    if (!fs.existsSync(zkeyFile)) {
      throw new Error(`Contribution artifact is missing: ${zkeyFile}`);
    }
    const realHash = computeFileHash(zkeyFile);
    if (realHash !== c.fileHash.toLowerCase()) {
      throw new Error(
        `Hash mismatch for contribution #${c.num}: expected ${c.fileHash}, got ${realHash}`
      );
    }
    console.log(`  ✓ File hash verified: ${realHash.substring(0, 16)}...`);
  }

  const finalZkeyPath = path.join(transcriptDir, "phase2_final.zkey");
  if (!fs.existsSync(finalZkeyPath) || !isHash(state.finalZkeyHash)) {
    throw new Error("Final zkey or its recorded SHA-256 hash is missing");
  }
  const finalZkeyHash = computeFileHash(finalZkeyPath);
  if (finalZkeyHash !== state.finalZkeyHash.toLowerCase()) {
    throw new Error("Final zkey hash does not match coordinator state");
  }
  const powersOfTauPath = path.join(transcriptDir, "phase1_beacon.ptau");
  if (!fs.existsSync(powersOfTauPath) || !isHash(state.powersOfTauFinalHash)) {
    throw new Error("Finalized Powers of Tau artifact or its recorded hash is missing");
  }
  if (computeFileHash(powersOfTauPath) !== state.powersOfTauFinalHash.toLowerCase()) {
    throw new Error("Finalized Powers of Tau artifact hash does not match coordinator state");
  }

  let vkHash;
  let vk;
  const powersOfTauHash = state.powersOfTauFinalHash.toLowerCase();
  if (verifyCryptography) {
    const r1csPath = path.resolve(
      __dirname,
      config.r1csPath || config.circuitPath.replace(/\.circom$/, ".r1cs"),
    );
    if (!fs.existsSync(r1csPath)) {
      throw new Error(`Circuit R1CS is required for mathematical verification: ${r1csPath}`);
    }
    if (await snarkjs.powersOfTau.verify(powersOfTauPath) !== true) {
      throw new Error("Finalized Powers of Tau contribution failed mathematical verification");
    }
    if (await snarkjs.zKey.verifyFromR1cs(r1csPath, powersOfTauPath, finalZkeyPath) !== true) {
      throw new Error("Final zkey failed mathematical verification against the R1CS and Powers of Tau artifact");
    }
    vk = await snarkjs.zKey.exportVerificationKey(finalZkeyPath);
    vkHash = computeVkHash(vk);
    if (
      computeFileHash(powersOfTauPath) !== powersOfTauHash
      || computeFileHash(finalZkeyPath) !== finalZkeyHash
    ) {
      throw new Error("A ceremony artifact changed during mathematical verification");
    }
  } else {
    // Used only by the synthetic integrity fixture; it is not a production verification mode.
    vkHash = state.testVkHash;
    if (!isHash(vkHash) || /^0+$/.test(vkHash)) {
      throw new Error("Synthetic integrity fixture is missing its VK hash");
    }
  }

  const transcriptHash = computeTranscriptHash(
    contributions,
    beaconHash,
    powersOfTauHash,
    finalZkeyHash,
    vkHash,
  );
  const contributionChain = computeContributionChain(contributions);

  console.log("\n✓ Contribution artifacts and beacon-bound transcript hashes verified.");
  console.log(`  Contributors: ${contributions.length}`);
  console.log(`  Beacon Hash: ${beaconHash}`);
  console.log(`  Transcript Hash: ${transcriptHash}`);

  return {
    verified: true,
    contributorCount: contributions.length,
    transcriptHash,
    beaconHash,
    powersOfTauHash,
    finalZkeyHash,
    vkHash,
    vk,
    contributionChain,
    circuit: config.circuit,
  };
}

async function extractParameters(transcriptDir, outputDir) {
  const result = await verifyCeremony(transcriptDir);

  const finalZkeyPath = path.join(transcriptDir, "phase2_final.zkey");
  const fallbackZkeyPath = path.join(
    transcriptDir,
    `phase2_${result.contributorCount}.zkey`
  );
  const activeZkey = fs.existsSync(finalZkeyPath)
    ? finalZkeyPath
    : fs.existsSync(fallbackZkeyPath)
    ? fallbackZkeyPath
    : null;

  if (!activeZkey) {
    throw new Error(
      `No final zkey found in ${transcriptDir} (checked phase2_final.zkey and phase2_${result.contributorCount}.zkey)`
    );
  }

  console.log(`\nExtracting verification key from ${activeZkey}...`);
  const vk = result.vk || await snarkjs.zKey.exportVerificationKey(activeZkey);

  const outDir = outputDir || transcriptDir;
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  const vkPath = path.join(outDir, "verification_key.json");
  fs.writeFileSync(vkPath, JSON.stringify(vk, null, 2));
  console.log(`✓ Verification key written to ${vkPath}`);

  const vkHash = result.vkHash;
  console.log(`  VK Hash (SHA-256): ${vkHash}`);

  // Generate on-chain registration payload
  const registrationPayload = {
    circuit_id: config.circuit,
    transcript_hash: result.transcriptHash,
    vk_hash: vkHash,
    powers_of_tau_hash: result.powersOfTauHash,
    final_zkey_hash: result.finalZkeyHash,
    contributors_count: result.contributorCount,
    beacon_hash: result.beaconHash,
    contribution_chain: result.contributionChain,
    extracted_at: new Date().toISOString(),
  };

  const payloadPath = path.join(outDir, "transcript_attestation.json");
  fs.writeFileSync(payloadPath, JSON.stringify(registrationPayload, null, 2));
  console.log(`✓ Transcript attestation payload written to ${payloadPath}`);

  return {
    vk,
    vkHash,
    transcriptHash: result.transcriptHash,
    registrationPayload,
  };
}

if (program) {
  program
    .command("verify")
    .option("--dir <path>", "Transcript directory", "./transcript")
    .action(async (options) => {
      try {
        await verifyCeremony(path.resolve(options.dir));
      } catch (err) {
        console.error("✗ Ceremony verification failed:", err.message);
        process.exit(1);
      }
    });

  program
    .command("extract")
    .option("--dir <path>", "Transcript directory", "./transcript")
    .option("--out <path>", "Output directory", "./transcript")
    .action(async (options) => {
      try {
        await extractParameters(path.resolve(options.dir), path.resolve(options.out));
      } catch (err) {
        console.error("✗ Parameter extraction failed:", err.message);
        process.exit(1);
      }
    });
}

if (require.main === module) {
  if (process.argv.length <= 2 || !program) {
    // Default action: verify
    verifyCeremony(path.resolve("./transcript")).catch((err) => {
      console.error("✗ Ceremony verification failed:", err.message);
      process.exit(1);
    });
  } else {
    program.parse(process.argv);
  }
}

module.exports = {
  verifyCeremony,
  extractParameters,
  computeFileHash,
  computeTranscriptHash,
  computeContributionChain,
  computeVkHash,
  hashPair,
};
