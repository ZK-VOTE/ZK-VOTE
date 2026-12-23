// @ts-nocheck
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
import crypto from "crypto";
import { config } from "../config.js";
import { createLogger } from "./logger.js";
import { relayerKeyBalance, relayerKeyRotationsTotal, relayerKeyAgeSeconds, relayerKeyTransactionsTotal, relayerSigningRefusedTotal, relayerSigningTierTotal, setActiveKeyAgeSource, relayerFundedStandbyKeys, relayerDrainingKeys, } from "./metrics.js";
import { SigningRefusedError, } from "./relayer-signing-policy.js";
import { ThresholdRelayerSigner } from "./threshold-relayer-signer.js";
import { VaultTransitParticipant } from "./vault-transit-participant.js";
const logger = createLogger("relayer-key-manager");
/** Statuses that may never become active or sign normal transactions. */
const REVOKED_STATUSES = new Set(["revoked", "compromised"]);
export class LocalKeypairSigner {
    keypair;
    constructor(keypair) {
        this.keypair = keypair;
    }
    getPublicKey() {
        return this.keypair.publicKey();
    }
    signTransaction(tx) {
        tx.sign(this.keypair);
    }
    signHash(hash) {
        return this.keypair.sign(hash);
    }
}
export class MockTestSigner {
    pubKey;
    constructor(pubKey) {
        this.pubKey = pubKey;
    }
    getPublicKey() {
        return this.pubKey;
    }
    signTransaction(_tx) { }
    signHash(_hash) {
        return Buffer.alloc(64);
    }
}
export class KmsSigner {
    publicKey;
    keyId;
    region;
    constructor(publicKey, keyId, region = "us-east-1") {
        this.publicKey = publicKey;
        this.keyId = keyId;
        this.region = region;
    }
    getPublicKey() {
        return this.publicKey;
    }
    async signTransaction(tx) {
        const txHash = tx.hash();
        const signature = await this.signHash(txHash);
        const rawPublicKey = StellarSdk.StrKey.decodeEd25519PublicKey(this.publicKey);
        const hint = rawPublicKey.subarray(rawPublicKey.length - 4);
        const decoratedSig = new StellarSdk.xdr.DecoratedSignature({
            hint,
            signature,
        });
        tx.signatures.push(decoratedSig);
    }
    async signHash(hash) {
        logger.error("kms_sign_not_implemented", {
            keyId: this.keyId,
            region: this.region,
            hashLength: hash.length,
        });
        throw new Error(`KMS signing not implemented: integrate with AWS KMS SDK for key ${this.keyId} in ${this.region}. ` +
            `Refusing to return dummy signature.`);
    }
}
export class HsmSigner {
    publicKey;
    slotId;
    constructor(publicKey, slotId = 0) {
        this.publicKey = publicKey;
        this.slotId = slotId;
    }
    getPublicKey() {
        return this.publicKey;
    }
    async signTransaction(tx) {
        const txHash = tx.hash();
        const signature = await this.signHash(txHash);
        const rawPublicKey = StellarSdk.StrKey.decodeEd25519PublicKey(this.publicKey);
        const hint = rawPublicKey.subarray(rawPublicKey.length - 4);
        const decoratedSig = new StellarSdk.xdr.DecoratedSignature({
            hint,
            signature,
        });
        tx.signatures.push(decoratedSig);
    }
    async signHash(hash) {
        logger.error("hsm_sign_not_implemented", {
            slotId: this.slotId,
            hashLength: hash.length,
        });
        throw new Error(`HSM PKCS#11 signing not implemented: integrate with PKCS#11 module for slot ${this.slotId}. ` +
            `Refusing to return dummy signature.`);
    }
}
function configuredThresholdSigner(accountPublicKey) {
    const raw = config.relayerThresholdParticipants;
    if (!raw)
        return undefined;
    let entries;
    try {
        entries = JSON.parse(raw);
    }
    catch {
        throw new Error("RELAYER_THRESHOLD_PARTICIPANTS must be a JSON array");
    }
    if (!Array.isArray(entries) || entries.length !== 3) {
        throw new Error("RELAYER_THRESHOLD_PARTICIPANTS must define exactly three custodians");
    }
    const participants = entries.map((entry) => {
        if (!entry || typeof entry !== "object") {
            throw new Error("Each threshold custodian must be an object");
        }
        return new VaultTransitParticipant(entry.id, entry.publicKey, entry.address, entry.keyName, entry.tokenFile);
    });
    const horizon = new StellarSdk.Horizon.Server(config.horizonUrl);
    let cachedAt = 0;
    let cachedResult = false;
    let pending = null;
    const verifyOnChain = async () => {
        if (Date.now() - cachedAt < 5_000)
            return cachedResult;
        if (pending)
            return pending;
        pending = (async () => {
            const account = await horizon.loadAccount(accountPublicKey);
            const thresholds = account.thresholds;
            const activeSigners = account.signers.filter((signer) => signer.weight > 0);
            const expectedKeys = new Set(participants.map((participant) => participant.publicKey));
            const matches = thresholds.low_threshold === 2 &&
                thresholds.med_threshold === 2 &&
                thresholds.high_threshold === 2 &&
                activeSigners.length === 3 &&
                activeSigners.every((signer) => signer.weight === 1 && expectedKeys.delete(signer.key)) &&
                expectedKeys.size === 0;
            cachedResult = matches;
            cachedAt = Date.now();
            return matches;
        })();
        try {
            return await pending;
        }
        finally {
            pending = null;
        }
    };
    return new ThresholdRelayerSigner(accountPublicKey, participants, verifyOnChain);
}
/**
 * The account whose sequence number and authority a transaction uses: the
 * fee source for a fee bump, else the transaction source (muxed → base G...).
 */
export function transactionSourceAccount(tx) {
    const raw = tx?.feeSource ?? tx?.source;
    if (!raw)
        return null;
    if (raw.startsWith("M")) {
        try {
            return StellarSdk.extractBaseAddress(raw);
        }
        catch {
            return raw;
        }
    }
    return raw;
}
// ============================================
// RELAYER KEY MANAGER CLASS
// ============================================
export class RelayerKeyManager {
    keys = new Map();
    activeKeyId = null;
    rotationListeners = new Set();
    minBalanceThresholdXlm = 5;
    autoRotateEnabled = true;
    initialized = false;
    signingPolicy = null;
    drainWindowMs;
    /** Public keys revoked in a previous process lifetime (persisted store). */
    persistedRevocations = new Map();
    /** Recent signatures per key, so a compromise can report what it invalidates. */
    outstanding = new Map();
    static MAX_OUTSTANDING = 5_000;
    static OUTSTANDING_TTL_MS = 10 * 60 * 1000;
    constructor() {
        this.minBalanceThresholdXlm = config.relayerMinBalanceXlm ?? 5;
        this.autoRotateEnabled = config.relayerAutoRotateLowBalance ?? true;
        this.drainWindowMs = config.relayerRotationDrainWindowMs ?? 5 * 60 * 1000;
    }
    /** Install the tier/halt policy every signature must pass (#746). */
    setSigningPolicy(policy) {
        this.signingPolicy = policy;
    }
    getSigningPolicy() {
        return this.signingPolicy;
    }
    setDrainWindowMs(ms) {
        this.drainWindowMs = ms;
    }
    /**
     * Initialize keys from environment configuration.
     */
    initialize(opts) {
        const isTestMode = opts?.testMode ?? config.testMode;
        const primarySecret = opts?.secretKey ?? config.relayerSecretKey;
        const secondarySecret = opts?.secondarySecretKey ?? config.relayerSecondarySecretKey;
        const signerType = opts?.signerType ?? config.relayerSignerType ?? "local";
        this.keys.clear();
        this.activeKeyId = null;
        if (isTestMode) {
            const testPubKey = opts?.publicKey ||
                (config.relayerPublicKey && config.relayerPublicKey.length > 0
                    ? config.relayerPublicKey
                    : undefined) ||
                "GTESTRELAYERADDRESS000000000000000000000000000000000000";
            const primaryKey = {
                id: "relayer-primary-test",
                publicKey: testPubKey,
                role: "primary",
                status: "active",
                signerType: "test",
                signer: new MockTestSigner(testPubKey),
                keypair: { publicKey: () => testPubKey },
                balanceXlm: 1000,
                lastBalanceCheckAt: new Date().toISOString(),
                txCount: 0,
                createdAt: new Date().toISOString(),
                activatedAt: new Date().toISOString(),
                lastUsedAt: null,
                lastRotatedAt: null,
            };
            this.keys.set(primaryKey.id, primaryKey);
            this.activeKeyId = primaryKey.id;
            // Optional secondary test key
            const secondaryPubKey = opts?.secondaryPublicKey ||
                (config.relayerSecondaryPublicKey &&
                    config.relayerSecondaryPublicKey.length > 0
                    ? config.relayerSecondaryPublicKey
                    : undefined) ||
                "GTESTRELAYERSECONDARY00000000000000000000000000000000000";
            const secondaryKey = {
                id: "relayer-secondary-test",
                publicKey: secondaryPubKey,
                role: "secondary",
                status: "standby",
                signerType: "test",
                signer: new MockTestSigner(secondaryPubKey),
                keypair: { publicKey: () => secondaryPubKey },
                balanceXlm: 1000,
                lastBalanceCheckAt: new Date().toISOString(),
                txCount: 0,
                createdAt: new Date().toISOString(),
                activatedAt: null,
                lastUsedAt: null,
                lastRotatedAt: null,
            };
            this.keys.set(secondaryKey.id, secondaryKey);
        }
        else if (signerType === "aws_kms" && (opts?.kmsKeyId || config.kmsKeyId)) {
            const pubKey = opts?.publicKey || config.relayerPublicKey;
            if (!pubKey) {
                throw new Error("RELAYER_PUBLIC_KEY is required for KMS signer");
            }
            const keyId = opts?.kmsKeyId || config.kmsKeyId;
            const region = opts?.kmsRegion || config.kmsRegion || "us-east-1";
            const signer = new KmsSigner(pubKey, keyId, region);
            const primaryKey = {
                id: `kms-${keyId.slice(-8)}`,
                publicKey: pubKey,
                role: "primary",
                status: "active",
                signerType: "aws_kms",
                signer,
                keypair: { publicKey: () => pubKey },
                balanceXlm: null,
                lastBalanceCheckAt: null,
                txCount: 0,
                createdAt: new Date().toISOString(),
                activatedAt: new Date().toISOString(),
                lastUsedAt: null,
                lastRotatedAt: null,
            };
            this.keys.set(primaryKey.id, primaryKey);
            this.activeKeyId = primaryKey.id;
        }
        else if (signerType === "threshold") {
            const pubKey = opts?.publicKey || config.relayerPublicKey;
            if (!pubKey) {
                throw new Error("Threshold signer mode requires RELAYER_PUBLIC_KEY");
            }
            const thresholdSigner = opts?.thresholdSigner ?? configuredThresholdSigner(pubKey);
            if (!thresholdSigner) {
                throw new Error("Threshold signer mode requires three configured custody participants; refusing single-key fallback");
            }
            if (thresholdSigner.getPublicKey() !== pubKey) {
                throw new Error("Threshold signer account does not match RELAYER_PUBLIC_KEY");
            }
            const primaryKey = {
                id: "relayer-threshold-primary",
                publicKey: pubKey,
                role: "primary",
                status: "active",
                signerType: "threshold",
                signer: thresholdSigner,
                keypair: { publicKey: () => pubKey },
                balanceXlm: null,
                lastBalanceCheckAt: null,
                txCount: 0,
                createdAt: new Date().toISOString(),
                activatedAt: new Date().toISOString(),
                lastUsedAt: null,
                lastRotatedAt: null,
            };
            this.keys.set(primaryKey.id, primaryKey);
            this.activeKeyId = primaryKey.id;
        }
        else {
            if (!primarySecret) {
                throw new Error("RELAYER_SECRET_KEY is not set");
            }
            const primaryKp = StellarSdk.Keypair.fromSecret(primarySecret);
            const primaryPubKey = primaryKp.publicKey();
            const primaryKey = {
                id: "relayer-primary",
                publicKey: primaryPubKey,
                role: "primary",
                status: "active",
                signerType: "local",
                signer: new LocalKeypairSigner(primaryKp),
                keypair: primaryKp,
                secretKey: primarySecret,
                balanceXlm: null,
                lastBalanceCheckAt: null,
                txCount: 0,
                createdAt: new Date().toISOString(),
                activatedAt: new Date().toISOString(),
                lastUsedAt: null,
                lastRotatedAt: null,
            };
            this.keys.set(primaryKey.id, primaryKey);
            this.activeKeyId = primaryKey.id;
            if (secondarySecret) {
                try {
                    const secKp = StellarSdk.Keypair.fromSecret(secondarySecret);
                    const secPubKey = secKp.publicKey();
                    const secondaryKey = {
                        id: "relayer-secondary",
                        publicKey: secPubKey,
                        role: "secondary",
                        status: "standby",
                        signerType: "local",
                        signer: new LocalKeypairSigner(secKp),
                        keypair: secKp,
                        secretKey: secondarySecret,
                        balanceXlm: null,
                        lastBalanceCheckAt: null,
                        txCount: 0,
                        createdAt: new Date().toISOString(),
                        activatedAt: null,
                        lastUsedAt: null,
                        lastRotatedAt: null,
                    };
                    this.keys.set(secondaryKey.id, secondaryKey);
                }
                catch (err) {
                    logger.warn("invalid_secondary_relayer_key", {
                        error: err.message,
                    });
                }
            }
        }
        this.updateMetrics();
        this.initialized = true;
        logger.info("relayer_key_manager_initialized", {
            activeKey: this.getActiveKey()?.publicKey,
            totalKeys: this.keys.size,
        });
    }
    /**
     * Subscribe to key rotation events.
     */
    onRotate(callback) {
        this.rotationListeners.add(callback);
        return () => this.rotationListeners.delete(callback);
    }
    /**
     * Get the active relayer managed key.
     */
    getActiveKey() {
        if (!this.activeKeyId)
            return null;
        return this.keys.get(this.activeKeyId) || null;
    }
    /**
     * Get the active StellarSigner instance.
     */
    getActiveSigner() {
        const active = this.getActiveKey();
        if (!active) {
            throw new Error("No active relayer key configured");
        }
        return active.signer;
    }
    /**
     * Get the active relayer keypair.
     */
    getActiveKeypair() {
        const active = this.getActiveKey();
        if (!active) {
            throw new Error("No active relayer key configured");
        }
        return active.keypair || { publicKey: () => active.publicKey };
    }
    /**
     * Get the active public key.
     */
    getPublicKey() {
        const active = this.getActiveKey();
        return active ? active.publicKey : "";
    }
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
    async signTransaction(tx, auth = {}) {
        const key = this.resolveSigningKey(tx, auth);
        if (auth.purpose === "sweep" && !this.signingPolicy) {
            // The policy is what pins a sweep to the safe account; without it a
            // sweep purpose would be an unchecked way to sign with a revoked key.
            this.refuse("sweep_unauthorized", "Sweep signing requires an installed signing policy");
        }
        try {
            const classification = this.signingPolicy?.authorize(tx, auth);
            if (classification) {
                relayerSigningTierTotal.inc({ tier: classification.tier });
            }
        }
        catch (err) {
            if (err instanceof SigningRefusedError) {
                relayerSigningRefusedTotal.inc({ reason: err.reason });
            }
            throw err;
        }
        await key.signer.signTransaction(tx);
        key.txCount++;
        key.lastUsedAt = new Date().toISOString();
        this.recordOutstanding(tx, key.publicKey);
        // By role, not key id: ids grow with every rotation (#749).
        relayerKeyTransactionsTotal.inc({ role: key.role });
    }
    refuse(reason, message) {
        relayerSigningRefusedTotal.inc({ reason });
        throw new SigningRefusedError(reason, message);
    }
    resolveSigningKey(tx, auth) {
        const source = transactionSourceAccount(tx);
        const owner = source
            ? Array.from(this.keys.values()).find((k) => k.publicKey === source)
            : undefined;
        // A sweep exists only to empty a compromised account; on any other
        // identity the purpose would be a way around the tier gate.
        if (auth.purpose === "sweep" && owner?.status !== "compromised") {
            this.refuse("sweep_unauthorized", "Sweep signing is only allowed for a compromised relayer account");
        }
        if (!owner) {
            const active = this.getActiveKey();
            if (!active) {
                this.refuse("no_active_key", "No active relayer signer available");
            }
            return active;
        }
        if (REVOKED_STATUSES.has(owner.status)) {
            if (auth.purpose === "sweep" && owner.status === "compromised")
                return owner;
            this.refuse("identity_revoked", `Relayer key ${owner.id} is ${owner.status}; refusing to sign for ${owner.publicKey}`);
        }
        if (owner.id === this.activeKeyId)
            return owner;
        if (owner.status === "draining") {
            if ((owner.drainUntil ?? 0) > Date.now())
                return owner;
            this.finishDrain(owner.id);
            this.refuse("drain_window_closed", `Drain window for relayer key ${owner.id} has closed; rebuild the transaction under the active identity`);
        }
        this.refuse("identity_inactive", `Relayer key ${owner.id} is ${owner.status}, not active; rebuild under the active identity`);
    }
    recordOutstanding(tx, publicKey) {
        const now = Date.now();
        const hash = tx.hash().toString("hex");
        this.outstanding.set(hash, { hash, publicKey, signedAt: now });
        // Insertion order is age order: drop expired or excess entries from the front.
        for (const [h, sig] of this.outstanding) {
            const expired = now - sig.signedAt >= RelayerKeyManager.OUTSTANDING_TTL_MS;
            if (!expired && this.outstanding.size <= RelayerKeyManager.MAX_OUTSTANDING)
                break;
            this.outstanding.delete(h);
        }
    }
    /** Recent signatures by `publicKey` that may still be in flight. */
    getOutstandingSignatures(publicKey) {
        const cutoff = Date.now() - RelayerKeyManager.OUTSTANDING_TTL_MS;
        return Array.from(this.outstanding.values()).filter((s) => s.publicKey === publicKey && s.signedAt >= cutoff);
    }
    /** Close a key's drain window: it returns to idle standby. */
    finishDrain(keyId) {
        const key = this.keys.get(keyId);
        if (!key || key.status !== "draining")
            return;
        key.status = "standby";
        key.drainUntil = null;
        logger.info("relayer_key_drain_finished", { keyId, publicKey: key.publicKey });
        this.updateMetrics();
    }
    /** Close every drain window whose deadline has passed. Returns closed ids. */
    expireDrains(now = Date.now()) {
        const closed = [];
        for (const key of this.keys.values()) {
            if (key.status === "draining" && (key.drainUntil ?? 0) <= now) {
                this.finishDrain(key.id);
                closed.push(key.id);
            }
        }
        return closed;
    }
    /**
     * Revoke a key immediately. Signing for its account stops at once (sweep
     * excepted for "compromised"); it can never be made active again. Does not
     * choose a successor — the rotation orchestrator does that.
     */
    revokeKey(keyIdOrPublicKey, reason, status = "compromised") {
        const key = this.findKey(keyIdOrPublicKey);
        if (!key)
            throw new Error(`Relayer key ${keyIdOrPublicKey} not found`);
        key.status = status;
        key.role = "deprecated";
        key.drainUntil = null;
        key.revokedReason = reason;
        if (this.activeKeyId === key.id)
            this.activeKeyId = null;
        logger.warn("relayer_key_revoked", { keyId: key.id, publicKey: key.publicKey, status, reason });
        this.updateMetrics();
        return key;
    }
    /**
     * Apply revocations persisted by a previous process. A compromised secret
     * that is still in RELAYER_SECRET_KEY must not come back as the active key
     * after a restart: it is revoked and the best standby takes over, or — with
     * no standby — nothing is active and signing fails closed.
     */
    applyPersistedRevocations(revoked) {
        this.persistedRevocations = new Map(revoked);
        const applied = [];
        for (const key of this.keys.values()) {
            const reason = revoked.get(key.publicKey);
            if (reason !== undefined && !REVOKED_STATUSES.has(key.status)) {
                this.revokeKey(key.id, reason, "compromised");
                applied.push(key.id);
            }
        }
        if (applied.length > 0 && !this.activeKeyId) {
            const successor = this.bestStandby();
            if (successor) {
                successor.role = "primary";
                successor.status = "active";
                successor.activatedAt = new Date().toISOString();
                this.activeKeyId = successor.id;
                logger.warn("relayer_revoked_key_replaced_on_boot", { activeKeyId: successor.id });
            }
            else {
                logger.error("relayer_no_unrevoked_key_on_boot", { revoked: applied });
            }
        }
        this.updateMetrics();
        return applied;
    }
    isPubliclyRevoked(publicKey) {
        return this.persistedRevocations.has(publicKey);
    }
    findKey(keyIdOrPublicKey) {
        return (this.keys.get(keyIdOrPublicKey) ||
            Array.from(this.keys.values()).find((k) => k.publicKey === keyIdOrPublicKey));
    }
    /** Standby keys that could take over, best balance first. */
    standbyCandidates() {
        return Array.from(this.keys.values())
            .filter((k) => k.id !== this.activeKeyId &&
            !REVOKED_STATUSES.has(k.status) &&
            k.status !== "deprecated" &&
            k.status !== "exhausted" &&
            k.status !== "draining" &&
            !this.persistedRevocations.has(k.publicKey))
            .sort((a, b) => (b.balanceXlm ?? 0) - (a.balanceXlm ?? 0));
    }
    bestStandby() {
        return this.standbyCandidates()[0];
    }
    /**
     * Register a new secondary / standby relayer key.
     */
    registerKey(options) {
        const id = options.id || `key-${crypto.randomBytes(4).toString("hex")}`;
        if (this.keys.has(id)) {
            throw new Error(`Relayer key with ID ${id} already exists`);
        }
        let signer;
        let keypair;
        let publicKey = options.publicKey || "";
        const signerType = options.signerType || "local";
        if (options.secretKey) {
            const kp = StellarSdk.Keypair.fromSecret(options.secretKey);
            publicKey = kp.publicKey();
            signer = new LocalKeypairSigner(kp);
            keypair = kp;
        }
        else if (signerType === "threshold") {
            if (!options.signer || !options.publicKey) {
                throw new Error("A threshold signer and its Stellar account publicKey are required");
            }
            if (options.signer.getPublicKey() !== options.publicKey) {
                throw new Error("Threshold signer account does not match the configured publicKey");
            }
            publicKey = options.publicKey;
            signer = options.signer;
            keypair = { publicKey: () => publicKey };
        }
        else if (signerType === "aws_kms") {
            if (!options.kmsKeyId || !options.publicKey) {
                throw new Error("kmsKeyId and publicKey are required for aws_kms");
            }
            publicKey = options.publicKey;
            signer = new KmsSigner(publicKey, options.kmsKeyId, options.kmsRegion || "us-east-1");
            keypair = { publicKey: () => publicKey };
        }
        else if (signerType === "test" || config.testMode) {
            publicKey =
                options.publicKey ||
                    `GTEST${crypto.randomBytes(24).toString("hex").toUpperCase()}`;
            signer = new MockTestSigner(publicKey);
            keypair = { publicKey: () => publicKey };
        }
        else {
            throw new Error("secretKey is required for local signer");
        }
        // Re-registering a revoked identity (e.g. the compromised secret pasted
        // back in) must not resurrect it.
        if (this.persistedRevocations.has(publicKey) ||
            Array.from(this.keys.values()).some((k) => k.publicKey === publicKey && REVOKED_STATUSES.has(k.status))) {
            throw new Error(`Relayer key ${publicKey} is revoked and cannot be registered`);
        }
        const role = options.role || "secondary";
        const status = options.makeActive ? "active" : "standby";
        const newKey = {
            id,
            publicKey,
            role,
            status,
            signerType,
            signer,
            keypair,
            secretKey: options.secretKey,
            balanceXlm: null,
            lastBalanceCheckAt: null,
            txCount: 0,
            createdAt: new Date().toISOString(),
            activatedAt: options.makeActive ? new Date().toISOString() : null,
            lastUsedAt: null,
            lastRotatedAt: null,
            metadata: options.metadata,
        };
        this.keys.set(id, newKey);
        if (options.makeActive) {
            const oldActive = this.getActiveKey();
            if (oldActive && oldActive.id !== id) {
                oldActive.role = "secondary";
                if (this.drainWindowMs > 0) {
                    oldActive.status = "draining";
                    oldActive.drainUntil = Date.now() + this.drainWindowMs;
                }
                else {
                    oldActive.status = "standby";
                }
            }
            this.activeKeyId = id;
            this.notifyRotation(newKey, oldActive, "register_active");
        }
        this.updateMetrics();
        logger.info("relayer_key_registered", {
            keyId: id,
            publicKey,
            role,
            status,
            makeActive: options.makeActive,
        });
        return newKey;
    }
    /**
     * Generate a fresh Stellar keypair and register it as a secondary key.
     */
    generateKey(role = "secondary", makeActive = false) {
        if (config.testMode) {
            const id = `test-gen-${crypto.randomBytes(4).toString("hex")}`;
            const pub = `GTEST${crypto.randomBytes(24).toString("hex").toUpperCase()}`;
            return this.registerKey({
                id,
                publicKey: pub,
                signerType: "test",
                role,
                makeActive,
            });
        }
        const kp = StellarSdk.Keypair.random();
        const id = `gen-${kp.publicKey().slice(0, 8)}`;
        return this.registerKey({
            id,
            secretKey: kp.secret(),
            publicKey: kp.publicKey(),
            signerType: "local",
            role,
            makeActive,
        });
    }
    /**
     * Rotate active key to a target key, or swap to the best available secondary key.
     * Zero downtime hot-swap without restarting the process.
     */
    async rotateActiveKey(targetKeyIdOrPublicKey, trigger = "manual", options = {}) {
        const previousActive = this.getActiveKey();
        let targetKey;
        if (targetKeyIdOrPublicKey) {
            targetKey = this.findKey(targetKeyIdOrPublicKey);
            if (!targetKey) {
                relayerKeyRotationsTotal.inc({ trigger, status: "failure" });
                throw new Error(`Target relayer key ${targetKeyIdOrPublicKey} not found`);
            }
            // A revoked identity must never be reactivated, explicitly or not.
            if (REVOKED_STATUSES.has(targetKey.status) ||
                this.persistedRevocations.has(targetKey.publicKey)) {
                relayerKeyRotationsTotal.inc({ trigger, status: "failure" });
                throw new Error(`Target relayer key ${targetKey.id} is revoked and cannot be activated`);
            }
        }
        else {
            targetKey = this.bestStandby();
            if (!targetKey) {
                relayerKeyRotationsTotal.inc({ trigger, status: "failure" });
                throw new Error("No available secondary/standby relayer keys to rotate to");
            }
        }
        if (previousActive && previousActive.id === targetKey.id) {
            return {
                success: true,
                activeKey: this.summarizeKey(targetKey),
                previousKey: this.summarizeKey(previousActive),
            };
        }
        const now = new Date().toISOString();
        // Demote current active key. By default it enters a bounded drain window
        // (dual-identity window) so transactions already built against its
        // account can still be signed; new work goes to the new identity.
        if (previousActive) {
            const drain = options.drainPrevious ?? true;
            previousActive.role = "secondary";
            previousActive.lastRotatedAt = now;
            if (drain && this.drainWindowMs > 0) {
                previousActive.status = "draining";
                previousActive.drainUntil = Date.now() + this.drainWindowMs;
            }
            else {
                previousActive.status =
                    previousActive.status === "low_balance" ? "low_balance" : "standby";
                previousActive.drainUntil = null;
            }
        }
        // Promote new active key (a draining key coming back ends its drain)
        targetKey.role = "primary";
        targetKey.status = "active";
        targetKey.drainUntil = null;
        targetKey.activatedAt = now;
        targetKey.lastRotatedAt = now;
        this.activeKeyId = targetKey.id;
        relayerKeyRotationsTotal.inc({ trigger, status: "success" });
        logger.info("relayer_key_rotated", {
            trigger,
            newActiveKeyId: targetKey.id,
            newActivePublicKey: targetKey.publicKey,
            previousKeyId: previousActive?.id,
            previousPublicKey: previousActive?.publicKey,
        });
        await this.notifyRotation(targetKey, previousActive, trigger);
        this.updateMetrics();
        return {
            success: true,
            activeKey: this.summarizeKey(targetKey),
            previousKey: previousActive ? this.summarizeKey(previousActive) : null,
        };
    }
    /**
     * Check balance for a specific key using Soroban/Stellar RPC.
     */
    async checkBalance(keyIdOrPublicKey, rpcServer) {
        const key = keyIdOrPublicKey
            ? this.keys.get(keyIdOrPublicKey) ||
                Array.from(this.keys.values()).find((k) => k.publicKey === keyIdOrPublicKey)
            : this.getActiveKey();
        if (!key) {
            throw new Error(`Key ${keyIdOrPublicKey || "active"} not found`);
        }
        if (config.testMode || key.signerType === "test") {
            const bal = key.balanceXlm ?? 1000;
            key.balanceXlm = bal;
            key.lastBalanceCheckAt = new Date().toISOString();
            this.updateMetrics();
            return bal;
        }
        if (!rpcServer) {
            return key.balanceXlm ?? 0;
        }
        try {
            const account = (await rpcServer.getAccount(key.publicKey));
            // Extract native XLM balance from account object
            let xlmBalance = 0;
            if (account?.balances && Array.isArray(account.balances)) {
                const native = account.balances.find((b) => b.asset_type === "native");
                if (native?.balance) {
                    xlmBalance = parseFloat(native.balance);
                }
            }
            else if (typeof account?.sequenceNumber === "function") {
                // Mocked or minimal account response, assume nominal balance if accessible
                xlmBalance = key.balanceXlm ?? 100;
            }
            key.balanceXlm = xlmBalance;
            key.lastBalanceCheckAt = new Date().toISOString();
            if (xlmBalance < this.minBalanceThresholdXlm) {
                if (key.status === "active") {
                    key.status = "low_balance";
                }
            }
            else if (key.status === "low_balance") {
                key.status = key.role === "primary" ? "active" : "standby";
            }
            this.updateMetrics();
            return xlmBalance;
        }
        catch (err) {
            logger.warn("relayer_balance_check_failed", {
                publicKey: key.publicKey,
                error: err.message,
            });
            // A missing account is a definite zero, not "unknown": a null balance
            // ranks as a viable standby and could be failed over to unfunded.
            if (/not found/i.test(err.message)) {
                key.balanceXlm = 0;
                key.lastBalanceCheckAt = new Date().toISOString();
                this.updateMetrics();
                return 0;
            }
            return key.balanceXlm ?? 0;
        }
    }
    /**
     * Check balances for all managed keys and detect low balances.
     */
    async checkAllBalances(rpcServer) {
        const balances = {};
        for (const key of this.keys.values()) {
            try {
                const bal = await this.checkBalance(key.id, rpcServer);
                balances[key.publicKey] = bal;
            }
            catch {
                balances[key.publicKey] = key.balanceXlm;
            }
        }
        return balances;
    }
    /**
     * Low balance automated failover check.
     * If active primary key falls below threshold, automatically rotates to secondary.
     */
    async checkAndHandleLowBalance(minBalanceXlm = this.minBalanceThresholdXlm, rpcServer, 
    // Pass the orchestrator's planned rotation so failover gets the fence,
    // funding preflight, drain and rollback. Without it the pointer swaps
    // directly (kept for callers that have no orchestrator, e.g. unit tests).
    rotate) {
        const active = this.getActiveKey();
        if (!active) {
            return { rotated: false, activePublicKey: "", balanceXlm: null };
        }
        if (rpcServer) {
            await this.checkBalance(active.id, rpcServer);
        }
        const currentBalance = active.balanceXlm;
        if (currentBalance !== null &&
            currentBalance < minBalanceXlm &&
            this.autoRotateEnabled) {
            logger.warn("relayer_low_balance_detected", {
                publicKey: active.publicKey,
                balanceXlm: currentBalance,
                thresholdXlm: minBalanceXlm,
                autoRotate: true,
            });
            try {
                if (rotate) {
                    await rotate();
                    const now = this.getActiveKey();
                    return {
                        rotated: now?.id !== active.id,
                        activePublicKey: now?.publicKey ?? "",
                        balanceXlm: now?.balanceXlm ?? null,
                    };
                }
                const rotationResult = await this.rotateActiveKey(undefined, "low_balance");
                return {
                    rotated: true,
                    activePublicKey: rotationResult.activeKey.publicKey,
                    balanceXlm: rotationResult.activeKey.balanceXlm,
                };
            }
            catch (err) {
                logger.error("relayer_low_balance_auto_rotation_failed", {
                    error: err.message,
                });
            }
        }
        return {
            rotated: false,
            activePublicKey: active.publicKey,
            balanceXlm: active.balanceXlm,
        };
    }
    /**
     * Automate funding for a relayer account.
     * In testnet/futurenet/local, uses Friendbot.
     */
    async fundKey(publicKey, friendbotUrl) {
        // SECURITY: Ignore user-supplied friendbotUrl to prevent SSRF.
        // An attacker could pass http://169.254.169.254/... to exfiltrate
        // cloud metadata via the error response. Only use server-configured URLs.
        const url = config.friendbotUrl ||
            "https://friendbot-futurenet.stellar.org";
        if (config.testMode) {
            const key = Array.from(this.keys.values()).find((k) => k.publicKey === publicKey);
            if (key) {
                key.balanceXlm = (key.balanceXlm || 0) + 10000;
                key.lastBalanceCheckAt = new Date().toISOString();
                if (key.status === "low_balance") {
                    key.status = key.role === "primary" ? "active" : "standby";
                }
            }
            return {
                success: true,
                message: `Funded ${publicKey} with 10,000 test XLM`,
            };
        }
        try {
            const response = await fetch(`${url}?addr=${encodeURIComponent(publicKey)}`);
            if (response.ok) {
                logger.info("friendbot_funding_success", { publicKey });
                return { success: true, message: `Successfully funded ${publicKey}` };
            }
            else {
                // Do not echo the response body — it may contain sensitive
                // information if the URL was misconfigured or pointed at an
                // internal service.
                logger.warn("friendbot_funding_failed", {
                    publicKey,
                    status: response.status,
                });
                return {
                    success: false,
                    message: `Friendbot returned status ${response.status}`,
                };
            }
        }
        catch (err) {
            return {
                success: false,
                message: `Funding failed: ${err.message}`,
            };
        }
    }
    /**
     * Get health status & summary of relayer keys for diagnostic / health endpoints.
     */
    getKeyHealth() {
        this.expireDrains();
        const active = this.getActiveKey();
        const secondary = Array.from(this.keys.values()).find((k) => k.id !== this.activeKeyId && k.role === "secondary") || null;
        const allSummaries = Array.from(this.keys.values()).map((k) => this.summarizeKey(k));
        const availableStandby = allSummaries.filter((k) => (k.status === "standby" || k.status === "active") &&
            !this.persistedRevocations.has(k.publicKey)).length;
        const alerts = [];
        if (!active) {
            alerts.push("No active relayer key configured");
        }
        else if (active.balanceXlm !== null &&
            active.balanceXlm < this.minBalanceThresholdXlm) {
            alerts.push(`Active key balance (${active.balanceXlm} XLM) is below threshold (${this.minBalanceThresholdXlm} XLM)`);
        }
        if (!secondary) {
            alerts.push("No secondary/standby relayer key configured for failover");
        }
        const isHealthy = alerts.length === 0;
        const isDegraded = alerts.length > 0 && active !== null;
        return {
            status: isHealthy ? "healthy" : isDegraded ? "degraded" : "critical",
            activeKey: active ? this.summarizeKey(active) : null,
            secondaryKey: secondary ? this.summarizeKey(secondary) : null,
            totalKeys: this.keys.size,
            availableStandbyKeys: availableStandby,
            minBalanceThresholdXlm: this.minBalanceThresholdXlm,
            autoRotateEnabled: this.autoRotateEnabled,
            keys: allSummaries,
            alerts,
        };
    }
    /**
     * List all managed relayer keys.
     */
    getAllKeys() {
        return Array.from(this.keys.values()).map((k) => this.summarizeKey(k));
    }
    /**
     * Set balance threshold in XLM for alerts & failover.
     */
    setMinBalanceThreshold(thresholdXlm) {
        this.minBalanceThresholdXlm = thresholdXlm;
    }
    /**
     * Enable or disable auto rotation on low balance.
     */
    setAutoRotateEnabled(enabled) {
        this.autoRotateEnabled = enabled;
    }
    /**
     * Helper to summarize key metadata without leaking secrets.
     */
    summarizeKey(key) {
        const now = Date.now();
        const created = new Date(key.createdAt).getTime();
        const ageDays = Math.max(0, Math.round((now - created) / (1000 * 86400)));
        return {
            id: key.id,
            publicKey: key.publicKey,
            role: key.role,
            status: key.status,
            signerType: key.signerType,
            balanceXlm: key.balanceXlm,
            lastBalanceCheckAt: key.lastBalanceCheckAt,
            txCount: key.txCount,
            createdAt: key.createdAt,
            activatedAt: key.activatedAt,
            ageDays,
            lastUsedAt: key.lastUsedAt,
            lastRotatedAt: key.lastRotatedAt,
            drainUntil: key.drainUntil ? new Date(key.drainUntil).toISOString() : null,
            revokedReason: key.revokedReason ?? null,
        };
    }
    async notifyRotation(newKey, oldKey, trigger) {
        for (const listener of this.rotationListeners) {
            try {
                await listener(newKey, oldKey, trigger);
            }
            catch (err) {
                logger.error("rotation_listener_error", {
                    error: err.message,
                });
            }
        }
    }
    /**
     * Per-role aggregates instead of per-key series (#749): key ids grow with
     * every rotation. Several keys share a role, so a plain set() per key would
     * leave whichever key came last; report the lowest balance (the one that
     * matters for failover) and the oldest activation age.
     */
    updateMetrics() {
        const minBalance = new Map();
        const maxAge = new Map();
        for (const key of this.keys.values()) {
            if (key.balanceXlm !== null) {
                const prev = minBalance.get(key.role);
                minBalance.set(key.role, prev === undefined ? key.balanceXlm : Math.min(prev, key.balanceXlm));
            }
            if (key.activatedAt) {
                const ageSec = Math.max(0, Math.floor((Date.now() - new Date(key.activatedAt).getTime()) / 1000));
                maxAge.set(key.role, Math.max(maxAge.get(key.role) ?? 0, ageSec));
            }
        }
        for (const [role, balance] of minBalance)
            relayerKeyBalance.set({ role }, balance);
        for (const [role, age] of maxAge)
            relayerKeyAgeSeconds.set({ role }, age);
        // Standbys known to hold enough XLM to take over immediately.
        relayerFundedStandbyKeys.set(this.standbyCandidates().filter((k) => k.balanceXlm !== null && k.balanceXlm >= this.minBalanceThresholdXlm).length);
        relayerDrainingKeys.set(Array.from(this.keys.values()).filter((k) => k.status === "draining").length);
    }
    /**
     * Reset manager state (for testing).
     */
    reset() {
        this.keys.clear();
        this.activeKeyId = null;
        this.rotationListeners.clear();
        this.initialized = false;
        this.persistedRevocations.clear();
        this.outstanding.clear();
        this.signingPolicy = null;
    }
}
// Global Singleton Instance
export const relayerKeyManager = new RelayerKeyManager();
setActiveKeyAgeSource(() => relayerKeyManager.getActiveKey()?.activatedAt ?? null);
//# sourceMappingURL=relayerKeyManager.js.map