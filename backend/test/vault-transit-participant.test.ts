import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, chmod, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as StellarSdk from "@stellar/stellar-sdk";
import { VaultTransitParticipant } from "../src/services/vault-transit-participant.js";

test("Vault Transit participant signs a supplied hash and validates its response", async () => {
  const dir = await mkdtemp(join(tmpdir(), "zkvote-vault-"));
  const tokenFile = join(dir, "token");
  const keypair = StellarSdk.Keypair.random();
  const hash = Buffer.alloc(32, 0x42);
  const originalFetch = globalThis.fetch;
  await writeFile(tokenFile, "test-vault-token", { mode: 0o600 });
  try {
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://vault.example/v1/transit/sign/relayer-a");
      assert.equal(new Headers(init?.headers).get("x-vault-token"), "test-vault-token");
      assert.deepEqual(JSON.parse(String(init?.body)), { input: hash.toString("base64") });
      const signature = keypair.sign(hash).toString("base64");
      return new Response(JSON.stringify({ data: { signature: `vault:v1:${signature}` } }), { status: 200 });
    };
    const participant = new VaultTransitParticipant(
      "custodian-a",
      keypair.publicKey(),
      "https://vault.example",
      "relayer-a",
      tokenFile,
    );
    const signature = await participant.signHash(hash);
    assert.equal(keypair.verify(hash, signature), true);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(dir, { recursive: true, force: true });
  }
});

test("Vault Transit rejects unsafe token permissions and non-TLS remote URLs", async () => {
  const dir = await mkdtemp(join(tmpdir(), "zkvote-vault-"));
  const tokenFile = join(dir, "token");
  await writeFile(tokenFile, "token", { mode: 0o600 });
  try {
    const keypair = StellarSdk.Keypair.random();
    const participant = new VaultTransitParticipant(
      "custodian-a",
      keypair.publicKey(),
      "https://vault.example",
      "relayer-a",
      tokenFile,
    );
    await chmod(tokenFile, 0o644);
    await assert.rejects(participant.signHash(Buffer.alloc(32)), /must not be accessible/);
    assert.throws(
      () => new VaultTransitParticipant("custodian-a", keypair.publicKey(), "http://vault.example", "key", tokenFile),
      /must use HTTPS/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});