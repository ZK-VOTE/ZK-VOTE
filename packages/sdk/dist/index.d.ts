/**
 * Circuit registry client (ZV-113 / Issue #953).
 *
 * The SDK previously only had a static `CIRCUIT_COMPATIBILITY` constant
 * (see version.ts) with no way to check it against what is actually
 * registered server-side, so a client could silently use an unsupported
 * circuit version. This module talks to the backend's circuit registry
 * (`backend/src/routes/circuits.ts`, `GET /circuits/compatibility-matrix`)
 * to find the real current version for a circuit.
 *
 * `RegistryClient` is an interface rather than a hardcoded fetch call so
 * tests (and air-gapped/offline SDK consumers) can supply a fixture
 * instead of making a network call.
 */
interface CircuitMatrixEntry {
    circuitId: string;
    /** Current version registered server-side, or null if unknown to the registry. */
    currentVersion: number | null;
    /** [currentVersion, currentVersion - 1], clamped at 1 - the SDK's "N and N-1" window. */
    supportedVersions: number[];
}
interface RegistryClient {
    getCompatibilityMatrix(): Promise<CircuitMatrixEntry[]>;
}
/**
 * HTTP registry client backed by the real endpoint. `baseUrl` is the
 * backend's origin (e.g. `https://api.zkvote.io`), not including
 * `/circuits/...`.
 */
declare function createHttpRegistryClient(baseUrl: string): RegistryClient;
/**
 * A fixed-fixture registry client for tests and offline/air-gapped use,
 * where the matrix is bundled rather than fetched live.
 */
declare function createStaticRegistryClient(matrix: CircuitMatrixEntry[]): RegistryClient;

/**
 * SDK version and compatibility information
 */

declare const VERSION = "2.0.0";
/**
 * Circuit compatibility matrix
 * SDK version N supports circuits version N and N-1.
 *
 * v2 is the first release with real Groth16 proving/verification and
 * Poseidon derivation; all placeholder ("mock") implementations were removed.
 *
 * NOTE (ZV-113 / #953): this is a static, offline declaration of what this
 * SDK build *was written* to support. It is not checked against anything
 * at runtime - see `checkCircuitVersion()` below for the registry-backed
 * check that actually verifies a specific circuit's *currently deployed*
 * version, which is what decides whether the SDK will refuse to prove.
 */
declare const CIRCUIT_COMPATIBILITY: {
    '2.0.0': string[];
    '1.0.0': string[];
    '0.9.0': string[];
};
/**
 * Check if circuit version is compatible with current SDK, per the static
 * table above only. Kept for backward compatibility; prefer
 * `checkCircuitVersion()` for anything that gates actual proving.
 */
declare function isCircuitCompatible(circuitVersion: string): boolean;
/**
 * Get SDK version
 */
declare function getVersion(): string;
/**
 * Get supported circuit versions
 */
declare function getSupportedCircuitVersions(): string[];
/**
 * Result of a registry-backed circuit version check (ZV-113).
 */
interface CircuitVersionCheck {
    circuitId: string;
    declaredVersion: number;
    /** The circuit's actual current version per the registry, or null if the registry doesn't know this circuit at all. */
    registryCurrentVersion: number | null;
    compatible: boolean;
    /** True when `declaredVersion` is one behind the registry's current version (the "N-1" window). */
    usedFallback: boolean;
    warning?: string;
}
/**
 * Thrown by `checkCircuitVersion()` when a circuit version is not in the
 * SDK's supported N/N-1 window relative to the registry's current
 * version, or when the registry does not know the circuit at all. This is
 * what makes "the SDK refuses to prove with an unsupported circuit
 * version" an actual thrown error rather than a comment.
 */
declare class UnsupportedCircuitVersionError extends Error {
    readonly check: CircuitVersionCheck;
    constructor(check: CircuitVersionCheck);
}
/**
 * Runtime circuit-compatibility check (ZV-113). Unlike `isCircuitCompatible()`
 * (static table only), this asks `registry` for the circuit's *actual*
 * currently registered version and checks `declaredVersion` against it:
 *
 * - equal to the registry's current version: fully compatible.
 * - exactly one behind (N-1): compatible, but `usedFallback` is true and a
 *   `warning` is set - callers should surface this to the user/operator.
 * - anything else (including the registry not knowing the circuit at all):
 *   throws `UnsupportedCircuitVersionError`.
 */
declare function checkCircuitVersion(circuitId: string, declaredVersion: number, registry: RegistryClient): Promise<CircuitVersionCheck>;
/**
 * Semver and circuit lifecycle policy specification (ZV-033)
 */
declare const SEMVER_POLICY: {
    readonly MAJOR: "Breaking API changes or dropping circuit version N-1 compatibility";
    readonly MINOR: "Backwards-compatible features or adding support for new circuit version N+1";
    readonly PATCH: "Backwards-compatible bug fixes and internal performance optimizations";
};
declare const DEPRECATION_POLICY: {
    readonly SUPPORTED_WINDOW: "Current circuit version (N) and immediately prior version (N-1)";
    readonly DEPRECATION_WARNING_WINDOW: "N-1 circuit fallback with warning notification";
    readonly UNSUPPORTED_ACTION: "Refuse proof generation with UnsupportedCircuitVersionError";
    readonly DEPRECATION_CYCLE_DAYS: 90;
};
/**
 * Validates whether a given tarball hex checksum matches the expected manifest hash.
 */
declare function verifyChecksum(actualHex: string, expectedHex: string): boolean;

/**
 * Common types and typed errors for ZKVote SDK
 */
interface CircuitInputs {
    [key: string]: string | number | bigint | string[] | number[] | bigint[];
}
/**
 * A Groth16 verification key as exported by `snarkjs zkey export verificationkey`.
 * Coordinates are decimal strings over the BN254 scalar/base fields.
 */
interface VerificationKey {
    protocol: string;
    curve: string;
    nPublic: number;
    vk_alpha_1: string[];
    vk_beta_2: string[][];
    vk_gamma_2: string[][];
    vk_delta_2: string[][];
    vk_alphabeta_12: string[][][];
    IC: string[][];
}
/**
 * Legacy error codes. Kept for backwards compatibility; the typed error
 * classes below are the recommended way to discriminate failures.
 */
declare const ErrorCodes: {
    readonly KEYS_NOT_LOADED: "KEYS_NOT_LOADED";
    readonly KEYS_NOT_VERIFIED: "KEYS_NOT_VERIFIED";
    readonly INVALID_INPUT: "INVALID_INPUT";
    readonly PROOF_GENERATION_FAILED: "PROOF_GENERATION_FAILED";
    readonly VERIFICATION_FAILED: "VERIFICATION_FAILED";
    readonly NETWORK_ERROR: "NETWORK_ERROR";
    readonly CACHE_ERROR: "CACHE_ERROR";
    readonly KEY_LOAD_FAILED: "KEY_LOAD_FAILED";
    readonly KEY_INTEGRITY_FAILED: "KEY_INTEGRITY_FAILED";
    readonly WORKER_UNAVAILABLE: "WORKER_UNAVAILABLE";
    readonly ABORTED: "ABORTED";
};
type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
interface SDKError {
    code: string;
    message: string;
    details?: unknown;
}
/**
 * Base class for every error thrown by the SDK.
 *
 * `instanceof` checks work across the whole hierarchy, while `code` gives a
 * stable, serialisable discriminator for callers that cross a process or
 * worker boundary.
 */
declare class ZKVoteError extends Error implements SDKError {
    readonly code: string;
    readonly details?: unknown;
    constructor(code: string, message: string, details?: unknown);
    toJSON(): SDKError;
}
/** An argument failed validation. */
declare class InvalidInputError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** `getKey()` was called before any artifacts were loaded. */
declare class KeysNotLoadedError extends ZKVoteError {
    constructor(message?: string, details?: unknown);
}
/** `getKey()` was called before integrity verification succeeded. */
declare class KeysNotVerifiedError extends ZKVoteError {
    constructor(message?: string, details?: unknown);
}
/** A manifest or artifact could not be fetched/read/decoded. */
declare class KeyLoadError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** A downloaded artifact is missing, malformed, the wrong size or hash-mismatched. */
declare class KeyIntegrityError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** snarkjs witness calculation or proof generation failed. */
declare class ProofGenerationError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** Cryptographic verification failed, or the proof/VK was malformed. */
declare class VerificationError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** A network request failed. */
declare class NetworkError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** Cache configuration or integrity verification failed. */
declare class CacheError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** A requested worker runtime is not available in this environment. */
declare class WorkerUnavailableError extends ZKVoteError {
    constructor(message: string, details?: unknown);
}
/** The caller-supplied AbortSignal fired before proving completed. */
declare class AbortError extends ZKVoteError {
    constructor(message?: string, details?: unknown);
}
/** Options accepted by proving APIs that support cancellation. */
interface ProveOptions {
    /** Cancels cooperative proving (main thread) or terminates the worker. */
    signal?: AbortSignal;
    /** Circuit name to load artifacts for. Defaults to the API-specific circuit. */
    circuitName?: string;
}

/**
 * Key management and verification.
 *
 * Proving artifacts (wasm + zkey + verification key) are loaded from a versioned
 * manifest, an offline pack or provided directly by the caller. Every artifact
 * is decoded to real bytes, size-checked and hashed with SHA-256 before it can
 * be used for proving or verification. There are no bundled placeholders.
 *
 * Pre-v2 manifests whose artifact references are bare placeholder tokens are
 * still readable for backwards compatibility (and so the registry-compatibility
 * gate can be used independently of artifact loading); they are never used for
 * real proving.
 */

interface KeyManifestEntry {
    wasm: string;
    zkey: string;
    vkey: string;
    hash: string;
    size: number;
    /**
     * Registry circuit id + version this key corresponds to (ZV-113 / #953).
     * Optional for backward compatibility with manifests written before the
     * compatibility matrix existed; without it, `loadKeys()` cannot run the
     * registry-backed version check for this circuit and will skip it.
     */
    circuitId?: string;
    circuitVersion?: number;
}
interface KeyManifest {
    version: string;
    /** Base URL/path used to resolve relative artifact references. */
    baseUrl?: string;
    keys: {
        [circuitName: string]: KeyManifestEntry;
    };
    /**
     * SHA-256 of the manifest's own `keys` object, used to detect a
     * tampered or corrupted offline key pack before any individual key hash
     * is even checked (#953 "offline packs carry matching manifest hashes").
     */
    manifestHash?: string;
}
interface KeyLoadOptions {
    manifestUrl?: string;
    /** `true` uses `./keys/manifest.json`; a string is an explicit base URL/path. */
    offlinePack?: boolean | string;
    cacheDir?: string;
    /**
     * Registry client used to runtime-check each manifest key's
     * `circuitId`/`circuitVersion` against the registry's current version
     * (ZV-113). Omit to skip the runtime check entirely (falls back to the
     * static CIRCUIT_COMPATIBILITY table only, same as before this change).
     */
    registry?: RegistryClient;
    /**
     * Expected manifest hash for an offline pack. If provided and it does
     * not match the loaded manifest's computed hash, `loadKeys()` throws
     * before loading any key.
     */
    expectedManifestHash?: string;
    /** Supply a manifest object directly (already parsed). */
    manifest?: KeyManifest;
    /** Supply decoded artifacts directly — useful for bundled/embedded keys. */
    artifacts?: Record<string, CircuitArtifacts>;
    /** Override fetch (tests / non-standard environments). */
    fetchImpl?: typeof fetch;
}
/** Decoded, ready-to-use artifacts for one circuit. */
interface CircuitArtifacts {
    wasm: Uint8Array;
    zkey: Uint8Array;
    vkey: VerificationKey;
}
/** SHA-256 of `wasm || zkey || canonical(vkey JSON)`, formatted as `sha256:<hex>`. */
declare function computeArtifactHash(artifacts: CircuitArtifacts): string;
/** Total byte length of the artifact bundle (wasm + zkey + vkey JSON). */
declare function computeArtifactSize(artifacts: CircuitArtifacts): number;
interface RegistryVK {
    circuitId: string;
    circuitType: 'Vote' | 'Comment';
    version: number;
    vk: unknown;
    hash: string;
    numPublicSignals: number;
    currentVersion: number;
}
/**
 * Resolve a VK from the relayer's on-chain-registry-backed endpoint, verifying
 * the canonical registry hash before caching it. A 410 response invalidates
 * the cached entry so an on-chain rotation cannot be served from SDK memory.
 */
declare function resolveRegistryVK(circuitId: string, version: number, options?: {
    relayerUrl?: string;
    circuitType?: 'Vote' | 'Comment';
    fetchFn?: typeof fetch;
}): Promise<RegistryVK>;
/** Drop cached VKs after a VkProposal execution (all versions or one circuit). */
declare function invalidateRegistryVK(circuitId?: string, circuitType?: 'Vote' | 'Comment', version?: number): void;
/** Load proving keys from manifest, offline pack or explicit artifacts. */
declare function loadKeys(options: KeyLoadOptions): Promise<void>;
/** Verify integrity of loaded keys (returns false rather than throwing). */
declare function verifyKeyIntegrity(): Promise<boolean>;
/** Verify integrity of loaded keys, throwing a typed error on mismatch. */
declare function verifyKeyIntegrityOrThrow(): void;
/** Get decoded artifacts for a circuit. */
declare function getKey(circuitName: string): CircuitArtifacts;
/** Get the pinned verification key for a circuit. */
declare function getVerificationKey(circuitName?: string): VerificationKey;
/** Check if keys are loaded. */
declare function areKeysLoaded(): boolean;
/**
 * Registry compatibility results from the most recent loadKeys() call
 * (ZV-113 / #953). Empty `checks` if loadKeys() was never given a
 * `registry`.
 */
declare function getCompatibilityReport(): {
    checks: CircuitVersionCheck[];
    unsupported: string[];
};
/**
 * Get the key for a circuit, by name, without going through getKey()'s
 * "verified" requirement - just the registry-compatibility gate. Lets
 * prove.ts refuse to prove with an unsupported circuit version even
 * before/independent of the hash-integrity check.
 */
declare function assertCircuitReady(circuitName: string): void;
/** List loaded circuit names. */
declare function listLoadedKeys(): string[];
/** Discard all loaded artifacts. */
declare function resetKeys(): void;

/**
 * Proof generation functions.
 *
 * Proving uses snarkjs Groth16 with real WASM witness calculation and a real
 * proving key loaded through `keys.ts`. There are no placeholder proofs.
 */

interface VoteProofParams {
    identitySecret: Uint8Array;
    pollId: string;
    choice: string;
    merkleProof: {
        root: string;
        siblings: string[];
        pathIndices: number[];
    };
    /**
     * Which loaded manifest key (by circuit name) this proof is generated
     * against. Defaults to 'vote'. Used to look up the ZV-113
     * registry-compatibility result recorded by loadKeys() - see
     * `assertCircuitReady()` - and to pick the proving artifacts.
     */
    circuitName?: string;
    /** Optional circuit inputs. Defaults to legacy fields where possible. */
    daoId?: string;
    proposalId?: string;
    numCandidates?: number;
    salt?: string;
    blindingFactor?: string;
}
interface ClaimProofParams {
    identitySecret: Uint8Array;
    daoId: string;
    membershipProof: {
        root: string;
        siblings: string[];
        pathIndices: number[];
    };
    /** Same purpose as `VoteProofParams.circuitName`. Defaults to 'claim'. */
    circuitName?: string;
    proposalId?: string;
    salt?: string;
    voteNullifier?: string;
    claimNullifier?: string;
}
interface Proof {
    proof: {
        pi_a: string[];
        pi_b: string[][];
        pi_c: string[];
        protocol: string;
        curve: string;
    };
    publicSignals: string[];
}
/** Options for worker-based proving. */
interface WorkerProveOptions extends ProveOptions {
    /** Browser-only: URL of a classic script that exposes global `snarkjs`. */
    snarkjsUrl?: string;
    /** Optional URL of a prebuilt worker script (overrides the inline worker). */
    workerScriptUrl?: string;
    /** Hard timeout for the worker, in milliseconds. Default: 5 minutes. */
    workerTimeoutMs?: number;
}
/**
 * Generate a proof with explicit artifacts. This is the real snarkjs entry
 * point used by all higher-level APIs and by tests with fixture artifacts.
 */
declare function proveWithArtifacts(inputs: CircuitInputs, artifacts: CircuitArtifacts, options?: ProveOptions): Promise<Proof>;
/**
 * Build the exact circuit input object for `vote.circom` (6 public signals).
 * Exported so callers/tests can inspect the witness inputs.
 */
declare function buildVoteCircuitInputs(params: VoteProofParams): CircuitInputs;
/** Build the exact circuit input object for `claim.circom` (5 public signals). */
declare function buildClaimCircuitInputs(params: ClaimProofParams): CircuitInputs;
/** Generate a zero-knowledge proof for voting (main thread). */
declare function generateVoteProof(params: VoteProofParams, options?: ProveOptions): Promise<Proof>;
/** Generate a zero-knowledge proof for a membership claim (main thread). */
declare function generateClaimProof(params: ClaimProofParams, options?: ProveOptions): Promise<Proof>;
/**
 * Generate a vote proof in a worker thread (or a browser Web Worker) so the
 * main thread stays responsive during witness calculation.
 */
declare function generateVoteProofInWorker(params: VoteProofParams, options?: WorkerProveOptions): Promise<Proof>;

/**
 * Proof verification functions.
 *
 * Verification is performed with `snarkjs.groth16.verify` against an explicit
 * verification key (passed by the caller, pinned once with
 * `setPinnedVerificationKey()`, or loaded from a verified key manifest). There
 * is no unconditional success path.
 */

interface TallyVerifyParams {
    proof: Proof;
    expectedResult: {
        totalVotes: number;
        results: Record<string, number>;
    };
    merkleRoot: string;
    /**
     * The exact Groth16 verification key for this circuit/election.
     * Optional for callers that pin a key with `setPinnedVerificationKey()` or
     * load one via `loadKeys()`; passing it explicitly keeps upstream's
     * (direct-key) call style working.
     */
    verificationKey?: VerificationKey;
    /** Optional canonical public-signal encoding supplied by the election manifest. */
    expectedSignals?: string[];
}
interface VerifyOptions {
    /** Verification key to use. Overrides the pinned / loaded key. */
    vk?: VerificationKey;
    /** Circuit name used to look up a loaded verification key. */
    circuitName?: string;
}
/** Pin the verification key used by verification calls that omit `options.vk`. */
declare function setPinnedVerificationKey(vk: VerificationKey): void;
/** Return the process-wide pinned verification key, if one was configured. */
declare function getPinnedVerificationKey(): VerificationKey | undefined;
/**
 * Verify a proof against a specific verification key.
 * Returns `false` for cryptographically invalid proofs, wrong public signals,
 * wrong keys and malformed curve points; throws `VerificationError` for a
 * structurally invalid proof or key.
 */
declare function verifyProofWithKey(proof: Proof, publicSignals: string[], vk: VerificationKey): Promise<boolean>;
/**
 * Verify a vote proof. Public signals must match `expectedSignals` exactly and
 * the proof must verify against a Groth16 verification key.
 *
 * The third argument accepts either an explicit `VerificationKey` (upstream's
 * call style) or `VerifyOptions` (pinned/loaded key, circuitName). Boolean
 * verification APIs report an unusable key/malformed proof as `false`;
 * `verifyProofWithKey()` is the lower-level API that throws typed errors.
 */
declare function verifyVoteProof(proof: Proof, expectedSignals: string[], verificationKeyOrOptions?: VerificationKey | VerifyOptions): Promise<boolean>;
/**
 * Verify a tally proof. The proof is checked cryptographically, then the
 * expected Merkle root is required to appear among its public signals. An
 * optional `expectedSignals` list is checked exactly, as in upstream's API.
 *
 * `params.verificationKey` (upstream) and the `options` argument (pinned /
 * loaded key) are both supported; the explicit key takes precedence.
 */
declare function verifyTally(params: TallyVerifyParams, options?: VerifyOptions): Promise<boolean>;

/**
 * Identity derivation functions.
 *
 * All hashes here are Poseidon over the BN254 scalar field, using exactly the
 * parameters checked into `circuits/POSEIDON_KAT.md` and
 * `circuits/utils/poseidon_test_vectors.json`:
 *
 *   - field: BN254 scalar field (Fr), p = 21888242871839275222246405745257275088548364400416034343698204186575808495617
 *   - S-box: x^5
 *   - 8 full rounds, 56/57/56/60 partial rounds for width 2/3/4/5
 *   - MDS matrices and round constants from circomlib / circomlibjs
 *
 * The implementation below is a direct, *synchronous* port of circomlibjs'
 * `buildPoseidonReference` (the constants are inlined so the public API can
 * remain synchronous). It returns the same values as `circomlibjs.buildPoseidon`
 * and the Soroban host, including all checked-in KAT vectors.
 *
 * Domain tags are SHA-256(label) reduced mod p. The identity commitment tag is
 * deliberately identical to `DOMAIN_TAG` in `circuits/vote_template.circom`
 * (SHA-256("ZK-VOTE-COMMITMENT") mod p).
 */
/** BN254 scalar field modulus. */
declare const BN254_FIELD_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
/**
 * Domain separation tags. Values are decimal BN254 field elements.
 *
 * - IDENTITY_COMMITMENT: SHA-256("ZK-VOTE-COMMITMENT") mod p. Must stay in
 *   lockstep with `DOMAIN_TAG` in `circuits/vote_template.circom`.
 * - NULLIFIER / TRAPDOOR: SHA-256(label) mod p, used to domain-separate the
 *   SDK-only convenience derivations from raw circuit hashes.
 * - CLAIM: `0x636c61696d` = ascii("claim"), matching `claim.circom`.
 */
declare const DOMAIN_TAGS: {
    readonly IDENTITY_COMMITMENT: 19666041591797403834655481403982443037438503980743793537655983658411276515161n;
    readonly NULLIFIER: 15875618264936328662514354283090664831903677874359830537814606507517493341372n;
    readonly TRAPDOOR: 20258770661040428916679906959497048183114913181202886496643573808026992484n;
    readonly CLAIM: 427020085613n;
};
/**
 * Poseidon hash over BN254 Fr. Accepts 1..4 inputs (widths 2..5).
 * Returns the canonical unsigned decimal representation of the field element,
 * exactly like `circuits/utils/poseidon_test_vectors.json#output_decimal`.
 */
declare function poseidonHash(inputs: Array<bigint | string | number>): bigint;
/** Poseidon hash rendered as an unsigned decimal string (circuit input format). */
declare function poseidonHashDecimal(inputs: Array<bigint | string | number>): string;
/** Render a BN254 field element as a 0x-prefixed, 32-byte hex string. */
declare function fieldToHex(value: bigint | string | number): string;
/** Interpret 32 bytes as a big-endian BN254 field element. */
declare function fieldFromBytes(bytes: Uint8Array): bigint;
/** Map an arbitrary text label to a BN254 field element (big-endian UTF-8 mod p). */
declare function labelToField(label: string): bigint;
/**
 * Derive a domain-separated identity commitment from a 32-byte secret.
 * Output is a decimal BN254 field element, matching circuits/ conventions.
 *
 *   commitment = Poseidon(SHA256("ZK-VOTE-COMMITMENT") mod p, secret)
 *
 * For the full circuit commitment (Poseidon(DOMAIN_TAG, secret, salt,
 * blindingFactor)), use `deriveCircuitCommitment`.
 */
declare function deriveIdentityCommitment(secret: Uint8Array): string;
/**
 * Derive a domain-separated nullifier from a secret and poll id.
 * Output is a decimal BN254 field element.
 *
 *   nullifier = Poseidon(SHA256("ZK-VOTE-NULLIFIER") mod p, secret, pollId)
 *
 * For the exact circuit nullifier (Poseidon(secret, daoId, proposalId)), use
 * `deriveCircuitNullifier`.
 */
declare function deriveNullifier(secret: Uint8Array, pollId: string): string;
/**
 * Derive a domain-separated trapdoor for the membership tree.
 * Output is a decimal BN254 field element.
 */
declare function deriveTrapdoor(secret: Uint8Array): string;
/**
 * Exact circuit commitment used by `vote.circom` / `vote_template.circom`:
 * Poseidon(DOMAIN_TAG, secret, salt, blindingFactor).
 */
declare function deriveCircuitCommitment(secret: bigint | string, salt: bigint | string, blindingFactor: bigint | string): string;
/** Exact circuit vote nullifier: Poseidon(secret, daoId, proposalId). */
declare function deriveCircuitNullifier(secret: bigint | string, daoId: bigint | string, proposalId: bigint | string): string;
/** Exact circuit claim nullifier: Poseidon(secret, daoId, proposalId, CLAIM_TAG). */
declare function deriveCircuitClaimNullifier(secret: bigint | string, daoId: bigint | string, proposalId: bigint | string): string;
/** Generate a cryptographically random 32-byte secret. */
declare function generateSecret(): Uint8Array;

/**
 * Cache policy and management.
 *
 * Entries are verified on read: TTL, schema version and an optional SHA-256
 * integrity digest are all checked. A corrupt or stale entry is evicted rather
 * than returned to the caller.
 */
interface CachePolicy {
    enabled: boolean;
    ttl: number;
    maxSize: number;
    strategy: 'lru' | 'fifo' | 'lfu';
    /** Schema/format version. Changing it invalidates all existing entries. */
    version?: string;
    /** Compute and check a SHA-256 digest for every cached value. Default: true. */
    verifyIntegrity?: boolean;
}
interface CacheEntry<T> {
    key: string;
    value: T;
    timestamp: number;
    /** Last access time (used by LRU eviction). */
    lastAccess: number;
    accessCount: number;
    size: number;
    /** SHA-256 digest of the value, when integrity verification is enabled. */
    hash?: string;
    /** Policy version the entry was written under. */
    version?: string;
}
interface CacheSetOptions {
    /** Precomputed SHA-256 digest; if omitted it is computed from `value`. */
    hash?: string;
    /** Override the policy version for this entry. */
    version?: string;
}
/** SHA-256 (hex) of a cached value. Binary values are hashed verbatim. */
declare function computeIntegrityHash(value: unknown): string;
/** Configure cache policy. */
declare function configureCache(policy: Partial<CachePolicy>): void;
/** Get from cache (undefined on miss, expiry, version mismatch or corruption). */
declare function getCached<T>(key: string): T | undefined;
/** Set in cache, with optional integrity digest and version. */
declare function setCached<T>(key: string, value: T, sizeBytes: number, options?: CacheSetOptions): void;
/** Remove a single entry. */
declare function deleteCached(key: string): boolean;
/** Clear entire cache. */
declare function clearCache(): void;
/** Get cache statistics. */
declare function getCacheStats(): {
    entries: number;
    sizeBytes: number;
    maxSize: number;
    utilizationPercent: number;
    version: string | undefined;
    hits: number;
    misses: number;
    evictions: number;
    integrityFailures: number;
};

declare const PROTOCOL_SCHEMA_VERSION: 1;
declare const CONTRACT_IDS: {
    readonly REGISTRY_ID: "CBGK5YFR5544QNHUNR4WKB5ECL75DAY3R4M5UNALA42ZBPKOFNL5RM43";
    readonly SBT_ID: "CCHLRCF47DJFQY6AR2PE3WRDRT7SDKSQJSJUGU77COW7GZMY5YTEUWYX";
    readonly TREE_ID: "CAZC3WSRGE3PI6AZ3NHRKIZFVBEOOLFDP7RD6BMHIMRYV4VEYC42ARQZ";
    readonly VOTING_ID: "CCYGWEUNWOBHJ6JIHDMTK2XSSDVMQ7ZGBJQE6QR2VYD4FRQGZR5EYKJ2";
    readonly COMMENTS_ID: "CCUZNVADC24GEOPRD5A6PBCZGOQ6QOKJU6E5UBXI6RKDC7AWN5ATXNFF";
};
type ContractIdName = keyof typeof CONTRACT_IDS;
declare const CIRCUIT_IDS: readonly ["vote_v1", "vote_v2", "weighted_vote", "quadratic_vote", "comment_v2", "delegation_vote", "tally", "bridge", "claim", "encrypted_vote"];
type KnownCircuitId = (typeof CIRCUIT_IDS)[number];
/** Canonical public-signal order, index = position. Append-only policy. */
declare const PUBLIC_SIGNALS: {
    readonly vote_v1: readonly ["root", "nullifier", "daoId", "proposalId", "voteChoice", "numCandidates"];
    readonly vote_v2: readonly ["root", "nullifier", "familyNullifier", "daoId", "proposalId", "voteChoice", "numCandidates", "chainId", "nonce", "relayerAddress"];
    readonly quadratic_vote: readonly ["root", "daoId", "nullifier", "proposalId", "voteChoice", "creditsRemaining"];
    readonly comment_v2: readonly ["root", "nullifier", "daoId", "proposalId", "commentNonce", "commitment", "parentCommentId"];
    readonly delegation_vote: readonly ["root", "delegationNullifier", "delegateeKey", "daoId", "proposalId", "weight"];
    readonly tally: readonly ["resultCommitment", "batchRoot", "startVotes", "endVotes", "daoId", "proposalId"];
    readonly bridge: readonly ["sourceChainId", "targetChainId", "sourceRoot", "targetNullifier", "transferHash"];
};
type CircuitId = keyof typeof PUBLIC_SIGNALS;
type VoteSignals = typeof PUBLIC_SIGNALS.vote_v1;
type CommentSignals = typeof PUBLIC_SIGNALS.comment_v2;
declare const NUM_PUBLIC_SIGNALS_BY_CIRCUIT: {
    readonly vote_v1: 6;
    readonly vote_v2: 10;
    readonly quadratic_vote: 6;
    readonly comment_v2: 7;
    readonly delegation_vote: 6;
    readonly tally: 6;
    readonly bridge: 5;
};
declare const NUM_PUBLIC_SIGNALS: 6;
declare const VK_IC_LENGTH: number;
declare const PROOF_FORMAT_VERSION: 1;
declare const FIELD_BYTES: 32;
declare const G1_LEN: 64;
declare const G2_LEN: 128;
declare const HEADER_BYTES: 2;
declare const SERIALIZED_PROOF_LEN: 258;
declare const PROOF_OFFSETS: {
    readonly version: 0;
    readonly curveId: 1;
    readonly a: 2;
    readonly b: 66;
    readonly c: 194;
};
declare const B_COORDINATE_ORDER: readonly ["x_c1", "x_c0", "y_c1", "y_c0"];
declare const ProofCurveId: {
    readonly Bn254: 0;
    readonly Bls12381: 1;
};
type ProofCurveId = (typeof ProofCurveId)[keyof typeof ProofCurveId];
declare const PROOF_FORMAT: {
    readonly name: "ZKV1";
    readonly version: 1;
    readonly fieldBytes: 32;
    readonly g1Bytes: 64;
    readonly g2Bytes: 128;
    readonly totalBytes: 258;
    readonly headerBytes: 2;
    readonly offsets: {
        readonly version: 0;
        readonly curveId: 1;
        readonly a: 2;
        readonly b: 66;
        readonly c: 194;
    };
    readonly bCoordinateOrder: readonly ["x_c1", "x_c0", "y_c1", "y_c0"];
    readonly curveIds: {
        readonly Bn254: 0;
        readonly Bls12381: 1;
    };
    readonly canonical: true;
};
declare const VK_SHAPE: {
    readonly icPointBytes: 64;
    readonly icLengthForVote: 7;
    readonly fields: readonly ["alpha", "beta", "gamma", "delta", "IC"];
};
declare const ERROR_CODES: {
    readonly Groth16Error: {
        readonly InvalidProofFormat: 33;
    };
    readonly VotingError: {
        readonly StorageVersionDowngrade: 65;
        readonly UpgradeVersionMismatch: 66;
        readonly UpgradePayloadTooLarge: 67;
    };
};
declare class ProofFormatError extends Error {
    constructor(message: string);
}
/** Canonical proof payload: big-endian hex coordinates without the header. */
interface Zkv1Proof {
    a: string;
    b: string;
    c: string;
}
/** Legacy snarkjs shape, accepted only at the adapter boundary. */
interface SnarkjsProof {
    pi_a: string[];
    pi_b: string[][];
    pi_c: string[];
    protocol?: string;
    curve?: string;
}
/** Serialize a ZKV1 proof to bytes (version || curve || A || B || C). */
declare function serializeProofBytes(proof: Zkv1Proof, curve?: ProofCurveId): Uint8Array;
/** Deserialize ZKV1 bytes. Validates length, version and curve tag. */
declare function deserializeProofBytes(bytes: Uint8Array): {
    proof: Zkv1Proof;
    curve: ProofCurveId;
};
/**
 * THE legacy adapter boundary. snarkjs pi_a/pi_b/pi_c (decimal or 0x
 * strings) are converted once, here, into the canonical ZKV1 payload.
 * G2 c0/c1 pairs are swapped to the Soroban/Ethereum order.
 */
declare function snarkjsToZkv1(snarkjs: SnarkjsProof): Zkv1Proof;
/** Reverse adapter, used by the relayer when a snarkjs API must be fed. */
declare function zkv1ToSnarkjs(proof: Zkv1Proof): SnarkjsProof;
/** Encode decimal signal strings as 32-byte big-endian hex, in registry order. */
declare function encodePublicSignalsBE(signals: readonly string[]): string[];
declare function assertSignalCount(circuit: CircuitId, signals: readonly unknown[]): void;

export { AbortError, BN254_FIELD_MODULUS, B_COORDINATE_ORDER, CIRCUIT_COMPATIBILITY, CIRCUIT_IDS, CONTRACT_IDS, type CacheEntry, CacheError, type CachePolicy, type CacheSetOptions, type CircuitArtifacts, type CircuitId, type CircuitInputs, type CircuitMatrixEntry, type CircuitVersionCheck, type ClaimProofParams, type CommentSignals, type ContractIdName, DEPRECATION_POLICY, DOMAIN_TAGS, ERROR_CODES, type ErrorCode, ErrorCodes, FIELD_BYTES, G1_LEN, G2_LEN, HEADER_BYTES, InvalidInputError, KeyIntegrityError, KeyLoadError, type KeyLoadOptions, type KeyManifest, type KeyManifestEntry, KeysNotLoadedError, KeysNotVerifiedError, type KnownCircuitId, NUM_PUBLIC_SIGNALS, NUM_PUBLIC_SIGNALS_BY_CIRCUIT, NetworkError, PROOF_FORMAT, PROOF_FORMAT_VERSION, PROOF_OFFSETS, PROTOCOL_SCHEMA_VERSION, PUBLIC_SIGNALS, type Proof, ProofCurveId, ProofFormatError, ProofGenerationError, type ProveOptions, type RegistryClient, type RegistryVK, type SDKError, SEMVER_POLICY, SERIALIZED_PROOF_LEN, type SnarkjsProof, type TallyVerifyParams, UnsupportedCircuitVersionError, VERSION, VK_IC_LENGTH, VK_SHAPE, VerificationError, type VerificationKey, type VerifyOptions, type VoteProofParams, type VoteSignals, type WorkerProveOptions, WorkerUnavailableError, ZKVoteError, type Zkv1Proof, areKeysLoaded, assertCircuitReady, assertSignalCount, buildClaimCircuitInputs, buildVoteCircuitInputs, checkCircuitVersion, clearCache, computeArtifactHash, computeArtifactSize, computeIntegrityHash, configureCache, createHttpRegistryClient, createStaticRegistryClient, deleteCached, deriveCircuitClaimNullifier, deriveCircuitCommitment, deriveCircuitNullifier, deriveIdentityCommitment, deriveNullifier, deriveTrapdoor, deserializeProofBytes, encodePublicSignalsBE, fieldFromBytes, fieldToHex, generateClaimProof, generateSecret, generateVoteProof, generateVoteProofInWorker, getCacheStats, getCached, getCompatibilityReport, getKey, getPinnedVerificationKey, getSupportedCircuitVersions, getVerificationKey, getVersion, invalidateRegistryVK, isCircuitCompatible, labelToField, listLoadedKeys, loadKeys, poseidonHash, poseidonHashDecimal, proveWithArtifacts, resetKeys, resolveRegistryVK, serializeProofBytes, setCached, setPinnedVerificationKey, snarkjsToZkv1, verifyChecksum, verifyKeyIntegrity, verifyKeyIntegrityOrThrow, verifyProofWithKey, verifyTally, verifyVoteProof, zkv1ToSnarkjs };
