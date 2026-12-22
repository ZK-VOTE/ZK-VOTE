/**
 * Canary-based redaction tests — ZV-083 / #1070
 *
 * Ported from src/__tests__/logger.redaction.test.ts (vitest) to the
 * backend's tsx --test runner so this suite runs as part of the normal
 * backend test command and is not silently skipped.
 *
 * These tests embed deliberately sensitive canary values and assert that none
 * of them survive in log output.  A canary escaping the redaction layer is a
 * test failure, not just a lint warning.
 *
 * Corpus covers:
 *   - Stellar public keys (G…)
 *   - Stellar secret keys (S…)
 *   - IPv4 addresses
 *   - 64-hex transaction hashes
 *   - IPFS CIDv0 hashes
 *   - ZK nullifiers (32-byte hex)
 *   - Proof bytes (hex-encoded proof component)
 *   - Wallet IDs (Stellar account format)
 *   - Memo / free-text containing embedded sensitive data
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import {
  redact,
  setRedactionPolicy,
  log,
  runWithContext,
  createLogger,
} from "../src/services/logger.js";

// ── Canary corpus ──────────────────────────────────────────────────────────────

const STELLAR_PUBKEY  = "GBSAICCZJ7MB5KMZWKQHQTBSQO3LSXKBVT5XFBEVG3ZQIY4MNLHWGQJ";
const STELLAR_SECRET  = "SCZANGBA7UQDC57IQJXLWLQOFK33LVNXOWJTSCH4BQKW2UFZMOXEULV3";
const REAL_IP         = "192.168.100.42";
const TX_HASH_64      = "a3f4e1d20b7c9f88654321fedcba987605e1234aabbccddeeff00112233445566";
const IPFS_CID_V0     = "QmYwAPJzv5CZsnAztsSugrfLKJjQZu2kZ8MCRGBgQdPZCo";
// Extended corpus (#1070)
const NULLIFIER_HEX   = "0x" + "deadbeef".repeat(8);       // 32-byte nullifier
const PROOF_BYTES_HEX = "0x" + "cafebabe".repeat(8);       // proof component bytes
const WALLET_ID       = "GCEZWKCA5VLDNRLN3RPRJMRZOX3Z6G5CHCGDYL76BVCWKK6GRQD6FAF7"; // wallet pubkey
const MEMO_WITH_PII   = `Payment to ${STELLAR_PUBKEY} from IP ${REAL_IP}`;

// ── Helpers ───────────────────────────────────────────────────────────────────

function captureOutput(fn: () => void): string {
  const lines: string[] = [];
  const origStdout = process.stdout.write.bind(process.stdout);
  const origStderr = process.stderr.write.bind(process.stderr);

  (process.stdout as any).write = (chunk: any) => { lines.push(String(chunk)); return true; };
  (process.stderr as any).write = (chunk: any) => { lines.push(String(chunk)); return true; };

  try {
    fn();
  } finally {
    (process.stdout as any).write = origStdout;
    (process.stderr as any).write = origStderr;
  }
  return lines.join("\n");
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("redact() — field-name rules", () => {
  before(() => setRedactionPolicy({}));
  after(() => setRedactionPolicy({}));

  it("replaces known sensitive field names with [REDACTED]", () => {
    const result = redact({
      password: "hunter2",
      secret: "my-secret",
      token: "eyJhbGc",
      privateKey: STELLAR_SECRET,
    });
    assert.equal(result.password, "[REDACTED]");
    assert.equal(result.secret, "[REDACTED]");
    assert.equal(result.token, "[REDACTED]");
    assert.equal(result.privateKey, "[REDACTED]");
  });

  it("masks Stellar public keys regardless of field name", () => {
    const result = redact({ senderAddress: STELLAR_PUBKEY });
    const json = JSON.stringify(result);
    assert(!json.includes(STELLAR_PUBKEY), "Full Stellar pubkey must not appear in output");
    assert.match(String(result.senderAddress), /GBSA…WGQJ/);
  });

  it("fully redacts Stellar secret keys even when field name is benign", () => {
    const result = redact({ memo: STELLAR_SECRET });
    assert(!JSON.stringify(result).includes(STELLAR_SECRET));
    assert.match(String(result.memo), /\[STELLAR_SECRET\]/);
  });

  it("hashes IP addresses — original IP never appears in output", () => {
    const result = redact({ sourceIp: REAL_IP, description: `request from ${REAL_IP}` });
    const json = JSON.stringify(result);
    assert(!json.includes(REAL_IP), "Raw IP must not appear in redacted output");
    assert.match(String(result.sourceIp), /\[IP:[0-9a-f]{8}\]/);
  });

  it("truncates 64-hex transaction hashes", () => {
    const result = redact({ txHash: TX_HASH_64 });
    assert(!JSON.stringify(result).includes(TX_HASH_64));
    assert.match(String(result.txHash), /\[TX:[0-9a-f]{8}…\]/);
  });

  it("truncates IPFS CIDs", () => {
    const result = redact({ cid: IPFS_CID_V0 });
    assert(!JSON.stringify(result).includes(IPFS_CID_V0));
    assert.match(String(result.cid), /\[IPFS:QmYwAPJz…\]/);
  });

  it("recursively redacts nested objects", () => {
    const result = redact({
      user: { ip: REAL_IP, wallet: STELLAR_PUBKEY, name: "alice" },
    });
    const json = JSON.stringify(result);
    assert(!json.includes(REAL_IP));
    assert(!json.includes(STELLAR_PUBKEY));
    assert(json.includes("alice"), "Non-sensitive value must survive");
  });

  it("redacts sensitive values inside arrays", () => {
    const result = redact({ addresses: [STELLAR_PUBKEY, "safe-value"] });
    const json = JSON.stringify(result);
    assert(!json.includes(STELLAR_PUBKEY));
    assert(json.includes("safe-value"));
  });

  it("truncates strings exceeding maxStringLength", () => {
    const long = "x".repeat(600);
    const result = redact({ data: long });
    assert((String(result.data)).length < 600);
    assert.match(String(result.data), /\[truncated\]/);
  });
});

describe("redact() — extended corpus (#1070)", () => {
  it("masks ZK nullifier bytes embedded in a field value", () => {
    // Nullifiers can appear as long hex strings; they match the TX_HASH_RE pattern.
    const result = redact({ nullifierHex: NULLIFIER_HEX });
    const json = JSON.stringify(result);
    // A 64-char hex run should be truncated by TX_HASH_RE or truncated by maxStringLength.
    // The raw full value must not appear verbatim.
    assert(
      !json.includes(NULLIFIER_HEX.slice(2)), // strip 0x prefix before checking
      "Full nullifier hex must not appear in output",
    );
  });

  it("masks proof bytes embedded in a field value", () => {
    const result = redact({ proofBytes: PROOF_BYTES_HEX });
    const json = JSON.stringify(result);
    assert(
      !json.includes(PROOF_BYTES_HEX.slice(2)),
      "Full proof bytes hex must not appear in output",
    );
  });

  it("masks wallet IDs (Stellar pubkey format) embedded in free text", () => {
    const result = redact({ walletId: WALLET_ID });
    const json = JSON.stringify(result);
    assert(!json.includes(WALLET_ID), "Full wallet ID must not appear in output");
  });

  it("masks PII embedded in memo / free-text strings", () => {
    const result = redact({ memo: MEMO_WITH_PII });
    const json = JSON.stringify(result);
    assert(!json.includes(STELLAR_PUBKEY), "Stellar pubkey in memo must be masked");
    assert(!json.includes(REAL_IP), "IP in memo must be masked");
  });
});

describe("production: pattern redaction always enforced", () => {
  const realNodeEnv = process.env.NODE_ENV;

  before(() => {
    process.env.NODE_ENV = "production";
    setRedactionPolicy({ detailedLevels: [] });
  });

  after(() => {
    process.env.NODE_ENV = realNodeEnv;
    setRedactionPolicy({});
  });

  it("masks Stellar addresses in production at debug level", () => {
    const result = redact({ addr: STELLAR_PUBKEY }, "debug");
    assert(!JSON.stringify(result).includes(STELLAR_PUBKEY));
  });

  it("masks IPs in production at debug level", () => {
    const result = redact({ ip: REAL_IP }, "debug");
    assert(!JSON.stringify(result).includes(REAL_IP));
  });

  it("masks tx hashes in production at debug level", () => {
    const result = redact({ hash: TX_HASH_64 }, "debug");
    assert(!JSON.stringify(result).includes(TX_HASH_64));
  });
});

describe("log() output", () => {
  it("emits JSON that contains no canary values", () => {
    const all = captureOutput(() => {
      log("info", "test_event", {
        ip: REAL_IP,
        address: STELLAR_PUBKEY,
        note: "normal text",
      });
    });
    assert(!all.includes(REAL_IP), "Raw IP must not appear in log output");
    assert(!all.includes(STELLAR_PUBKEY), "Full Stellar pubkey must not appear in log output");
    assert(all.includes("normal text"), "Non-sensitive value must survive");
    assert(all.includes("test_event"));
  });

  it("includes requestId from async context when present", () => {
    let parsed: any;
    const all = captureOutput(() => {
      runWithContext(
        { requestId: "req-abc123", method: "POST", path: "/vote" },
        () => log("info", "vote_submitted", {}),
      );
    });
    parsed = JSON.parse(all.trim().split("\n")[0]);
    assert.equal(parsed.requestId, "req-abc123");
    assert.equal(parsed.path, "/vote");
  });

  it("writes errors to stderr", () => {
    const lines: string[] = [];
    const orig = process.stderr.write.bind(process.stderr);
    (process.stderr as any).write = (chunk: any) => { lines.push(String(chunk)); return true; };
    log("error", "critical_failure", { code: 500 });
    (process.stderr as any).write = orig;
    assert(lines.length >= 1);
    assert.equal(JSON.parse(lines[0]).level, "error");
  });
});

describe("createLogger()", () => {
  it("prefixes every log entry with defaultMeta", () => {
    const all = captureOutput(() => {
      const logger = createLogger({ service: "relayer" });
      logger.info("started");
    });
    const parsed = JSON.parse(all.trim().split("\n")[0]);
    assert.equal(parsed.service, "relayer");
  });
});

describe("full canary corpus — no value survives to stdout", () => {
  it("full canary corpus never survives to stdout", () => {
    const all = captureOutput(() => {
      log("debug", "canary_test", {
        stellarPub: STELLAR_PUBKEY,
        stellarSec: STELLAR_SECRET,
        ip: REAL_IP,
        txHash: TX_HASH_64,
        ipfsCid: IPFS_CID_V0,
        nullifier: NULLIFIER_HEX,
        proofBytes: PROOF_BYTES_HEX,
        walletId: WALLET_ID,
        memoText: MEMO_WITH_PII,
        normal: "this should survive",
      });
    });
    const canaries = [STELLAR_PUBKEY, STELLAR_SECRET, REAL_IP, TX_HASH_64, IPFS_CID_V0];
    for (const canary of canaries) {
      assert(
        !all.includes(canary),
        `Canary "${canary.slice(0, 12)}…" escaped redaction`,
      );
    }
    // The raw 64-char hex bodies of nullifier and proof bytes must not appear verbatim.
    assert(!all.includes(NULLIFIER_HEX.slice(2)), "Full nullifier hex escaped");
    assert(!all.includes(PROOF_BYTES_HEX.slice(2)), "Full proof bytes hex escaped");
    assert(!all.includes(WALLET_ID), "Full wallet ID escaped");
    assert(all.includes("this should survive"), "Non-sensitive value was wrongly stripped");
  });
});
