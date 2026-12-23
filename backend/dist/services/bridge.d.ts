/**
 * Bridge Relay Service
 *
 * Watches EVM bridge contract for VoteForwarded events and
 * relays votes to the Soroban bridge contract.
 */
import * as StellarSdk from "@stellar/stellar-sdk";
import type { LoggerPort, RpcServerPort } from "./interfaces.js";
import { BridgeRelayStore, type EvmRpc, type RelayCycleResult, type RelayRecord } from "./bridge-evm.js";
/**
 * Dependencies injected via `initBridgeRelay` (#358) so this module never
 * imports the `stellar.js`/`config.js`/`logger.js` module singletons directly.
 */
export interface BridgeDeps {
    /** Active RPC server (pool-backed proxy in production). */
    server: RpcServerPort;
    /** Relayer keypair used to sign relay transactions. */
    relayerKeypair: {
        publicKey(): string;
    } & Partial<StellarSdk.Keypair>;
    /** Config: relayer test mode (relay short-circuits as failed). */
    testMode: boolean;
    /** Config: Soroban bridge contract id (C...). */
    bridgeContractId?: string;
    /** Config: Stellar network passphrase. */
    networkPassphrase: string;
    /** Run `fn` with a timeout, labelled for logs/metrics. */
    callWithTimeout<T>(fn: () => Promise<T>, label: string): Promise<T>;
    /** Serialize transaction submissions against the relayer account. */
    withSequenceLock<T>(fn: () => Promise<T>): Promise<T>;
    /** Simulate a transaction with retry/backoff. */
    simulateWithBackoff<T>(fn: () => Promise<T>, attempts?: number): Promise<T>;
    /** Wait for an on-chain transaction to settle. */
    waitForTransaction(hash: string, timeoutSeconds?: number): Promise<{
        status: string;
    }>;
    /** Convert a U256 hex string into an ScVal argument. */
    u256ToScVal(hexString: string): StellarSdk.xdr.ScVal;
    /** Structured logger (called as `deps.log(level, event, meta)`). */
    log: LoggerPort["log"];
    /**
     * EVM side (#887): Bridge.sol's JSON-RPC endpoint and address. Without it
     * the relay loop has nothing to watch and does not run.
     */
    evm?: {
        rpc: EvmRpc;
        contractAddress: string;
        confirmations: number;
        startBlock: number;
        maxBlockRange: number;
        maxAttempts: number;
        store?: BridgeRelayStore;
    };
}
/** Explicitly wire the bridge relay service (composition root only). */
export declare function initBridgeRelay(d: BridgeDeps): void;
export interface EVMVoteEvent {
    /** u64 on Soroban; decimal string when it comes from an EVM uint256. */
    daoId: number | string;
    proposalId: number | string;
    nullifier: string;
    voteChoice: number;
    voteRoot: string;
    txHash: string;
    blockNumber: number;
}
export interface RelayResult {
    success: boolean;
    stellarTxHash?: string;
    error?: string;
}
/**
 * Reads the finalized VoteForwarded events after the relayer's checkpoint,
 * without advancing it (the relay cycle owns the checkpoint). Returns an
 * empty list when the EVM side is not configured.
 */
export declare function pollEVMEvents(): Promise<EVMVoteEvent[]>;
/**
 * Relay a single vote from EVM to Soroban
 */
export declare function relayVote(event: EVMVoteEvent): Promise<RelayResult>;
/**
 * One relay pass (#887): reorg check, scan of finalized blocks, then a
 * Soroban `relay_vote` per pending vote, with status tracked per vote.
 * Returns null when the EVM side is not configured or a pass is running.
 */
export declare function processEvents(): Promise<RelayCycleResult | null>;
/** Relay state for the status route. */
export declare function getRelayStatus(): {
    configured: false;
    contractAddress?: undefined;
    confirmations?: undefined;
    checkpoint?: undefined;
    votes?: undefined;
} | {
    configured: true;
    contractAddress: string;
    confirmations: number;
    checkpoint: {
        blockNumber: number;
        blockHash: string;
    } | null;
    votes: Record<import("./bridge-evm.js").RelayStatus, number>;
};
/** Status of one forwarded vote, or null when the relayer has not seen it. */
export declare function getRelayedVote(daoId: string, proposalId: string, nullifier: string): RelayRecord | null;
/**
 * Start the relay service
 */
export declare function startRelay(intervalMs?: number): void;
/**
 * Stop the relay service
 */
export declare function stopRelay(): void;
//# sourceMappingURL=bridge.d.ts.map