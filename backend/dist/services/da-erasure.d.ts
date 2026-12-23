/**
 * Experimental application-specific data-availability primitives.
 *
 * This module implements the deterministic pieces shared by the DA
 * encoder, proof checker, and local DA store:
 *
 *   - 29-byte application namespace identifiers derived from CIDs
 *   - Reed-Solomon erasure coding over GF(2^8) (k=4 data, m=2 parity)
 *   - 512-byte aligned shares
 *   - a SHA-256 Merkle tree over share leaves (an application data root)
 *   - inclusion proofs for individual shares
 *
 * The encoding is deliberately dependency-free so the same implementation
 * can run in the backend and tests without
 * pulling a native Reed-Solomon module.
 */
export declare const DA_NAMESPACE_PREFIX = "zkvote.da.namespace.v1:";
export declare const DA_SHARE_PREFIX = "zkvote.da.share.v1:";
export declare const DA_LEAF_PREFIX = "zkvote.da.leaf.v1:";
export declare const DA_NODE_PREFIX = "zkvote.da.node.v1:";
export declare const DA_PAD_PREFIX = "zkvote.da.pad.v1:";
export declare const DATA_SHARDS = 4;
export declare const PARITY_SHARDS = 2;
export declare const TOTAL_SHARDS: number;
export declare const SHARE_ALIGNMENT = 512;
export declare const MIN_SHARD_SIZE = 512;
export declare const NAMESPACE_BYTES = 29;
export interface ShareProof {
    index: number;
    siblings: string[];
    root: string;
}
export interface EncodedBlob {
    namespace: string;
    daRoot: string;
    contentHash: string;
    size: number;
    shardSize: number;
    shares: Buffer[];
    leafHashes: string[];
}
export interface ShareInput {
    index: number;
    data: Buffer;
}
/** Multiply two elements in GF(2^8). */
export declare function gfMul(a: number, b: number): number;
/** Multiplicative inverse in GF(2^8). */
export declare function gfInv(a: number): number;
export declare function sha256Hex(data: Buffer | string): string;
export declare function sha256Bytes(data: Buffer | string): Buffer;
/**
 * Derive a 29-byte application namespace (58 hex chars) for a content CID.
 * This is not Celestia's namespace encoding and is not wire-compatible.
 */
export declare function namespaceForCid(cid: string): string;
export declare function isValidNamespace(namespace: string): boolean;
export declare function isValidDataRoot(root: string): boolean;
export declare function shareLeafHash(namespace: string, index: number, data: Buffer): Buffer;
export declare function merkleRootFromLeaves(leafHashes: Buffer[]): string;
export declare function buildShareProof(leafHashes: Buffer[], index: number): ShareProof;
export declare function verifyShareProof(namespace: string, index: number, data: Buffer, siblings: string[], expectedRoot: string): boolean;
/**
 * Encode content into a fixed number of Reed-Solomon shares and compute
 * the Merkle data root over all shares.
 */
export declare function encodeBlob(content: Buffer, namespace?: string): EncodedBlob;
/**
 * Reconstruct original content from any >= DATA_SHARDS valid shares.
 */
export declare function reconstructBlob(shares: ShareInput[], contentLength: number): Buffer;
export declare function serializeSharePayload(payload: {
    index: number;
    data: Buffer | string;
    proof?: string[];
    namespace?: string;
    root?: string;
}): {
    index: number;
    data: string;
    proof: string[];
    namespace?: string;
    root?: string;
};
//# sourceMappingURL=da-erasure.d.ts.map