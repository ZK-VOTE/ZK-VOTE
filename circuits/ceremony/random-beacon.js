#!/usr/bin/env node

/**
 * Random Beacon Tool for MPC Ceremony Finalization
 *
 * Implements final Groth16 setup finalization using an unpredictable public
 * random beacon (e.g. Bitcoin block hash, Drand round, or high-entropy seed).
 *
 * This guarantees that even if all MPC participants colluded, the final
 * toxic waste cannot be reconstructed once the beacon entropy is applied.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const snarkjs = require("snarkjs");
const { program } = require("commander");

const config = require("./config.json");

/**
 * Fetch latest Bitcoin block hash or hash at specific height as entropy
 */
async function fetchBitcoinBlockHash(blockHeight) {
  if (!Number.isSafeInteger(Number(blockHeight)) || Number(blockHeight) <= 0) {
    throw new Error("A pinned Bitcoin beacon block height is required; latest-hash fallback is disabled");
  }
  const response = await fetch(
    `https://blockchain.info/block-height/${Number(blockHeight)}?format=json`,
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!response.ok) {
    throw new Error(`Bitcoin beacon provider returned HTTP ${response.status}`);
  const data = await response.json();
  const block = data?.blocks?.find((candidate) => candidate.main_chain === true)
    || data?.blocks?.[0];
  const blockHash = block?.hash?.toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(blockHash || "")) {
    throw new Error(`No valid Bitcoin block hash returned for pinned height ${blockHeight}`);
  }
  return blockHash;
}

async function resolvePinnedBeaconHash(customBeaconHash, blockHeight) {
  if (!Number.isSafeInteger(Number(blockHeight)) || Number(blockHeight) <= 0) {
    throw new Error("A pinned Bitcoin beacon block height is required; custom beacon-only finalization is disabled");
  }
  const pinnedBeaconHash = await fetchBitcoinBlockHash(blockHeight);
  if (customBeaconHash && customBeaconHash.toLowerCase() !== pinnedBeaconHash) {
    throw new Error("Custom beacon does not match the configured pinned Bitcoin block hash");
  }
  return pinnedBeaconHash;
}

/**
 * Apply random beacon to the final contribution zkey
 */
async function applyBeacon(transcriptDir, customBeaconHash, numIterations = 10, allowSystemEntropy = false) {
  const stateFile = path.join(transcriptDir, "coordinator-state.json");
  let state = {};
  if (fs.existsSync(stateFile)) {
    state = JSON.parse(fs.readFileSync(stateFile, "utf8"));
  }

  const lastContributionNum = state.contributionCount || 3;
  const inputZkey = path.join(transcriptDir, `phase2_${lastContributionNum}.zkey`);
  const outputZkey = path.join(transcriptDir, "phase2_final.zkey");

  if (!fs.existsSync(inputZkey)) {
    throw new Error(`Input zkey not found at ${inputZkey}`);
  }

  let beaconHash = customBeaconHash;
  console.log(`Fetching pinned Bitcoin beacon at block ${config.bitcoinBeaconBlock}...`);
  beaconHash = await resolvePinnedBeaconHash(beaconHash, config.bitcoinBeaconBlock);
  if (!/^[a-f0-9]{64}$/i.test(beaconHash) || /^0+$/.test(beaconHash)) {
    throw new Error("Beacon must be a non-zero, 32-byte hexadecimal hash");
  }

  console.log(`Applying random beacon:`);
  console.log(`  Beacon Hash: ${beaconHash}`);
  console.log(`  Iterations: 2^${numIterations}`);
  console.log(`  Input: ${inputZkey}`);
  console.log(`  Output: ${outputZkey}`);

  await snarkjs.zKey.beacon(
    inputZkey,
    outputZkey,
    "ZK-VOTE Random Beacon",
    beaconHash,
    numIterations
  );

  const fileBytes = fs.readFileSync(outputZkey);
  const finalFileHash = crypto.createHash("sha256").update(fileBytes).digest("hex");

  state.phase = "COMPLETED";
  state.zkeyBeaconHash = beaconHash.toLowerCase();
  state.zkeyBeaconBlock = Number(config.bitcoinBeaconBlock);
  const powersOfTauBeaconHash = state.powersOfTauBeaconHash;
  if (!/^[a-f0-9]{64}$/i.test(powersOfTauBeaconHash || "") || /^0+$/.test(powersOfTauBeaconHash)) {
    throw new Error("The transcript is missing its pinned Powers of Tau beacon hash");
  }
  state.beaconHash = crypto
    .createHash("sha256")
    .update(Buffer.concat([
      Buffer.from(powersOfTauBeaconHash, "hex"),
      Buffer.from(state.zkeyBeaconHash, "hex"),
    ]))
    .digest("hex");
  state.beaconIterations = numIterations;
  state.finalZkeyHash = finalFileHash;
  state.completedAt = Date.now();

  const tempStateFile = `${stateFile}.tmp`;
  fs.writeFileSync(tempStateFile, JSON.stringify(state, null, 2));
  fs.renameSync(tempStateFile, stateFile);

  console.log("✓ Random beacon successfully applied!");
  console.log(`  Final zkey SHA-256: ${finalFileHash}`);

  return {
    outputZkey,
    beaconHash,
    finalFileHash,
  };
}

program
  .command("apply")
  .option("--dir <path>", "Transcript directory", "./transcript")
  .option("--beacon <hash>", "Custom beacon hash (e.g. BTC block hash)")
  .option("--iter <number>", "Number of iterations (exponent)", 10)
  .option("--allow-system-entropy", "Explicitly allow local entropy fallback if external sources fail")
  .action(async (options) => {
    try {
      await applyBeacon(
        path.resolve(options.dir),
        options.beacon,
        parseInt(options.iter, 10),
        Boolean(options.allowSystemEntropy)
      );
    } catch (err) {
      console.error("✗ Failed to apply random beacon:", err.message);
      process.exit(1);
    }
  });

if (require.main === module) {
  if (process.argv.length <= 2) {
    applyBeacon(path.resolve("./transcript"), null, 10).catch((err) => {
      console.error("✗ Failed to apply random beacon:", err.message);
      process.exit(1);
    });
  } else {
    program.parse(process.argv);
  }
}

module.exports = {
  fetchBitcoinBlockHash,
  resolvePinnedBeaconHash,
  applyBeacon,
};
