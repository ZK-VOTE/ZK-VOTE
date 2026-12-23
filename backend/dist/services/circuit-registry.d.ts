import type { LoggerPort, RpcServerPort } from "./interfaces.js";
/** Raised when the on-chain registry is unavailable in production mode. */
export declare class CircuitRegistryUnavailableError extends Error {
    constructor(reason: string);
}
/**
 * Dependencies the circuit-registry service needs, injected explicitly via
 * `initCircuitRegistry` (called by the composition root at startup) so the
 * service never imports `stellar.js`'s module globals (#358).
 */
export interface CircuitRegistryDeps {
    /** Soroban RPC server (real or test stub). */
    server: RpcServerPort;
    /** Relayer keypair used to source simulation transactions. */
    relayerKeypair: {
        publicKey(): string;
    };
    /** Run `fn` with a timeout, labelled for logs/metrics. */
    callWithTimeout<T>(fn: () => Promise<T>, label: string): Promise<T>;
    /** circuit-registry contract id (may be unset → simulated calls return null). */
    circuitRegistryContractId: string | undefined;
    /**
     * Explicit test-mode flag. Defaults to RELAYER_TEST_MODE so the deterministic
     * mock provider can never be selected implicitly in production.
     */
    testMode?: boolean;
    /** Network passphrase for transaction building. */
    networkPassphrase: string;
    /** Logger (defaults to the module logger if not provided). */
    logger: LoggerPort;
}
/**
 * Explicitly wire the circuit-registry service's dependencies. Must be called
 * once at startup by the composition root before any request reaches the
 * /circuits routes.
 */
export declare function initCircuitRegistry(d: CircuitRegistryDeps): void;
export interface CircuitInfo {
    circuitId: string;
    circuitType: "Vote" | "Comment";
    registeredAt: number;
    expiration: number;
    numPublicSignals: number;
    wasmHash?: string;
}
export interface CircuitVKResult {
    vk: {
        alpha: string;
        beta: string;
        gamma: string;
        delta: string;
        ic: string[];
    };
    numPublicSignals: number;
    /** Deterministic hash of the canonical on-chain record (not a mock value). */
    hash: string;
    version: number;
    circuitId: string;
}
export interface CircuitStatus {
    daoId: number;
    circuitType: "Vote" | "Comment";
    currentCircuit: string;
    availableCircuits: CircuitInfo[];
    migration?: {
        fromCircuitId: string;
        toCircuitId: string;
        deadline: number;
        inOverlapWindow: boolean;
    };
}
/** Thrown when the registry cannot be read. Always fail closed. */
export declare class CircuitRegistryUnavailableError extends Error {
    readonly status = 503;
    readonly code = "CIRCUIT_REGISTRY_UNAVAILABLE";
    constructor(message: string);
}
/** Thrown when a client asks for a VK version that has been rotated out. */
export declare class StaleVkError extends Error {
    readonly circuitId: string;
    readonly requestedVersion: number;
    readonly currentVersion: number;
    readonly status = 410;
    readonly code = "STALE_VK_VERSION";
    constructor(circuitId: string, requestedVersion: number, currentVersion: number);
}
/** Rich on-chain record returned by the additive `get_vk_record` contract fn. */
export interface VkRecord extends CircuitVKResult {
    circuitId: string;
    circuitType: "Vote" | "Comment";
    version: number;
    registeredAt: number;
    ceremonyTranscriptHash?: string;
}
export interface ResolveVkParams {
    daoId?: number;
    circuitId: string;
    circuitType?: "Vote" | "Comment";
    /** Omit to resolve the DAO/circuit's current version. */
    version?: number;
}
export interface ResolvedVk extends VkRecord {
    hash: string;
    currentVersion: number;
    daoId?: number;
    /** "on-chain" | "test-mode-mock" — synthetic keys are always labelled. */
    source: string;
}
declare class CircuitRegistryCache {
    private circuits;
    private lastFetch;
    private ttl;
    private key;
    get(circuitId: string, circuitType: string): CircuitInfo | undefined;
    set(circuitId: string, circuitType: string, info: CircuitInfo): void;
    getAll(circuitType: string): CircuitInfo[];
    /** Drop one version, a whole circuit, or every cached circuit record. */
    invalidate(circuitId?: string, circuitType?: string, _version?: number): void;
}
export declare function getCache(): CircuitRegistryCache;
/**
 * Resolve the current circuit version from the on-chain registry. There is
 * deliberately no mock fallback in production: a registry outage fails closed.
 */
export declare function getCurrentVersion(circuitId: string, circuitType?: "Vote" | "Comment"): Promise<number>;
/**
 * Invalidate cached on-chain VKs after a VkProposal execution. Writes a durable
 * revocation record so replicas that missed the event cannot serve a stale VK.
 */
export declare function invalidateCircuitVkCache(circuitId: string, circuitType: "Vote" | "Comment", version?: number, reason?: string): void;
export declare function isStaleVersion(requested: number, current: number): boolean;
/** Circuit ids this registry knows how to report a version for (ZV-113 / #953). */
export declare const KNOWN_CIRCUIT_IDS: string[];
export interface CircuitMatrixEntry {
    circuitId: string;
    currentVersion: number | null;
    /** [currentVersion, currentVersion - 1], clamped at 1. */
    supportedVersions: number[];
}
/**
 * SDK circuit-compatibility matrix enforcement (ZV-113 / #953).
 *
 * EPIC-004 promises "SDK version N supports circuits version N and N-1",
 * but until this existed there was nothing an SDK could check that
 * promise against at runtime - CIRCUIT_COMPATIBILITY in
 * packages/sdk/src/version.ts was a static, offline table. This returns,
 * for every circuit this registry knows about, its current version and
 * the N/N-1 window a client may still use. Exposed over HTTP by
 * `GET /circuits/compatibility-matrix` (routes/circuits.ts); kept here,
 * dependency-free of stellar.js module globals like the rest of this
 * file (#358), so it is unit-testable the same way as
 * getCurrentVersion/isStaleVersion (see test/di/circuit-registry.test.ts).
 */
export declare function getCompatibilityMatrix(): Promise<CircuitMatrixEntry[]>;
export declare function detectVKMismatch(proposalVersion: number, clientVersion: number): boolean;
export declare function invalidateVersionCache(circuitId?: string): void;
/**
 * Invalidate resolved VK cache entries. With no arguments everything is
 * dropped (rotation safety net); with a scope only matching DAO/circuit/type/
 * version entries are dropped.
 */
export declare function invalidateVkCache(scope?: {
    daoId?: number;
    circuitId?: string;
    circuitType?: string;
    version?: number;
}): void;
/**
 * Central VK resolution used by routes and clients. All consumers get the same
 * `{ vk, hash, version, numPublicSignals, currentVersion }` for a given
 * DAO/circuit/version. Fails closed when the registry is unavailable.
 */
export declare function resolveVk(params: ResolveVkParams): Promise<ResolvedVk>;
/** Read a cached VK from the durable store (never used as authority on miss). */
export declare function getCachedRegistryVK(circuitId: string, circuitType: "Vote" | "Comment", version: number): CircuitVKResult | null;
/**
 * Read the full on-chain VK record. Production fails closed if the registry is
 * not configured or the call fails; test mode returns a labelled mock record.
 */
export declare function getVkRecord(circuitId: string, circuitType: "Vote" | "Comment"): Promise<VkRecord>;
/**
 * Backwards-compatible thin wrapper around the canonical record read.
 * Fail-closed: errors from the registry propagate instead of being swallowed
 * into a synthetic or empty result.
 */
export declare function getVK(circuitId: string, circuitType: "Vote" | "Comment"): Promise<CircuitVKResult | null>;
export declare function getCircuitInfo(circuitId: string, circuitType: "Vote" | "Comment"): Promise<CircuitInfo | null>;
export declare function getDaoMigration(daoId: number): Promise<CircuitStatus["migration"] | null>;
export declare function getDaoCurrentCircuit(daoId: number, circuitType: "Vote" | "Comment"): Promise<string | null>;
export declare function proposeVkUpgrade(args: {
    circuitId: string;
    circuitType: "Vote" | "Comment";
    newVk: CircuitVKResult["vk"];
    newWasmHash: string;
    timelockDuration: number;
    requiredApprovals: number;
    daoId?: number;
    proposer: string;
}): Promise<{
    unsignedXdr: string;
    proposalIdEstimate: number | null;
}>;
export declare function approveVkUpgrade(proposalId: number, approver: string): Promise<{
    unsignedXdr: string;
}>;
export declare function executeVkUpgrade(proposalId: number, executor: string): Promise<{
    unsignedXdr: string;
    proposalId: number;
}>;
export declare function cancelVkUpgrade(proposalId: number, canceller: string): Promise<{
    unsignedXdr: string;
}>;
export declare function getVkProposal(proposalId: number): Promise<{
    id: number;
    circuitId: string;
    circuitType: "Vote" | "Comment";
    proposedBy: string;
    proposedAt: number;
    executeAfter: number;
    requiredApprovals: number;
    approvals: number;
    status: "Pending" | "Approved" | "Executed" | "Cancelled";
    daoId?: number;
} | null>;
export declare function getDaoVkProposal(daoId: number): Promise<{
    id: number;
    circuitId: string;
    circuitType: "Vote" | "Comment";
    proposedBy: string;
    proposedAt: number;
    executeAfter: number;
    requiredApprovals: number;
    approvals: number;
    status: "Pending" | "Approved" | "Executed" | "Cancelled";
} | null>;
export {};
//# sourceMappingURL=circuit-registry.d.ts.map