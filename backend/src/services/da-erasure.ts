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

import crypto from "crypto";

export const DA_NAMESPACE_PREFIX = "zkvote.da.namespace.v1:";
export const DA_SHARE_PREFIX = "zkvote.da.share.v1:";
export const DA_LEAF_PREFIX = "zkvote.da.leaf.v1:";
export const DA_NODE_PREFIX = "zkvote.da.node.v1:";
export const DA_PAD_PREFIX = "zkvote.da.pad.v1:";

export const DATA_SHARDS = 4;
export const PARITY_SHARDS = 2;
export const TOTAL_SHARDS = DATA_SHARDS + PARITY_SHARDS;
export const SHARE_ALIGNMENT = 512;
export const MIN_SHARD_SIZE = SHARE_ALIGNMENT;
export const NAMESPACE_BYTES = 29;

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

// ============================================
// GF(2^8) ARITHMETIC
// ============================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGfTables(): void {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d; // primitive polynomial x^8 + x^4 + x^3 + x^2 + 1
    }
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

/** Multiply two elements in GF(2^8). */
export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** Multiplicative inverse in GF(2^8). */
export function gfInv(a: number): number {
  if (a === 0) {
    throw new Error("Cannot invert zero in GF(2^8)");
  }
  return GF_EXP[255 - GF_LOG[a]];
}

function gfPow(a: number, exponent: number): number {
  let result = 1;
  let base = a;
  let exp = exponent;
  while (exp > 0) {
    if (exp & 1) result = gfMul(result, base);
    base = gfMul(base, base);
    exp >>= 1;
  }
  return result;
}

function vandermondeRow(shardIndex: number): Uint8Array {
  // Evaluate the data polynomial at x = shardIndex + 1 (1..TOTAL_SHARDS).
  const x = shardIndex + 1;
  const row = new Uint8Array(DATA_SHARDS);
  for (let j = 0; j < DATA_SHARDS; j++) {
    row[j] = gfPow(x, j);
  }
  return row;
}

function invertMatrix(matrix: Uint8Array[]): Uint8Array[] {
  const size = matrix.length;
  const aug: Uint8Array[] = matrix.map((row, i) => {
    const copy = new Uint8Array(size * 2);
    copy.set(row, 0);
    copy[size + i] = 1;
    return copy;
  });

  for (let col = 0; col < size; col++) {
    let pivot = col;
    while (pivot < size && aug[pivot][col] === 0) pivot++;
    if (pivot === size) {
      throw new Error("Singular erasure matrix");
    }
    if (pivot !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivot];
      aug[pivot] = tmp;
    }

    const invPivot = gfInv(aug[col][col]);
    for (let c = 0; c < size * 2; c++) {
      aug[col][c] = gfMul(aug[col][c], invPivot);
    }

    for (let r = 0; r < size; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let c = 0; c < size * 2; c++) {
        aug[r][c] ^= gfMul(factor, aug[col][c]);
      }
    }
  }

  return aug.map((row) => row.slice(size));
}

// ============================================
// HASH / NAMESPACE / MERKLE HELPERS
// ============================================

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function sha256Bytes(data: Buffer | string): Buffer {
  return crypto.createHash("sha256").update(data).digest();
}

/**
 * Derive a 29-byte application namespace (58 hex chars) for a content CID.
 * This is not Celestia's namespace encoding and is not wire-compatible.
 */
export function namespaceForCid(cid: string): string {
  const digest = sha256Hex(`${DA_NAMESPACE_PREFIX}${cid}`);
  return digest.slice(0, NAMESPACE_BYTES * 2);
}

export function isValidNamespace(namespace: string): boolean {
  return /^[0-9a-f]{58}$/.test(namespace);
}

export function isValidDataRoot(root: string): boolean {
  return /^[0-9a-f]{64}$/.test(root);
}

function uint32be(value: number): Buffer {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value >>> 0, 0);
  return out;
}

export function shareLeafHash(
  namespace: string,
  index: number,
  data: Buffer,
): Buffer {
  return sha256Bytes(
    Buffer.concat([
      Buffer.from(DA_LEAF_PREFIX),
      Buffer.from(namespace, "utf8"),
      uint32be(index),
      data,
    ]),
  );
}

function padLeafHash(index: number): Buffer {
  return sha256Bytes(
    Buffer.concat([Buffer.from(DA_PAD_PREFIX), uint32be(index)]),
  );
}

function nodeHash(left: Buffer, right: Buffer): Buffer {
  return sha256Bytes(Buffer.concat([Buffer.from(DA_NODE_PREFIX), left, right]));
}

function nextPowerOfTwo(value: number): number {
  let n = 1;
  while (n < value) n <<= 1;
  return n;
}

function buildTreeLevels(leafHashes: Buffer[]): Buffer[][] {
  const width = nextPowerOfTwo(Math.max(leafHashes.length, 1));
  const leaves: Buffer[] = [];
  for (let i = 0; i < width; i++) {
    leaves.push(i < leafHashes.length ? leafHashes[i] : padLeafHash(i));
  }
  const levels: Buffer[][] = [leaves];
  let current = leaves;
  while (current.length > 1) {
    const next: Buffer[] = [];
    for (let i = 0; i < current.length; i += 2) {
      next.push(nodeHash(current[i], current[i + 1]));
    }
    levels.push(next);
    current = next;
  }
  return levels;
}

export function merkleRootFromLeaves(leafHashes: Buffer[]): string {
  const levels = buildTreeLevels(leafHashes);
  return levels[levels.length - 1][0].toString("hex");
}

export function buildShareProof(
  leafHashes: Buffer[],
  index: number,
): ShareProof {
  const levels = buildTreeLevels(leafHashes);
  if (index < 0 || index >= leafHashes.length) {
    throw new Error(`Share index ${index} out of range`);
  }
  const siblings: string[] = [];
  let idx = index;
  for (let level = 0; level < levels.length - 1; level++) {
    const siblingIdx = idx ^ 1;
    siblings.push(levels[level][siblingIdx].toString("hex"));
    idx >>= 1;
  }
  return {
    index,
    siblings,
    root: levels[levels.length - 1][0].toString("hex"),
  };
}

export function verifyShareProof(
  namespace: string,
  index: number,
  data: Buffer,
  siblings: string[],
  expectedRoot: string,
): boolean {
  if (!isValidNamespace(namespace) || !isValidDataRoot(expectedRoot)) {
    return false;
  }
  if (!Number.isInteger(index) || index < 0 || index >= TOTAL_SHARDS) {
    return false;
  }
  if (!Array.isArray(siblings)) return false;
  if (siblings.length !== 3) return false;

  let current = shareLeafHash(namespace, index, data);
  let idx = index;
  for (const siblingHex of siblings) {
    if (typeof siblingHex !== "string" || !/^[0-9a-f]{64}$/.test(siblingHex)) {
      return false;
    }
    const sibling = Buffer.from(siblingHex, "hex");
    current =
      idx % 2 === 0 ? nodeHash(current, sibling) : nodeHash(sibling, current);
    idx = Math.floor(idx / 2);
  }
  return current.toString("hex") === expectedRoot;
}

// ============================================
// ENCODE / RECONSTRUCT
// ============================================

function paddedShardSize(contentLength: number): number {
  const minForData = Math.max(
    MIN_SHARD_SIZE,
    Math.ceil(Math.max(contentLength, 1) / DATA_SHARDS),
  );
  return Math.ceil(minForData / SHARE_ALIGNMENT) * SHARE_ALIGNMENT;
}

function computeEncodingMatrix(): Uint8Array[] {
  const rows: Uint8Array[] = [];
  for (let r = 0; r < TOTAL_SHARDS; r++) {
    rows.push(vandermondeRow(r));
  }
  return rows;
}

const ENCODING_MATRIX = computeEncodingMatrix();

/**
 * Encode content into a fixed number of Reed-Solomon shares and compute
 * the Merkle data root over all shares.
 */
export function encodeBlob(content: Buffer, namespace?: string): EncodedBlob {
  if (!Buffer.isBuffer(content)) {
    throw new TypeError("encodeBlob requires a Buffer");
  }
  const contentHash = sha256Hex(content);
  const resolvedNamespace = namespace ?? namespaceForCid(contentHash);
  if (!isValidNamespace(resolvedNamespace)) {
    throw new Error("Invalid DA namespace");
  }

  const shardSize = paddedShardSize(content.length);
  const dataShards: Buffer[] = [];
  for (let i = 0; i < DATA_SHARDS; i++) {
    const shard = Buffer.alloc(shardSize);
    const start = i * shardSize;
    if (start < content.length) {
      content.copy(
        shard,
        0,
        start,
        Math.min(start + shardSize, content.length),
      );
    }
    dataShards.push(shard);
  }

  const shares: Buffer[] = Array.from({ length: TOTAL_SHARDS }, () =>
    Buffer.alloc(shardSize),
  );

  for (let r = 0; r < TOTAL_SHARDS; r++) {
    const row = ENCODING_MATRIX[r];
    const out = shares[r];
    for (let j = 0; j < DATA_SHARDS; j++) {
      const coeff = row[j];
      if (coeff === 0) continue;
      const data = dataShards[j];
      if (coeff === 1) {
        for (let b = 0; b < shardSize; b++) {
          out[b] ^= data[b];
        }
      } else {
        for (let b = 0; b < shardSize; b++) {
          out[b] ^= gfMul(coeff, data[b]);
        }
      }
    }
  }

  const leafHashes = shares.map((data, i) =>
    shareLeafHash(resolvedNamespace, i, data),
  );

  return {
    namespace: resolvedNamespace,
    daRoot: merkleRootFromLeaves(leafHashes),
    contentHash,
    size: content.length,
    shardSize,
    shares,
    leafHashes: leafHashes.map((hash) => hash.toString("hex")),
  };
}

/**
 * Reconstruct original content from any >= DATA_SHARDS valid shares.
 */
export function reconstructBlob(
  shares: ShareInput[],
  contentLength: number,
): Buffer {
  const byIndex = new Map<number, Buffer>();
  for (const share of shares) {
    if (!Number.isInteger(share.index)) continue;
    if (share.index < 0 || share.index >= TOTAL_SHARDS) continue;
    if (!byIndex.has(share.index)) {
      byIndex.set(share.index, share.data);
    }
  }
  if (byIndex.size < DATA_SHARDS) {
    throw new Error(
      `Insufficient shares: need ${DATA_SHARDS}, got ${byIndex.size}`,
    );
  }

  const selected = [...byIndex.entries()]
    .sort((a, b) => a[0] - b[0])
    .slice(0, DATA_SHARDS);
  const shardSize = selected[0][1].length;
  for (const [, data] of selected) {
    if (data.length !== shardSize) {
      throw new Error("Inconsistent share lengths");
    }
  }

  const matrix = selected.map(([index]) => vandermondeRow(index));
  const inverse = invertMatrix(matrix);

  const dataShards: Buffer[] = Array.from({ length: DATA_SHARDS }, () =>
    Buffer.alloc(shardSize),
  );
  for (let j = 0; j < DATA_SHARDS; j++) {
    const out = dataShards[j];
    for (let p = 0; p < DATA_SHARDS; p++) {
      const coeff = inverse[j][p];
      if (coeff === 0) continue;
      const input = selected[p][1];
      if (coeff === 1) {
        for (let b = 0; b < shardSize; b++) {
          out[b] ^= input[b];
        }
      } else {
        for (let b = 0; b < shardSize; b++) {
          out[b] ^= gfMul(coeff, input[b]);
        }
      }
    }
  }

  const full = Buffer.concat(dataShards);
  if (contentLength < 0 || contentLength > full.length) {
    throw new Error("Invalid content length for reconstructed blob");
  }
  return full.subarray(0, contentLength);
}

export function serializeSharePayload(payload: {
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
} {
  return {
    index: payload.index,
    data: Buffer.isBuffer(payload.data)
      ? payload.data.toString("hex")
      : payload.data,
    proof: payload.proof ?? [],
    ...(payload.namespace ? { namespace: payload.namespace } : {}),
    ...(payload.root ? { root: payload.root } : {}),
  };
}
