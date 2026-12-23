#!/usr/bin/env node

/**
 * Integrity test for ceremony transcript files (synthetic artifacts only)
 *
 * Verifies file hashes, contribution ordering, final artifact consistency,
 * beacon presence, and rejection of tampered files. It does not verify Groth16
 * contribution mathematics or the public beacon source.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const assert = require("assert");
const config = require("./config.json");

const {
  verifyCeremony,
  hashPair,
  computeVkHash,
} = require("./verify-ceremony");
const { resolvePinnedBeaconHash } = require("./random-beacon");
const { g1ToBytes, g2ToBytes } = require("../utils/vkey_to_soroban");

function testVkHashMatchesSorobanSerialization() {
  const vk = {
    vk_alpha_1: ["1", "2", "1"],
    vk_beta_2: [["3", "4"], ["5", "6"], ["1", "0"]],
    vk_gamma_2: [["7", "8"], ["9", "10"], ["1", "0"]],
    vk_delta_2: [["11", "12"], ["13", "14"], ["1", "0"]],
    IC: [["15", "16", "1"], ["17", "18", "1"]],
  };
  const expectedBytes = Buffer.concat([
    Buffer.from(g1ToBytes(vk.vk_alpha_1)),
    Buffer.from(g2ToBytes(vk.vk_beta_2)),
    Buffer.from(g2ToBytes(vk.vk_gamma_2)),
    Buffer.from(g2ToBytes(vk.vk_delta_2)),
    ...vk.IC.map((point) => Buffer.from(g1ToBytes(point))),
  ]);
  const expectedHash = crypto.createHash("sha256").update(expectedBytes).digest("hex");
  assert.strictEqual(computeVkHash(vk), expectedHash);
}

async function testPinnedBeaconResolution() {
  const originalFetch = global.fetch;
  const pinnedHash = "ab".repeat(32);
  global.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ blocks: [{ main_chain: true, hash: pinnedHash }] }),
  });
  try {
    assert.strictEqual(await resolvePinnedBeaconHash(null, 800_000), pinnedHash);
    await assert.rejects(
      resolvePinnedBeaconHash("cd".repeat(32), 800_000),
      /does not match the configured pinned Bitcoin block hash/,
    );
    await assert.rejects(
      resolvePinnedBeaconHash(pinnedHash, null),
      /pinned Bitcoin beacon block height is required/,
    );
  } finally {
    global.fetch = originalFetch;
  }
}

async function runCeremonyTest() {
  console.log("=== Testing Ceremony Transcript Integrity Checks ===");
  testVkHashMatchesSorobanSerialization();
  console.log("✓ VK hash uses the on-chain Soroban byte serialization.");
  await testPinnedBeaconResolution();
  console.log("✓ Pinned beacon source and custom-hash rejection checks passed.");

  const testDir = path.join(__dirname, "test-transcript");
  if (fs.existsSync(testDir)) {
    fs.rmSync(testDir, { recursive: true, force: true });
  }
  fs.mkdirSync(testDir, { recursive: true });

  try {
    // Synthetic files exercise integrity checks only; they are not valid zkeys.
    const contributors = Array.from({ length: config.minContributors }, (_, index) => ({
      num: index + 1,
      name: `Fixture contributor ${index + 1}`,
      entropy: crypto.randomBytes(32).toString("hex"),
    }));

    const testVkHash = crypto.createHash("sha256").update("synthetic-vk").digest("hex");
    const state = {
      phase: "PHASE2",
      contributionCount: contributors.length,
      contributions: [],
      testVkHash,
      startTime: Date.now() - 3600000,
    };

    let prevContent = "initial_r1cs_phase1_seed";
    for (const c of contributors) {
      const dummyZkey = Buffer.from(
        `GROTH16_ZKEY_HEADER_CONTRIB_${c.num}_ENTROPY_${c.entropy}_PREV_${crypto.createHash("sha256").update(prevContent).digest("hex")}`
      );
      const filePath = path.join(testDir, `phase2_${c.num}.zkey`);
      fs.writeFileSync(filePath, dummyZkey);

      const fileHash = crypto.createHash("sha256").update(dummyZkey).digest("hex");
      state.contributions.push({
        num: c.num,
        contributor: { id: `id-${c.num}`, name: c.name },
        entropySource: "os_urandom",
        timestamp: Date.now(),
        fileHash,
      });
      prevContent = dummyZkey.toString();
    }

    // 2. Simulate Random Beacon
    const powersOfTau = Buffer.from("synthetic-ptau-integrity-fixture");
    fs.writeFileSync(path.join(testDir, "phase1_beacon.ptau"), powersOfTau);
    state.powersOfTauBeaconHash = crypto.createHash("sha256").update("ptau-beacon").digest("hex");
    state.zkeyBeaconHash = crypto.createHash("sha256").update("zkey-beacon").digest("hex");
    const beaconHash = hashPair(state.powersOfTauBeaconHash, state.zkeyBeaconHash);
    state.powersOfTauFinalHash = crypto.createHash("sha256").update(powersOfTau).digest("hex");
    const finalZkey = Buffer.from(`GROTH16_FINAL_ZKEY_BEACON_${beaconHash}_` + prevContent);
    fs.writeFileSync(path.join(testDir, "phase2_final.zkey"), finalZkey);
    state.phase = "COMPLETED";
    state.beaconHash = beaconHash;
    state.finalZkeyHash = crypto.createHash("sha256").update(finalZkey).digest("hex");

    fs.writeFileSync(path.join(testDir, "coordinator-state.json"), JSON.stringify(state, null, 2));

    // 3. Verify the honest 3-contributor ceremony transcript
    console.log(`Checking ${contributors.length}-entry integrity fixture...`);
    const honestResult = await verifyCeremony(testDir, {
      verifyCryptography: false,
      verifyBeaconSource: false,
    });
    assert.strictEqual(honestResult.verified, true);
    assert.strictEqual(honestResult.contributorCount, config.minContributors);
    assert.strictEqual(honestResult.vkHash, testVkHash);
    assert.strictEqual(honestResult.finalZkeyHash, state.finalZkeyHash);
    assert.strictEqual(honestResult.powersOfTauHash, state.powersOfTauFinalHash);
    assert(honestResult.transcriptHash.length === 64);
    console.log("✓ Transcript integrity fixture accepted.");

    // 4. Test Single-Party / Retained-Tau Malicious Attack:
    // Malicious attacker attempts to replace contribution #2 with their own single-laptop zkey
    console.log("\nTesting single-party retained-tau tampering detection...");
    const maliciousTestDir = path.join(__dirname, "malicious-transcript");
    if (fs.existsSync(maliciousTestDir)) {
      fs.rmSync(maliciousTestDir, { recursive: true, force: true });
    }
    fs.mkdirSync(maliciousTestDir, { recursive: true });

    // Copy honest files then tamper with #2
    for (let i = 1; i <= contributors.length; i++) {
      fs.copyFileSync(
        path.join(testDir, `phase2_${i}.zkey`),
        path.join(maliciousTestDir, `phase2_${i}.zkey`)
      );
    }
    fs.writeFileSync(
      path.join(maliciousTestDir, "phase2_2.zkey"),
      Buffer.from("MALICIOUS_RETAINED_TAU_FORGED_PARAMETERS")
    );
    fs.copyFileSync(
      path.join(testDir, "coordinator-state.json"),
      path.join(maliciousTestDir, "coordinator-state.json")
    );

    let caughtTamper = false;
    try {
      await verifyCeremony(maliciousTestDir, {
        verifyCryptography: false,
        verifyBeaconSource: false,
      });
    } catch (err) {
      caughtTamper = true;
      console.log(`✓ Retained-tau / tampered zkey correctly rejected: ${err.message}`);
    }
    assert.strictEqual(caughtTamper, true, "Tampered zkey should have been rejected!");

    // Clean up
    fs.rmSync(testDir, { recursive: true, force: true });
    fs.rmSync(maliciousTestDir, { recursive: true, force: true });

    console.log("\n==============================================");
    console.log("✓ CEREMONY TRANSCRIPT INTEGRITY TESTS PASSED");
    console.log("==============================================\n");
  } catch (err) {
    console.error("✗ MPC Ceremony test failed:", err);
    process.exit(1);
  }
}

if (require.main === module) {
  runCeremonyTest();
}

module.exports = { runCeremonyTest };
