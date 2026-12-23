import * as StellarSdk from "@stellar/stellar-sdk";
import { relayerThresholdSigningTotal } from "./metrics.js";

/** An independently held Stellar signer. Implementations may be backed by Vault or an HSM. */
export interface ThresholdParticipant {
  readonly id: string;
  readonly backend: "vault" | "hsm" | "local";
  readonly publicKey: string;
  signHash(hash: Buffer): Promise<Buffer>;
}

/**
 * Stellar-native 2-of-3 signer coordinator.
 *
 * Each participant owns a distinct Ed25519 key. The account must be configured
 * on-ledger with those three signer keys, weight 1 each, master weight 0, and
 * low/medium/high thresholds of 2. A compromised participant therefore has
 * only one weight and cannot authorize a payment on its own.
 */
export class ThresholdRelayerSigner {
  readonly threshold = 2;

  constructor(
    private readonly accountPublicKey: string,
    private readonly participants: readonly ThresholdParticipant[],
    private readonly verifyAccountAuthorization?: () => Promise<boolean>,
  ) {
    StellarSdk.StrKey.decodeEd25519PublicKey(accountPublicKey);
    if (participants.length !== 3) {
      throw new Error("Threshold relayer requires exactly three participants");
    }
    const ids = new Set<string>();
    const keys = new Set<string>();
    for (const participant of participants) {
      if (!participant.id || ids.has(participant.id)) {
        throw new Error("Threshold participant IDs must be non-empty and unique");
      }
      StellarSdk.StrKey.decodeEd25519PublicKey(participant.publicKey);
      if (keys.has(participant.publicKey) || participant.publicKey === accountPublicKey) {
        throw new Error("Threshold participant public keys must be distinct from each other and the account key");
      }
      ids.add(participant.id);
      keys.add(participant.publicKey);
    }
  }

  getPublicKey(): string {
    return this.accountPublicKey;
  }

  async signTransaction(tx: StellarSdk.Transaction): Promise<void> {
    if (tx.source !== this.accountPublicKey) {
      throw new Error("Threshold signer refuses transactions not sourced by its configured account");
    }
    if (this.verifyAccountAuthorization) {
      let authorized = false;
      try {
        authorized = await this.verifyAccountAuthorization();
      } catch {
        relayerThresholdSigningTotal.inc({ outcome: "account_unverified" });
        throw new Error("Unable to verify on-chain relayer signer weights; refusing to sign");
      }
      if (!authorized) {
        relayerThresholdSigningTotal.inc({ outcome: "account_misconfigured" });
        throw new Error("On-chain relayer signer weights do not match the configured 2-of-3 participants");
      }
    }

    const hash = tx.hash();
    const results = await Promise.allSettled(
      this.participants.map(async (participant) => {
        const signature = await participant.signHash(hash);
        if (!Buffer.isBuffer(signature) || signature.length !== 64) {
          throw new Error("Participant returned a malformed Ed25519 signature");
        }
        const participantKey = StellarSdk.Keypair.fromPublicKey(participant.publicKey);
        if (!participantKey.verify(hash, signature)) {
          throw new Error("Participant returned an invalid Ed25519 signature");
        }
        return { participant, signature };
      }),
    );

    const valid = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value] : [],
    );
    if (valid.length < this.threshold) {
      relayerThresholdSigningTotal.inc({ outcome: "quorum_unavailable" });
      throw new Error(`Threshold signing requires 2 valid participants; received ${valid.length}`);
    }

    for (const { participant, signature } of valid.slice(0, this.threshold)) {
      const rawPublicKey = StellarSdk.StrKey.decodeEd25519PublicKey(participant.publicKey);
      tx.signatures.push(new StellarSdk.xdr.DecoratedSignature({
        hint: rawPublicKey.subarray(rawPublicKey.length - 4),
        signature,
      }));
    }
    relayerThresholdSigningTotal.inc({ outcome: "quorum_met" });
  }
}