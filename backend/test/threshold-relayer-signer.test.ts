import test from "node:test";
import assert from "node:assert/strict";
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  ThresholdRelayerSigner,
  type ThresholdParticipant,
} from "../src/services/threshold-relayer-signer.js";
import {
  LocalKeypairSigner,
  RelayerKeyManager,
} from "../src/services/relayerKeyManager.js";

const PASSPHRASE = StellarSdk.Networks.TESTNET;

function makeTx(source: string, sequence: number): StellarSdk.Transaction {
  const account = new StellarSdk.Account(source, String(sequence));
  return new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(StellarSdk.Operation.manageData({ name: "threshold-test", value: "ok" }))
    .setTimeout(30)
    .build();
}

function participants(): { signers: StellarSdk.Keypair[]; providers: ThresholdParticipant[] } {
  const signers = Array.from({ length: 3 }, () => StellarSdk.Keypair.random());
  const providers = signers.map((signer, index): ThresholdParticipant => ({
    id: `custodian-${index + 1}`,
    backend: "local",
    publicKey: signer.publicKey(),
    signHash: async (hash) => signer.sign(hash),
  }));
  return { signers, providers };
}

test("2-of-3 coordinator attaches two verifiable distinct Stellar signatures", async () => {
  const account = StellarSdk.Keypair.random();
  const { signers, providers } = participants();
  const tx = makeTx(account.publicKey(), 1);

  await new ThresholdRelayerSigner(account.publicKey(), providers).signTransaction(tx);

  assert.equal(tx.signatures.length, 2);
  assert.equal(
    signers.filter((signer) => tx.signatures.some((sig) => signer.verify(tx.hash(), sig.signature()))).length,
    2,
  );
});

test("legacy single-key mode can sign alone, documenting the pre-fix compromise case", () => {
  const legacyRelayer = StellarSdk.Keypair.random();
  const tx = makeTx(legacyRelayer.publicKey(), 1);

  new LocalKeypairSigner(legacyRelayer).signTransaction(tx);

  assert.equal(tx.signatures.length, 1);
  assert.equal(
    legacyRelayer.verify(tx.hash(), tx.signatures[0].signature()),
    true,
  );
});

test("one compromised participant cannot produce the required quorum", async () => {
  const account = StellarSdk.Keypair.random();
  const { providers } = participants();
  providers[1].signHash = async () => { throw new Error("custodian offline"); };
  providers[2].signHash = async () => { throw new Error("custodian offline"); };
  const tx = makeTx(account.publicKey(), 1);

  await assert.rejects(
    new ThresholdRelayerSigner(account.publicKey(), providers).signTransaction(tx),
    /requires 2 valid participants; received 1/,
  );
  assert.equal(tx.signatures.length, 0);
});

test("invalid signatures and wrong account sources fail closed", async () => {
  const account = StellarSdk.Keypair.random();
  const other = StellarSdk.Keypair.random();
  const { providers } = participants();
  providers[0].signHash = async () => Buffer.alloc(64, 7);
  providers[1].signHash = async () => Buffer.alloc(64, 9);
  providers[2].signHash = async () => Buffer.alloc(64, 11);
  const signer = new ThresholdRelayerSigner(account.publicKey(), providers);

  await assert.rejects(signer.signTransaction(makeTx(account.publicKey(), 1)), /requires 2 valid participants/);
  await assert.rejects(signer.signTransaction(makeTx(other.publicKey(), 1)), /not sourced by its configured account/);
});

test("on-chain authorization mismatch prevents all participant signing", async () => {
  const account = StellarSdk.Keypair.random();
  const { providers } = participants();
  let calls = 0;
  for (const provider of providers) {
    const original = provider.signHash;
    provider.signHash = async (hash) => {
      calls++;
      return original(hash);
    };
  }
  const signer = new ThresholdRelayerSigner(account.publicKey(), providers, async () => false);

  await assert.rejects(signer.signTransaction(makeTx(account.publicKey(), 1)), /signer weights/);
  assert.equal(calls, 0);
});

test("100 concurrent transactions retain only their own two signatures", async () => {
  const account = StellarSdk.Keypair.random();
  const { signers, providers } = participants();
  const signer = new ThresholdRelayerSigner(account.publicKey(), providers);
  const transactions = Array.from({ length: 100 }, (_, i) => makeTx(account.publicKey(), i + 1));

  await Promise.all(transactions.map((tx) => signer.signTransaction(tx)));

  for (const tx of transactions) {
    assert.equal(tx.signatures.length, 2);
    assert.equal(
      signers.filter((participant) => tx.signatures.some((sig) => participant.verify(tx.hash(), sig.signature()))).length,
      2,
    );
  }
});

test("RelayerKeyManager routes threshold accounts through quorum and refuses unconfigured threshold mode", async () => {
  const account = StellarSdk.Keypair.random();
  const { signers, providers } = participants();
  const thresholdSigner = new ThresholdRelayerSigner(account.publicKey(), providers);
  const manager = new RelayerKeyManager();
  manager.initialize({ testMode: true });
  manager.registerKey({
    id: "threshold-active",
    publicKey: account.publicKey(),
    signerType: "threshold",
    signer: thresholdSigner,
    makeActive: true,
  });
  const tx = makeTx(account.publicKey(), 1);
  await manager.signTransaction(tx);
  assert.equal(tx.signatures.length, 2);
  assert.equal(signers.filter((participant) => tx.signatures.some((sig) => participant.verify(tx.hash(), sig.signature()))).length, 2);

  const failClosed = new RelayerKeyManager();
  assert.throws(
    () => failClosed.initialize({ testMode: false, signerType: "threshold", publicKey: account.publicKey(), secretKey: StellarSdk.Keypair.random().secret() }),
    /refusing single-key fallback/,
  );
});