/**
 * Experimental local DA proof checker (not a Celestia light client).
 *
 * It samples random shares, verifies application-specific Merkle inclusion
 * proofs against the supplied root, and reconstructs the blob from at least k
 * shares before comparing the content hash. A caller must obtain the root from
 * Soroban; this module does not validate Celestia headers, NMT proofs, or global
 * network availability.
 */
export interface ShareResponse {
    index: number;
    data: Buffer;
    proof: string[];
    namespace?: string;
    root?: string;
}
export type ShareFetcher = (root: string, index: number, namespace: string) => Promise<ShareResponse | null>;
export interface DaLightClientOptions {
    shareFetcher: ShareFetcher;
    /** Number of random shares to sample (default 6, minimum 4). */
    sampleCount?: number;
    /** Minimum number of valid shares required before accepting (default 4). */
    minValidShares?: number;
    /** Per-share fetch timeout in milliseconds. */
    requestTimeoutMs?: number;
    /** Injectable random index source for deterministic tests. */
    randomIndex?: (maxExclusive: number) => number;
}
export interface DaVerificationRequest {
    root: string;
    namespace: string;
    contentHash: string;
    size: number;
    sampleCount?: number;
}
export interface DaVerificationResult {
    available: boolean;
    verified: boolean;
    root: string;
    namespace: string;
    sampledIndices: number[];
    validSamples: number;
    missingSamples: number;
    invalidSamples: number;
    reconstructedHash?: string;
    error?: string;
    durationMs: number;
}
export declare class DaLightClient {
    private readonly shareFetcher;
    private readonly sampleCount;
    private readonly minValidShares;
    private readonly requestTimeoutMs;
    private readonly randomIndex;
    constructor(options: DaLightClientOptions);
    /**
     * Sample shares from the DA network and verify inclusion proofs.
     */
    private fetchValidShares;
    /**
     * Verify that a blob is available by random sampling + reconstruction +
     * content hash comparison. Never consults Pinata/IPFS gateways.
     */
    verifyAvailability(request: DaVerificationRequest): Promise<DaVerificationResult>;
}
/**
 * Convenience wrapper for callers that only need a boolean availability
 * gate. Errors fail closed.
 */
export declare function sampleAndVerify(options: DaLightClientOptions, request: DaVerificationRequest): Promise<DaVerificationResult>;
//# sourceMappingURL=da-light-client.d.ts.map