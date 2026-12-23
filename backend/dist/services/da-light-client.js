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
import { DATA_SHARDS, TOTAL_SHARDS, reconstructBlob, sha256Hex, verifyShareProof, isValidNamespace, isValidDataRoot, } from "./da-erasure.js";
function defaultRandomIndex(maxExclusive) {
    return crypto.randomInt(0, maxExclusive);
}
function withTimeout(promise, timeoutMs) {
    let timer;
    const timeout = new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), Math.max(1, timeoutMs));
        // Do not keep the event loop alive solely because of a sampling timeout.
        if (typeof timer.unref === "function")
            timer.unref();
    });
    return Promise.race([promise.catch(() => null), timeout]).finally(() => {
        if (timer)
            clearTimeout(timer);
    });
}
function sampleIndices(count, randomIndex) {
    const capped = Math.max(1, Math.min(count, TOTAL_SHARDS));
    const pool = Array.from({ length: TOTAL_SHARDS }, (_, i) => i);
    const selected = [];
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
    shareFetcher;
    sampleCount;
    minValidShares;
    requestTimeoutMs;
    randomIndex;
    constructor(options) {
        if (!options || typeof options.shareFetcher !== "function") {
            throw new Error("DaLightClient requires a shareFetcher");
        }
        this.shareFetcher = options.shareFetcher;
        this.sampleCount = Math.max(DATA_SHARDS, Math.min(options.sampleCount ?? TOTAL_SHARDS, TOTAL_SHARDS));
        this.minValidShares = Math.max(DATA_SHARDS, Math.min(options.minValidShares ?? DATA_SHARDS, this.sampleCount));
        this.requestTimeoutMs = options.requestTimeoutMs ?? 5_000;
        this.randomIndex = options.randomIndex ?? defaultRandomIndex;
    }
    /**
     * Sample shares from the DA network and verify inclusion proofs.
     */
    async fetchValidShares(root, namespace, indices) {
        const results = await Promise.all(indices.map(async (index) => {
            const fetched = await withTimeout(this.shareFetcher(root, index, namespace), this.requestTimeoutMs);
            if (!fetched) {
                return { index, status: "missing" };
            }
            try {
                if (fetched.index !== index) {
                    return { index, status: "invalid" };
                }
                let data;
                if (Buffer.isBuffer(fetched.data)) {
                    data = fetched.data;
                }
                else if (typeof fetched.data === "string") {
                    data = Buffer.from(fetched.data, "hex");
                }
                else {
                    return { index, status: "invalid" };
                }
                if (fetched.namespace !== undefined &&
                    fetched.namespace !== namespace) {
                    return { index, status: "invalid" };
                }
                if (fetched.root !== undefined &&
                    fetched.root.toLowerCase() !== root.toLowerCase()) {
                    return { index, status: "invalid" };
                }
                if (!verifyShareProof(namespace, index, data, fetched.proof ?? [], root)) {
                    return { index, status: "invalid" };
                }
                return {
                    index,
                    status: "valid",
                    share: { index, data, proof: fetched.proof ?? [], namespace, root },
                };
            }
            catch {
                return { index, status: "invalid" };
            }
        }));
        const valid = [];
        const missing = [];
        const invalid = [];
        for (const result of results) {
            if (result.status === "valid")
                valid.push(result.share);
            else if (result.status === "missing")
                missing.push(result.index);
            else
                invalid.push(result.index);
        }
        return { valid, missing, invalid };
    }
    /**
     * Verify that a blob is available by random sampling + reconstruction +
     * content hash comparison. Never consults Pinata/IPFS gateways.
     */
    async verifyAvailability(request) {
        const started = Date.now();
        const base = {
            root: request.root ?? "",
            namespace: request.namespace ?? "",
            sampledIndices: [],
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
        if (!Number.isInteger(request.size) ||
            request.size < 1 ||
            request.size > 102_400) {
            return {
                ...base,
                available: false,
                verified: false,
                error: "Invalid content length",
                durationMs: Date.now() - started,
            };
        }
        const indices = sampleIndices(Math.max(DATA_SHARDS, request.sampleCount ?? this.sampleCount), this.randomIndex);
        const { valid, missing, invalid } = await this.fetchValidShares(request.root, request.namespace, indices);
        const rejected = {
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
            const shareInputs = valid.map((share) => ({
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
        }
        catch (err) {
            return {
                ...rejected,
                sampledIndices: indices,
                validSamples: valid.length,
                error: `Reconstruction failed: ${err.message}`,
            };
        }
    }
}
/**
 * Convenience wrapper for callers that only need a boolean availability
 * gate. Errors fail closed.
 */
export async function sampleAndVerify(options, request) {
    const client = new DaLightClient(options);
    return client.verifyAvailability(request);
}
//# sourceMappingURL=da-light-client.js.map