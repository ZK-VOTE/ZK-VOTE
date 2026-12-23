/**
 * Exclusion Proof Verification Service
 *
 * Verifies zero-knowledge exclusion proofs to enforce that revoked members
 * cannot vote in future proposals. Coordinates with the membership tree contract
 * to check revocation status.
 */
import type { Database as DatabaseType } from "better-sqlite3";
export declare function initExclusionProof(deps: {
    getDb: () => DatabaseType;
    log: (...args: any[]) => void;
}): void;
/** Base shape of a Groth16 proof with arbitrary public inputs. */
export interface Proof {
    proof: {
        a: string;
        b: string;
        c: string;
    };
    publicInputs: Record<string, unknown>;
}
export interface Proof {
    pi_a: string[];
    pi_b: string[][];
    pi_c: string[];
    protocol?: string;
    curve?: string;
}
export interface ExclusionProof extends Proof {
    publicInputs: {
        historicalRoot: string;
        currentRoot: string;
        daoId: bigint;
        leafIndex: number;
        commitment: string;
    };
}
export interface RevocationStatus {
    isRevoked: boolean;
    revokedAt?: number;
    reinstatedAt?: number;
    commitment: string;
}
/**
 * Maximum index addressable by the 18-level membership tree used by the
 * current voting circuits (2^18 leaves). Larger deployments require an
 * explicitly versioned exclusion circuit, verification key and tree depth.
 * This is an input-safety limit, NOT a measured proving-performance threshold.
 */
export declare const MAX_EXCLUSION_REGISTRY_LEAVES: number;
export declare function verifyExclusionProof(proof: ExclusionProof, _treeContractId: string, 
/** Merkle depth for the exclusion circuit; 0 means the default depth (18). */
circuitDepth?: number): Promise<{
    valid: boolean;
    reason?: string;
}>;
export declare function recordRevocation(commitment: string, daoId: number, timestamp: number): Promise<void>;
/** One atomic (epoch, root, witness) bundle served to a prover. */
export interface EpochWitnessBundle {
    daoId: number;
    epoch: number;
    root: string;
    advancedAt: number;
    commitment: string;
    pathElements: string[];
    pathIndices: number[];
    fetchedAtLedger: number;
}
/**
 * Minimal chain surface used to build an epoch witness. Injected so the
 * TOCTOU-safe read can be unit-tested and so the relayer can point at either
 * Soroban RPC or a cache.
 */
export interface EpochWitnessSource {
    getLatestLedger(): Promise<number>;
    getEpochInfo(daoId: number): Promise<{
        epoch: number;
        root: string;
        advancedAt: number;
    }>;
    getMerklePath(params: {
        daoId: number;
        commitment: string;
        root: string;
    }): Promise<{
        pathElements: string[];
        pathIndices: number[];
    }>;
}
export declare class EpochWitnessChangedError extends Error {
    constructor(message?: string);
}
/**
 * Fetch (epoch, root, witness) atomically with respect to epoch rotation.
 *
 * A naive "read root -> read witness -> submit" sequence has a TOCTOU window:
 * the registry can advance between the witness read and submission, letting a
 * revoked member submit a proof anchored at the old epoch. We:
 *   - read epoch/root before and after generating the path,
 *   - require the same epoch, root and ledger snapshot,
 *   - retry a bounded number of times.
 *
 * The voting contract repeats the epoch/root check on-chain; this is the
 * off-chain half of the invariant.
 */
export declare function fetchAtomicEpochWitness(source: EpochWitnessSource, params: {
    daoId: number;
    commitment: string;
    /** Pin a specific epoch; defaults to the current one. */
    epoch?: number;
    maxAttempts?: number;
}): Promise<EpochWitnessBundle>;
/**
 * True when a witness is still acceptable under the on-chain grace window.
 * Mirrors `EPOCH_GRACE_SECS` in `contracts/voting/src/lib.rs`.
 */
export declare function isEpochWithinGrace(bundle: Pick<EpochWitnessBundle, "epoch" | "advancedAt">, currentEpoch: number, currentEpochAdvancedAt: number, nowSeconds: number, graceSeconds?: number): boolean;
export declare function recordReinstatement(commitment: string, daoId: number, timestamp: number): Promise<void>;
//# sourceMappingURL=exclusion-proof.d.ts.map