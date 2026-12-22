/**
 * Experimental local DA proof checker (not a Celestia light client).
 *
 * It samples random shares, verifies application-specific Merkle inclusion
 * proofs against the supplied root, and reconstructs the blob from at least k
 * shares before comparing the content hash. A caller must obtain the root from
 * Soroban; this module does not validate Celestia headers, NMT proofs, or global
 * network availability.
 */

import crypto from "crypto";
import {
  DATA_SHARDS,
  TOTAL_SHARDS,
  reconstructBlob,
  sha256Hex,
  verifyShareProof,
  isValidNamespace,
  isValidDataRoot,
  type ShareInput,
} from "./da-erasure.js";

export interface ShareResponse {
  index: number;
  data: Buffer;
  proof: string[];
  namespace?: string;
  root?: string;
}

export type ShareFetcher = (
  root: string,
  index: number,
  namespace: string,
) => Promise<ShareResponse | null>;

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

function defaultRandomIndex(maxExclusive: number): number {
  return crypto.randomInt(0, maxExclusive);
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T | null> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(1, timeoutMs));
    // Do not keep the event loop alive solely because of a sampling timeout.
    if (typeof timer.unref === "function") timer.unref();
  });
  return Promise.race([promise.catch(() => null), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  }) as Promise<T | null>;
}

function sampleIndices(
  count: number,
  randomIndex: (maxExclusive: number) => number,
): number[] {
  const capped = Math.max(1, Math.min(count, TOTAL_SHARDS));
  const pool = Array.from({ length: TOTAL_SHARDS }, (_, i) => i);
  const selected: number[] = [];
  for (let i = 0; i < capped; i++) {
    const raw = randomIndex(pool.length);
    const safe = Number.isFinite(raw)
      ? Math.abs(Math.trunc(raw)) % pool.length
      : 0;
    const [picked] = pool.splice(safe, 1);
    selected.push(picked);
  }
  return selected.sort((a, b) => a - b);
}

export class DaLightClient {
  private readonly shareFetcher: ShareFetcher;
  private readonly sampleCount: number;
  private readonly minValidShares: number;
  private readonly requestTimeoutMs: number;
  private readonly randomIndex: (maxExclusive: number) => number;

  constructor(options: DaLightClientOptions) {
    if (!options || typeof options.shareFetcher !== "function") {
      throw new Error("DaLightClient requires a shareFetcher");
    }
    this.shareFetcher = options.shareFetcher;
    this.sampleCount = Math.max(
      DATA_SHARDS,
      Math.min(options.sampleCount ?? TOTAL_SHARDS, TOTAL_SHARDS),
    );
    this.minValidShares = Math.max(
      DATA_SHARDS,
      Math.min(options.minValidShares ?? DATA_SHARDS, this.sampleCount),
    );
    this.requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
    this.randomIndex = options.randomIndex ?? defaultRandomIndex;
  }

  /**
   * Sample shares from the DA network and verify inclusion proofs.
   */
  private async fetchValidShares(
    root: string,
    namespace: string,
    indices: number[],
  ): Promise<{
    valid: ShareResponse[];
    missing: number[];
    invalid: number[];
  }> {
    const results = await Promise.all(
      indices.map(async (index) => {
        const fetched = await withTimeout(
          this.shareFetcher(root, index, namespace),
          this.requestTimeoutMs,
        );
        if (!fetched) {
          return { index, status: "missing" as const };
        }
        try {
          if (fetched.index !== index) {
            return { index, status: "invalid" as const };
          }
          let data: Buffer;
          if (Buffer.isBuffer(fetched.data)) {
            data = fetched.data;
          } else if (typeof fetched.data === "string") {
            data = Buffer.from(fetched.data, "hex");
          } else {
            return { index, status: "invalid" as const };
          }
          if (
            fetched.namespace !== undefined &&
            fetched.namespace !== namespace
          ) {
            return { index, status: "invalid" as const };
          }
          if (
            fetched.root !== undefined &&
            fetched.root.toLowerCase() !== root.toLowerCase()
          ) {
            return { index, status: "invalid" as const };
          }
          if (
            !verifyShareProof(namespace, index, data, fetched.proof ?? [], root)
          ) {
            return { index, status: "invalid" as const };
          }
          return {
            index,
            status: "valid" as const,
            share: { index, data, proof: fetched.proof ?? [], namespace, root },
          };
        } catch {
          return { index, status: "invalid" as const };
        }
      }),
    );

    const valid: ShareResponse[] = [];
    const missing: number[] = [];
    const invalid: number[] = [];
    for (const result of results) {
      if (result.status === "valid") valid.push(result.share);
      else if (result.status === "missing") missing.push(result.index);
      else invalid.push(result.index);
    }
    return { valid, missing, invalid };
  }

  /**
   * Verify that a blob is available by random sampling + reconstruction +
   * content hash comparison. Never consults Pinata/IPFS gateways.
   */
  async verifyAvailability(
    request: DaVerificationRequest,
  ): Promise<DaVerificationResult> {
    const started = Date.now();
    const base = {
      root: request.root ?? "",
      namespace: request.namespace ?? "",
      sampledIndices: [] as number[],
      validSamples: 0,
      missingSamples: 0,
      invalidSamples: 0,
    };

    if (!isValidDataRoot(request.root)) {
      return {
        ...base,
        available: false,
        verified: false,
        error: "Invalid DA root",
        durationMs: Date.now() - started,
      };
    }
    if (!isValidNamespace(request.namespace)) {
      return {
        ...base,
        available: false,
        verified: false,
        error: "Invalid DA namespace",
        durationMs: Date.now() - started,
      };
    }
    if (!/^[0-9a-f]{64}$/.test(request.contentHash ?? "")) {
      return {
        ...base,
        available: false,
        verified: false,
        error: "Invalid content hash",
        durationMs: Date.now() - started,
      };
    }
    if (
      !Number.isInteger(request.size) ||
      request.size < 1 ||
      request.size > 102_400
    ) {
      return {
        ...base,
        available: false,
        verified: false,
        error: "Invalid content length",
        durationMs: Date.now() - started,
      };
    }

    const indices = sampleIndices(
      Math.max(DATA_SHARDS, request.sampleCount ?? this.sampleCount),
      this.randomIndex,
    );
    const { valid, missing, invalid } = await this.fetchValidShares(
      request.root,
      request.namespace,
      indices,
    );

    const rejected: DaVerificationResult = {
      ...base,
      sampledIndices: indices,
      validSamples: valid.length,
      missingSamples: missing.length,
      invalidSamples: invalid.length,
      available: false,
      verified: false,
      durationMs: Date.now() - started,
    };

    if (invalid.length > 0) {
      return { ...rejected, error: "Invalid share proof" };
    }
    if (valid.length < this.minValidShares || valid.length < DATA_SHARDS) {
      return {
        ...rejected,
        error: `Insufficient samples: ${valid.length}/${indices.length} valid, need ${Math.max(this.minValidShares, DATA_SHARDS)}`,
      };
    }

    try {
      const shareInputs: ShareInput[] = valid.map((share) => ({
        index: share.index,
        data: share.data,
      }));
      const reconstructed = reconstructBlob(shareInputs, request.size);
      const reconstructedHash = sha256Hex(reconstructed);
      if (reconstructedHash !== request.contentHash) {
        return {
          ...rejected,
          sampledIndices: indices,
          validSamples: valid.length,
          reconstructedHash,
          available: true,
          verified: false,
          error: "Content hash mismatch after reconstruction",
        };
      }
      return {
        ...rejected,
        sampledIndices: indices,
        validSamples: valid.length,
        reconstructedHash,
        available: true,
        verified: true,
        durationMs: Date.now() - started,
      };
    } catch (err) {
      return {
        ...rejected,
        sampledIndices: indices,
        validSamples: valid.length,
        error: `Reconstruction failed: ${(err as Error).message}`,
      };
    }
  }
}

/**
 * Convenience wrapper for callers that only need a boolean availability
 * gate. Errors fail closed.
 */
export async function sampleAndVerify(
  options: DaLightClientOptions,
  request: DaVerificationRequest,
): Promise<DaVerificationResult> {
  const client = new DaLightClient(options);
  return client.verifyAvailability(request);
}
