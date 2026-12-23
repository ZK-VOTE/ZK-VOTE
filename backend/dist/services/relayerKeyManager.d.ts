/**
 * Relayer Key Manager & Hot Key Rotation Service
 *
 * Implements multiple relayer key management (primary + secondary/standby),
 * zero-downtime hot key rotation without server restart, automatic low-balance
 * failover, key generation & funding automation, and key health monitoring.
 *
 * Issue #177: Implement Relayer Key Rotation Without Service Interruption
 */
import * as StellarSdk from "@stellar/stellar-sdk";
import { SigningPolicy, type SignAuthorization } from "./relayer-signing-policy.js";
export type KeyRole = "primary" | "secondary" | "standby" | "deprecated";
export type KeyStatus = "active" | "standby" | "low_balance" | "exhausted" | "deprecated" | "draining" | "revoked" | "compromised";
export type SignerType = "local" | "aws_kms" | "gcp_kms" | "pkcs11" | "threshold" | "test";
export interface StellarSigner {
    getPublicKey(): string;
    signTransaction(tx: StellarSdk.Transaction): Promise<void> | void;
    signHash?(hash: Buffer): Promise<Buffer> | Buffer;
}
export type RelayerKeypair = StellarSdk.Keypair | {
    publicKey: () => string;
};
export declare class LocalKeypairSigner implements StellarSigner {
    private keypair;
    constructor(keypair: StellarSdk.Keypair);
    getPublicKey(): string;
    signTransaction(tx: StellarSdk.Transaction): void;
    signHash(hash: Buffer): Buffer;
}
export declare class MockTestSigner implements StellarSigner {
    private pubKey;
    constructor(pubKey: string);
    getPublicKey(): string;
    signTransaction(_tx: StellarSdk.Transaction): void;
    signHash(_hash: Buffer): Buffer;
}
export declare class KmsSigner implements StellarSigner {
    private publicKey;
    private keyId;
    private region;
    constructor(publicKey: string, keyId: string, region?: string);
    getPublicKey(): string;
    signTransaction(tx: StellarSdk.Transaction): Promise<void>;
    signHash(hash: Buffer): Promise<Buffer>;
}
export declare class HsmSigner implements StellarSigner {
    private publicKey;
    private slotId;
    constructor(publicKey: string, slotId?: number);
    getPublicKey(): string;
    signTransaction(tx: StellarSdk.Transaction): Promise<void>;
    signHash(hash: Buffer): Promise<Buffer>;
}
export interface RelayerManagedKey {
    id: string;
    publicKey: string;
    role: KeyRole;
    status: KeyStatus;
    signerType: SignerType;
    signer: StellarSigner;
    keypair?: RelayerKeypair;
    secretKey?: string;
    balanceXlm: number | null;
    lastBalanceCheckAt: string | null;
    txCount: number;
    createdAt: string;
    activatedAt: string | null;
    lastUsedAt: string | null;
    lastRotatedAt: string | null;
    /** End of this key's drain window (epoch ms) while status is "draining". */
    drainUntil?: number | null;
    revokedReason?: string | null;
    metadata?: Record<string, unknown>;
}
export interface RegisterKeyOptions {
    id?: string;
    secretKey?: string;
    publicKey?: string;
    signerType?: SignerType;
    /** Injected custody adapter; required for threshold-managed Stellar accounts. */
    signer?: StellarSigner;
    kmsKeyId?: string;
    kmsRegion?: string;
    role?: KeyRole;
    makeActive?: boolean;
    metadata?: Record<string, unknown>;
}
export interface RelayerKeySummary {
    id: string;
    publicKey: string;
    role: KeyRole;
    status: KeyStatus;
    signerType: SignerType;
    balanceXlm: number | null;
    lastBalanceCheckAt: string | null;
    txCount: number;
    createdAt: string;
    activatedAt: string | null;
    ageDays: number;
    lastUsedAt: string | null;
    lastRotatedAt: string | null;
    drainUntil: string | null;
    revokedReason: string | null;
}
/** A signature produced by a managed key that may not have landed yet. */
export interface OutstandingSignature {
    hash: string;
    publicKey: string;
    signedAt: number;
}
export interface RelayerKeyHealth {
    status: "healthy" | "degraded" | "critical";
    activeKey: RelayerKeySummary | null;
    secondaryKey: RelayerKeySummary | null;
    totalKeys: number;
    availableStandbyKeys: number;
    minBalanceThresholdXlm: number;
    autoRotateEnabled: boolean;
    keys: RelayerKeySummary[];
    alerts: string[];
}
/**
 * The account whose sequence number and authority a transaction uses: the
 * fee source for a fee bump, else the transaction source (muxed → base G...).
 */
export declare function transactionSourceAccount(tx: any): string | null;
export type RotationCallback = (newKey: RelayerManagedKey, oldKey: RelayerManagedKey | null, trigger: string) => Promise<void> | void;
export declare class RelayerKeyManager {
    private keys;
    private activeKeyId;
    private rotationListeners;
    private minBalanceThresholdXlm;
    private autoRotateEnabled;
    private initialized;
    private signingPolicy;
    private drainWindowMs;
    /** Public keys revoked in a previous process lifetime (persisted store). */
    private persistedRevocations;
    /** Recent signatures per key, so a compromise can report what it invalidates. */
    private outstanding;
    private static readonly MAX_OUTSTANDING;
    private static readonly OUTSTANDING_TTL_MS;
    constructor();
    /** Install the tier/halt policy every signature must pass (#746). */
    setSigningPolicy(policy: SigningPolicy | null): void;
    getSigningPolicy(): SigningPolicy | null;
    setDrainWindowMs(ms: number): void;
    /**
     * Initialize keys from environment configuration.
     */
    initialize(opts?: {
        secretKey?: string;
        secondarySecretKey?: string;
        publicKey?: string;
        secondaryPublicKey?: string;
        signerType?: SignerType;
        kmsKeyId?: string;
        kmsRegion?: string;
        thresholdSigner?: StellarSigner;
        testMode?: boolean;
    }): void;
    /**
     * Subscribe to key rotation events.
     */
    onRotate(callback: RotationCallback): () => void;
    /**
     * Get the active relayer managed key.
     */
    getActiveKey(): RelayerManagedKey | null;
    /**
     * Get the active StellarSigner instance.
     */
    getActiveSigner(): StellarSigner;
    /**
     * Get the active relayer keypair.
     */
    getActiveKeypair(): RelayerKeypair;
    /**
     * Get the active public key.
     */
    getPublicKey(): string;
    /**
     * Sign a transaction with the key that owns its source account (#746).
     *
     * A Stellar relayer key is an account with its own sequence chain, so a
     * transaction built against the old account must be signed by the old key
     * even if a rotation happened between build and sign. Signing it with the
     * newly active key (the previous behaviour) produced tx_bad_auth for every
     * in-flight item at cutover. Rules:
     *
     *  - source is the active key            → sign
     *  - source is a draining key            → sign until its drain window ends
     *  - source is revoked / compromised     → refuse (sweep purpose excepted)
     *  - source is an idle standby key       → refuse (it has no in-flight work)
     *  - source is not a managed key         → the relayer is a co-signer on
     *                                          someone else's tx: active key signs
     *
     * Every signature also passes the tier/halt policy when one is installed.
     */
    signTransaction(tx: StellarSdk.Transaction | StellarSdk.FeeBumpTransaction, auth?: SignAuthorization): Promise<void>;
    private refuse;
    private resolveSigningKey;
    private recordOutstanding;
    /** Recent signatures by `publicKey` that may still be in flight. */
    getOutstandingSignatures(publicKey: string): OutstandingSignature[];
    /** Close a key's drain window: it returns to idle standby. */
    finishDrain(keyId: string): void;
    /** Close every drain window whose deadline has passed. Returns closed ids. */
    expireDrains(now?: number): string[];
    /**
     * Revoke a key immediately. Signing for its account stops at once (sweep
     * excepted for "compromised"); it can never be made active again. Does not
     * choose a successor — the rotation orchestrator does that.
     */
    revokeKey(keyIdOrPublicKey: string, reason: string, status?: "revoked" | "compromised"): RelayerManagedKey;
    /**
     * Apply revocations persisted by a previous process. A compromised secret
     * that is still in RELAYER_SECRET_KEY must not come back as the active key
     * after a restart: it is revoked and the best standby takes over, or — with
     * no standby — nothing is active and signing fails closed.
     */
    applyPersistedRevocations(revoked: Map<string, string>): string[];
    isPubliclyRevoked(publicKey: string): boolean;
    findKey(keyIdOrPublicKey: string): RelayerManagedKey | undefined;
    /** Standby keys that could take over, best balance first. */
    standbyCandidates(): RelayerManagedKey[];
    private bestStandby;
    /**
     * Register a new secondary / standby relayer key.
     */
    registerKey(options: RegisterKeyOptions): RelayerManagedKey;
    /**
     * Generate a fresh Stellar keypair and register it as a secondary key.
     */
    generateKey(role?: KeyRole, makeActive?: boolean): RelayerManagedKey;
    /**
     * Rotate active key to a target key, or swap to the best available secondary key.
     * Zero downtime hot-swap without restarting the process.
     */
    rotateActiveKey(targetKeyIdOrPublicKey?: string, trigger?: "manual" | "low_balance" | "api" | "scheduled" | "planned" | "compromise" | "rollback", options?: {
        drainPrevious?: boolean;
    }): Promise<{
        success: boolean;
        activeKey: RelayerKeySummary;
        previousKey: RelayerKeySummary | null;
    }>;
    /**
     * Check balance for a specific key using Soroban/Stellar RPC.
     */
    checkBalance(keyIdOrPublicKey?: string, rpcServer?: StellarSdk.rpc.Server | {
        getAccount: (pk: string) => Promise<unknown>;
    }): Promise<number>;
    /**
     * Check balances for all managed keys and detect low balances.
     */
    checkAllBalances(rpcServer?: StellarSdk.rpc.Server | {
        getAccount: (pk: string) => Promise<unknown>;
    }): Promise<Record<string, number | null>>;
    /**
     * Low balance automated failover check.
     * If active primary key falls below threshold, automatically rotates to secondary.
     */
    checkAndHandleLowBalance(minBalanceXlm?: number, rpcServer?: StellarSdk.rpc.Server | {
        getAccount: (pk: string) => Promise<unknown>;
    }, rotate?: () => Promise<unknown>): Promise<{
        rotated: boolean;
        activePublicKey: string;
        balanceXlm: number | null;
    }>;
    /**
     * Automate funding for a relayer account.
     * In testnet/futurenet/local, uses Friendbot.
     */
    fundKey(publicKey: string, friendbotUrl?: string): Promise<{
        success: boolean;
        message: string;
    }>;
    /**
     * Get health status & summary of relayer keys for diagnostic / health endpoints.
     */
    getKeyHealth(): RelayerKeyHealth;
    /**
     * List all managed relayer keys.
     */
    getAllKeys(): RelayerKeySummary[];
    /**
     * Set balance threshold in XLM for alerts & failover.
     */
    setMinBalanceThreshold(thresholdXlm: number): void;
    /**
     * Enable or disable auto rotation on low balance.
     */
    setAutoRotateEnabled(enabled: boolean): void;
    /**
     * Helper to summarize key metadata without leaking secrets.
     */
    private summarizeKey;
    private notifyRotation;
    /**
     * Per-role aggregates instead of per-key series (#749): key ids grow with
     * every rotation. Several keys share a role, so a plain set() per key would
     * leave whichever key came last; report the lowest balance (the one that
     * matters for failover) and the oldest activation age.
     */
    private updateMetrics;
    /**
     * Reset manager state (for testing).
     */
    reset(): void;
}
export declare const relayerKeyManager: RelayerKeyManager;
//# sourceMappingURL=relayerKeyManager.d.ts.map