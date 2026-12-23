// @ts-nocheck
import crypto from "crypto";
import * as StellarSdk from "@stellar/stellar-sdk";
import { config } from "../config.js";
import { getDb } from "./db.js";
import { ensureDurableSchema } from "./durable-schema.js";
import { circuitRegistryOperationsTotal } from "./metrics.js";
/** Raised when the on-chain registry is unavailable in production mode. */
export class CircuitRegistryUnavailableError extends Error {
    constructor(reason) {
        super(`circuit registry unavailable: ${reason}`);
        this.name = "CircuitRegistryUnavailableError";
    }
}
let deps = null;
/**
 * Explicitly wire the circuit-registry service's dependencies. Must be called
 * once at startup by the composition root before any request reaches the
 * /circuits routes.
 */
export function initCircuitRegistry(d) {
    deps = {
        ...d,
        testMode: d.testMode ?? process.env.RELAYER_TEST_MODE === "true",
    };
}
function getDeps() {
    if (!deps) {
        throw new Error("circuit-registry: initCircuitRegistry() must be called before use");
    }
    return deps;
}
/** Thrown when the registry cannot be read. Always fail closed. */
export class CircuitRegistryUnavailableError extends Error {
    status = 503;
    code = "CIRCUIT_REGISTRY_UNAVAILABLE";
    constructor(message) {
        super(message);
        this.name = "CircuitRegistryUnavailableError";
    }
}
/** Thrown when a client asks for a VK version that has been rotated out. */
export class StaleVkError extends Error {
    circuitId;
    requestedVersion;
    currentVersion;
    status = 410;
    code = "STALE_VK_VERSION";
    constructor(circuitId, requestedVersion, currentVersion) {
        super(`Stale VK: ${circuitId} v${requestedVersion} is no longer current (current v${currentVersion})`);
        this.circuitId = circuitId;
        this.requestedVersion = requestedVersion;
        this.currentVersion = currentVersion;
        this.name = "StaleVkError";
    }
}
class CircuitRegistryCache {
    circuits = new Map();
    lastFetch = 0;
    ttl = 60_000;
    key(circuitId, circuitType) {
        return `${circuitType}:${circuitId}`;
    }
    get(circuitId, circuitType) {
        const entry = this.circuits.get(this.key(circuitId, circuitType));
        if (!entry)
            return undefined;
        if (Date.now() - this.lastFetch > this.ttl)
            return undefined;
        return entry;
    }
    set(circuitId, circuitType, info) {
        this.circuits.set(this.key(circuitId, circuitType), info);
        this.lastFetch = Date.now();
    }
    getAll(circuitType) {
        const result = [];
        for (const [key, info] of this.circuits) {
            if (key.startsWith(`${circuitType}:`)) {
                result.push(info);
            }
        }
        return result;
    }
    /** Drop one version, a whole circuit, or every cached circuit record. */
    invalidate(circuitId, circuitType, _version) {
        if (!circuitId) {
            this.circuits.clear();
            this.lastFetch = 0;
            return;
        }
        for (const key of Array.from(this.circuits.keys())) {
            if (key === `${circuitType ?? "Vote"}:${circuitId}` || key.endsWith(`:${circuitId}`)) {
                this.circuits.delete(key);
            }
        }
    }
}
const cache = new CircuitRegistryCache();
// Version tracking + centralized, fail-closed VK resolution (ZK-013).
const versionCache = new Map();
const VERSION_TTL_MS = 60_000;
/**
 * Resolved VK cache. Entries are keyed by DAO + circuit + circuit type +
 * version so a rotation for one DAO can never leak a stale key into another.
 */
const resolvedVkCache = new Map();
function versionKey(circuitId, circuitType) {
    return `${circuitId}:${circuitType}`;
}
function resolvedKey(params) {
    return `${params.daoId ?? "*"}:${params.circuitId}:${params.circuitType ?? "Vote"}:${params.version}`;
}
export function getCache() {
    return cache;
}
/**
 * Resolve the current circuit version from the on-chain registry. There is
 * deliberately no mock fallback in production: a registry outage fails closed.
 */
export async function getCurrentVersion(circuitId, circuitType = "Vote") {
    const key = versionKey(circuitId, circuitType);
    const cached = versionCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < VERSION_TTL_MS) {
        return cached.version;
    }
    const args = [
        StellarSdk.nativeToScVal(circuitId, { type: "string" }),
        StellarSdk.nativeToScVal("Vote", { type: "symbol" }),
    ];
    const response = await simulateContractCall("get_circuit_version", args);
    if (!response?.result) {
        circuitRegistryOperationsTotal.inc({ operation: "get_current_version", result: "unavailable" });
        if (config.circuitRegistryAllowMock && config.testMode)
            return null;
        throw new CircuitRegistryUnavailableError(`get_circuit_version(${circuitId}) returned no simulation result`);
    }
    let version;
    try {
        const value = response.result.retval;
        version = Number(value.u32?.() ?? value.i32?.() ?? 0);
    }
    catch {
        throw new CircuitRegistryUnavailableError(`get_circuit_version(${circuitId}) returned an unexpected value type`);
    }
    if (!Number.isSafeInteger(version) || version < 1) {
        throw new CircuitRegistryUnavailableError(`get_circuit_version(${circuitId}) returned an invalid version`);
    }
    versionCache.set(circuitId, { version, fetchedAt: Date.now() });
    circuitRegistryOperationsTotal.inc({ operation: "get_current_version", result: "resolved" });
    return version;
}
/**
 * Invalidate cached on-chain VKs after a VkProposal execution. Writes a durable
 * revocation record so replicas that missed the event cannot serve a stale VK.
 */
export function invalidateCircuitVkCache(circuitId, circuitType, version, reason = "vk_proposal_executed") {
    invalidateVersionCache(circuitId);
    getCache().invalidate(circuitId, circuitType, version);
    const db = getDb();
    ensureDurableSchema(db);
    if (version === undefined) {
        db.prepare("DELETE FROM circuit_vk_cache WHERE circuit_id = ? AND circuit_type = ?")
            .run(circuitId, circuitType);
    }
    else {
        db.prepare("DELETE FROM circuit_vk_cache WHERE circuit_id = ? AND circuit_type = ? AND version <= ?").run(circuitId, circuitType, version);
        db.prepare(`INSERT OR REPLACE INTO circuit_vk_revocations
         (circuit_id, circuit_type, version, reason, revoked_at) VALUES (?, ?, ?, ?, ?)`).run(circuitId, circuitType, version, reason, Date.now());
    }
    circuitRegistryOperationsTotal.inc({ operation: "cache_invalidate", result: "executed" });
}
export function isStaleVersion(requested, current) {
    return requested < current;
}
/** Circuit ids this registry knows how to report a version for (ZV-113 / #953). */
export const KNOWN_CIRCUIT_IDS = [
    "vote_v1",
    "vote_v2",
    "weighted_vote",
    "bridge",
    "comment",
    "comment_v2",
];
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
export async function getCompatibilityMatrix() {
    return Promise.all(KNOWN_CIRCUIT_IDS.map(async (circuitId) => {
        const currentVersion = await getCurrentVersion(circuitId);
        const supportedVersions = currentVersion === null
            ? []
            : [currentVersion, currentVersion - 1].filter((v) => v >= 1);
        return { circuitId, currentVersion, supportedVersions };
    }));
}
export function detectVKMismatch(proposalVersion, clientVersion) {
    return proposalVersion !== clientVersion;
}
export function invalidateVersionCache(circuitId) {
    if (!circuitId) {
        versionCache.clear();
        return;
    }
    for (const key of versionCache.keys()) {
        if (key === circuitId || key.startsWith(`${circuitId}:`)) {
            versionCache.delete(key);
        }
    }
}
/**
 * Invalidate resolved VK cache entries. With no arguments everything is
 * dropped (rotation safety net); with a scope only matching DAO/circuit/type/
 * version entries are dropped.
 */
export function invalidateVkCache(scope = {}) {
    const scoped = Object.keys(scope).some((key) => scope[key] !== undefined);
    if (!scoped) {
        resolvedVkCache.clear();
        return;
    }
    for (const key of Array.from(resolvedVkCache.keys())) {
        const [dao, circuit, type, ver] = key.split(":");
        if (scope.daoId !== undefined && dao !== String(scope.daoId))
            continue;
        if (scope.circuitId !== undefined && circuit !== scope.circuitId)
            continue;
        if (scope.circuitType !== undefined && type !== scope.circuitType)
            continue;
        if (scope.version !== undefined && ver !== String(scope.version))
            continue;
        resolvedVkCache.delete(key);
    }
}
/**
 * Central VK resolution used by routes and clients. All consumers get the same
 * `{ vk, hash, version, numPublicSignals, currentVersion }` for a given
 * DAO/circuit/version. Fails closed when the registry is unavailable.
 */
export async function resolveVk(params) {
    const { daoId, circuitId, circuitType = "Vote", version, } = params;
    const { testMode } = getDeps();
    const currentVersion = await getCurrentVersion(circuitId, circuitType);
    const resolvedVersion = version ?? currentVersion;
    if (isStaleVersion(resolvedVersion, currentVersion)) {
        throw new StaleVkError(circuitId, resolvedVersion, currentVersion);
    }
    const key = resolvedKey({ daoId, circuitId, circuitType, version: resolvedVersion });
    const cached = resolvedVkCache.get(key);
    if (cached)
        return cached;
    const record = await getVkRecord(circuitId, circuitType);
    if (record.version !== resolvedVersion) {
        // The on-chain record has rotated past the requested version.
        throw new StaleVkError(circuitId, resolvedVersion, record.version);
    }
    const hash = await computeCanonicalVkHash({
        vk: record.vk,
        circuitId,
        version: resolvedVersion,
        ceremonyTranscriptHash: record.ceremonyTranscriptHash,
    });
    const resolved = {
        ...record,
        circuitId,
        circuitType,
        version: resolvedVersion,
        currentVersion,
        daoId,
        hash,
        source: testMode ? "test-mode-mock" : "on-chain",
    };
    resolvedVkCache.set(key, resolved);
    return resolved;
}
async function simulateContractCall(method, args) {
    const { server, relayerKeypair, callWithTimeout, circuitRegistryContractId, networkPassphrase, logger } = getDeps();
    const rpcServer = server;
    const contractId = circuitRegistryContractId;
    if (!contractId) {
        logger.error("circuit_registry_not_configured");
        return null;
    }
    try {
        const sourceAccount = await rpcServer.getAccount(relayerKeypair.publicKey());
        const contract = new StellarSdk.Contract(contractId);
        const tx = new StellarSdk.TransactionBuilder(sourceAccount, {
            fee: "100000",
            networkPassphrase,
        })
            .addOperation(contract.call(method, ...args))
            .setTimeout(30)
            .build();
        const result = await callWithTimeout(() => rpcServer.simulateTransaction(tx), `circuit_registry_${method}`);
        if (StellarSdk.rpc.Api.isSimulationError(result)) {
            logger.error("circuit_registry_sim_error", {
                method,
                error: result.error,
            });
            return null;
        }
        return result;
    }
    catch (error) {
        logger.error("circuit_registry_sim_failed", {
            method,
            error: error.message,
        });
        return null;
    }
}
async function prepareContractCallXdr(method, args, callerAddress) {
    const { server, callWithTimeout, circuitRegistryContractId, networkPassphrase, logger } = getDeps();
    const rpcServer = server;
    const contractId = circuitRegistryContractId;
    if (!contractId)
        throw new Error("Circuit registry contract not configured");
    const sourceAccount = await rpcServer.getAccount(callerAddress);
    const contract = new StellarSdk.Contract(contractId);
    const tx = new StellarSdk.TransactionBuilder(sourceAccount, { fee: "100000", networkPassphrase })
        .addOperation(contract.call(method, ...args))
        .setTimeout(30)
        .build();
    const simulation = await callWithTimeout(() => rpcServer.simulateTransaction(tx), `circuit_registry_${method}`);
    if (StellarSdk.rpc.Api.isSimulationError(simulation)) {
        logger.error("circuit_registry_sim_error", { method, error: simulation.error });
        throw new Error(simulation.error || "Simulation failed");
    }
    const prepared = await rpcServer.prepareTransaction(tx);
    return { unsignedXdr: prepared.toXDR(), simulation: simulation };
}
/** Parse a Groth16 VerificationKey ScVal map into hex strings. */
function parseVkScVal(vkVal) {
    const vkMap = vkVal.map() ?? [];
    const vk = {};
    for (const vkEntry of vkMap) {
        const vkKey = vkEntry.key().sym()?.toString() ?? "";
        const val = vkEntry.val();
        if (vkKey === "ic") {
            vk.ic = (val.vec() ?? []).map((elem) => Buffer.from(elem.bytes() ?? []).toString("hex"));
        }
        else {
            vk[vkKey] = Buffer.from(val.bytes() ?? []).toString("hex");
        }
    }
    return vk;
}
/** Parse the richer `get_vk_record` return map. */
function parseVkRecordScVal(scVal, circuitId, circuitType) {
    const args = [
        StellarSdk.nativeToScVal(circuitId, { type: "string" }),
        StellarSdk.nativeToScVal(circuitType, { type: "symbol" }),
    ];
    const response = await simulateContractCall("get_vk", args);
    if (!response?.result) {
        circuitRegistryOperationsTotal.inc({ operation: "get_vk", result: "unavailable" });
        if (config.circuitRegistryAllowMock && config.testMode)
            return null;
        throw new CircuitRegistryUnavailableError(`get_vk(${circuitId}) returned no result`);
    }
    const scVal = response.result.retval;
    const mapEntries = scVal.map() ?? [];
    const parsed = {};
    for (const entry of scVal.map() ?? []) {
        const key = entry.key().sym()?.toString() ?? "";
        const val = entry.val();
        try {
            if (key === "vk")
                parsed.vk = parseVkScVal(val);
            else if (key === "num_public_signals") {
                parsed.numPublicSignals = Number(val.u32() ?? val.i32() ?? 0);
            }
            else if (key === "version") {
                parsed.version = Number(val.u32() ?? val.i32() ?? 1) || 1;
            }
            else if (key === "ceremony_transcript_hash" ||
                key === "ceremony_hash") {
                parsed.ceremonyTranscriptHash =
                    val.str()?.toString() ?? Buffer.from(val.bytes() ?? []).toString("hex") ?? "";
            }
            else if (key === "registered_at") {
                parsed.registeredAt = Number(val.u64()?.toString() ?? val.i64()?.toString() ?? 0);
            }
            else if (key === "circuit_id") {
                parsed.circuitId = val.str()?.toString() ?? "";
            }
        }
        catch {
            // Ignore fields we cannot decode; required fields are validated below.
        }
    }
    const vk = parsed.vk;
    const numPublicSignals = parsed.num_public_signals;
    const version = (await getCurrentVersion(circuitId).catch(() => null)) ?? 1;
    const canonical = JSON.stringify({
        circuitId,
        circuitType,
        version,
        vk,
        numPublicSignals,
    });
    const hash = crypto.createHash("sha256").update(canonical).digest("hex");
    // Durable cache: clients resolve the same VK for a given DAO/circuit/version.
    try {
        const db = getDb();
        ensureDurableSchema(db);
        const revoked = db
            .prepare("SELECT 1 FROM circuit_vk_revocations WHERE circuit_id = ? AND circuit_type = ? AND version >= ?")
            .get(circuitId, circuitType, version);
        if (!revoked) {
            db.prepare(`INSERT OR REPLACE INTO circuit_vk_cache
           (circuit_id, circuit_type, version, vk_json, hash, num_public_signals, fetched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`).run(circuitId, circuitType, version, JSON.stringify(vk), hash, numPublicSignals, Date.now());
        }
    }
    catch {
        // Cache is an optimization; the on-chain result above is authoritative.
    }
    circuitRegistryOperationsTotal.inc({ operation: "get_vk", result: "resolved" });
    return { vk, numPublicSignals, hash, version, circuitId };
}
/** Read a cached VK from the durable store (never used as authority on miss). */
export function getCachedRegistryVK(circuitId, circuitType, version) {
    const db = getDb();
    ensureDurableSchema(db);
    const row = db
        .prepare(`SELECT vk_json, hash, num_public_signals FROM circuit_vk_cache
        WHERE circuit_id = ? AND circuit_type = ? AND version = ?`)
        .get(circuitId, circuitType, version);
    if (!row)
        return null;
    return {
        circuitId,
        circuitType,
        version,
        vk: JSON.parse(row.vk_json),
        hash: row.hash,
        numPublicSignals: row.num_public_signals,
    };
}
/** Deterministic, clearly-labelled mock record — test mode ONLY. */
function testModeVkRecord(circuitId, circuitType) {
    const version = TEST_MODE_VERSIONS[circuitId] ?? 1;
    const seed = `${circuitId}:${circuitType}:${version}`;
    return {
        vk: {
            alpha: `mock-alpha-${Buffer.from(seed).toString("hex")}`,
            beta: `mock-beta-${Buffer.from(seed).toString("hex")}`,
            gamma: `mock-gamma-${Buffer.from(seed).toString("hex")}`,
            delta: `mock-delta-${Buffer.from(seed).toString("hex")}`,
            ic: [`mock-ic-0-${Buffer.from(seed).toString("hex")}`],
        },
        numPublicSignals: circuitId.includes("weighted") ? 3 : circuitId.includes("v2") || circuitId.includes("comment") ? 6 : 5,
        version,
        registeredAt: 0,
        circuitId,
        circuitType,
        ceremonyTranscriptHash: undefined,
    };
}
/**
 * Read the full on-chain VK record. Production fails closed if the registry is
 * not configured or the call fails; test mode returns a labelled mock record.
 */
export async function getVkRecord(circuitId, circuitType) {
    const { testMode, logger } = getDeps();
    if (testMode) {
        // Deterministic, clearly-labelled provider: no RPC and no on-chain reads.
        logger.warn("circuit_registry_mock_vk", {
            circuitId,
            circuitType,
            source: "test-mode-mock",
        });
        return testModeVkRecord(circuitId, circuitType);
    }
    const args = [
        StellarSdk.nativeToScVal(circuitId, { type: "string" }),
        StellarSdk.nativeToScVal(circuitType, { type: "symbol" }),
    ];
    const response = await simulateContractCall("get_vk_record", args);
    if (response?.result?.retval) {
        return parseVkRecordScVal(response.result.retval, circuitId, circuitType);
    }
    throw new CircuitRegistryUnavailableError(`Circuit registry unavailable: cannot read VK record for ${circuitId}/${circuitType}`);
}
/**
 * Backwards-compatible thin wrapper around the canonical record read.
 * Fail-closed: errors from the registry propagate instead of being swallowed
 * into a synthetic or empty result.
 */
export async function getVK(circuitId, circuitType) {
    const record = await getVkRecord(circuitId, circuitType);
    return { vk: record.vk, numPublicSignals: record.numPublicSignals };
}
export async function getCircuitInfo(circuitId, circuitType) {
    const cached = cache.get(circuitId, circuitType);
    if (cached)
        return cached;
    const args = [
        StellarSdk.nativeToScVal(circuitId, { type: "string" }),
        StellarSdk.nativeToScVal(circuitType, { type: "symbol" }),
    ];
    const response = await simulateContractCall("get_circuit", args);
    if (!response?.result)
        return null;
    const scVal = response.result.retval;
    const mapEntries = scVal.map() ?? [];
    const parsed = {};
    for (const entry of mapEntries) {
        const key = entry.key().sym()?.toString() ?? "";
        const val = entry.val();
        if (key === "num_public_signals") {
            parsed[key] = Number(val.u32() ?? 0);
        }
        else if (key === "registered_at" || key === "expiration") {
            parsed[key] = Number(val.u64()?.toString() ?? val.i64()?.toString() ?? 0);
        }
        else if (key === "circuit_id") {
            parsed[key] = val.str()?.toString() ?? val.sym()?.toString() ?? "";
        }
        else if (key === "circuit_type") {
            parsed[key] = val.sym()?.toString() ?? "";
        }
        else if (key === "wasm_hash") {
            parsed[key] = Buffer.from(val.bytes() ?? []).toString("hex");
        }
    }
    const info = {
        circuitId: parsed.circuit_id,
        circuitType: parsed.circuit_type,
        registeredAt: parsed.registered_at,
        expiration: parsed.expiration,
        numPublicSignals: parsed.num_public_signals,
    };
    cache.set(circuitId, circuitType, info);
    return info;
}
export async function getDaoMigration(daoId) {
    const args = [StellarSdk.nativeToScVal(daoId, { type: "u64" })];
    const [isOverlap, migrationResponse] = await Promise.all([
        simulateContractCall("is_in_overlap_window", args),
        simulateContractCall("get_migration", args),
    ]);
    if (!migrationResponse?.result)
        return null;
    const scVal = migrationResponse.result.retval;
    const mapEntries = scVal.map() ?? [];
    const parsed = {};
    for (const entry of mapEntries) {
        const key = entry.key().sym()?.toString() ?? "";
        const val = entry.val();
        if (key === "dao_id") {
            parsed[key] = Number(val.u64()?.toString() ?? 0);
        }
        else if (key === "from_circuit_id" || key === "to_circuit_id") {
            parsed[key] = val.str()?.toString() ?? val.sym()?.toString() ?? "";
        }
        else if (key === "migration_start" || key === "deadline") {
            parsed[key] = Number(val.u64()?.toString() ?? 0);
        }
        else if (key === "active") {
            parsed[key] = val.b() ?? false;
        }
    }
    return {
        fromCircuitId: parsed.from_circuit_id,
        toCircuitId: parsed.to_circuit_id,
        deadline: parsed.deadline,
        inOverlapWindow: isOverlap?.result?.retval?.b() ?? false,
    };
}
export async function getDaoCurrentCircuit(daoId, circuitType) {
    const args = [
        StellarSdk.nativeToScVal(daoId, { type: "u64" }),
        StellarSdk.nativeToScVal(circuitType, { type: "symbol" }),
    ];
    const response = await simulateContractCall("get_dao_current_circuit", args);
    if (!response?.result)
        return null;
    return response.result.retval.str()?.toString() ?? null;
}
export async function proposeVkUpgrade(args) {
    const { circuitId, circuitType, newVk, newWasmHash, timelockDuration, requiredApprovals, daoId, proposer } = args;
    const vkArgs = [
        StellarSdk.nativeToScVal(circuitId, { type: "string" }),
        StellarSdk.nativeToScVal(circuitType, { type: "symbol" }),
        StellarSdk.nativeToScVal({ alpha: newVk.alpha, beta: newVk.beta, gamma: newVk.gamma, delta: newVk.delta, ic: newVk.ic }, { type: "map" }),
        StellarSdk.nativeToScVal(Buffer.from(newWasmHash, "hex"), { type: "bytes" }),
        StellarSdk.nativeToScVal(timelockDuration, { type: "u64" }),
        StellarSdk.nativeToScVal(requiredApprovals, { type: "u32" }),
        StellarSdk.nativeToScVal(daoId ?? null, { type: "u64" }),
        StellarSdk.nativeToScVal(proposer, { type: "address" }),
    ];
    const { unsignedXdr, simulation } = await prepareContractCallXdr("propose_vk_upgrade", vkArgs, proposer);
    let proposalIdEstimate = null;
    try {
        proposalIdEstimate = Number(simulation.result?.retval?.u32?.().toString() ?? simulation.result?.retval?.i32?.().toString() ?? 0);
    }
    catch {
        proposalIdEstimate = null;
    }
    return { unsignedXdr, proposalIdEstimate };
}
export async function approveVkUpgrade(proposalId, approver) {
    const args = [
        StellarSdk.nativeToScVal(proposalId, { type: "u32" }),
        StellarSdk.nativeToScVal(approver, { type: "address" }),
    ];
    const { unsignedXdr } = await prepareContractCallXdr("approve_vk_upgrade", args, approver);
    return { unsignedXdr };
}
export async function executeVkUpgrade(proposalId, executor) {
    const args = [
        StellarSdk.nativeToScVal(proposalId, { type: "u32" }),
        StellarSdk.nativeToScVal(executor, { type: "address" }),
    ];
    const { unsignedXdr } = await prepareContractCallXdr("execute_vk_upgrade", args, executor);
    return { unsignedXdr, proposalId };
}
export async function cancelVkUpgrade(proposalId, canceller) {
    const args = [
        StellarSdk.nativeToScVal(proposalId, { type: "u32" }),
        StellarSdk.nativeToScVal(canceller, { type: "address" }),
    ];
    const { unsignedXdr } = await prepareContractCallXdr("cancel_vk_upgrade", args, canceller);
    return { unsignedXdr };
}
export async function getVkProposal(proposalId) {
    const args = [StellarSdk.nativeToScVal(proposalId, { type: "u32" })];
    const response = await simulateContractCall("get_vk_proposal", args);
    if (!response?.result)
        return null;
    const scVal = response.result.retval;
    const mapEntries = scVal.map() ?? [];
    const parsed = {};
    for (const entry of mapEntries) {
        const key = entry.key().sym()?.toString() ?? "";
        const val = entry.val();
        switch (key) {
            case "id":
                parsed[key] = Number(val.u32()?.toString() ?? val.i32()?.toString() ?? 0);
                break;
            case "circuit_id":
                parsed[key] = val.str()?.toString() ?? val.sym()?.toString() ?? "";
                break;
            case "circuit_type":
                parsed[key] = val.sym()?.toString() ?? "";
                break;
            case "proposed_by":
                parsed[key] = val.addr()?.toString() ?? "";
                break;
            case "proposed_at":
            case "execute_after":
                parsed[key] = Number(val.u64()?.toString() ?? val.i64()?.toString() ?? 0);
                break;
            case "required_approvals":
            case "approvals":
                parsed[key] = Number(val.u32()?.toString() ?? val.i32()?.toString() ?? 0);
                break;
            case "status":
                parsed[key] = val.sym()?.toString() ?? "";
                break;
            case "dao_id":
                parsed[key] = Number(val.u64()?.toString() ?? val.i64()?.toString() ?? 0);
                break;
        }
    }
    return {
        id: parsed.id,
        circuitId: parsed.circuit_id,
        circuitType: parsed.circuit_type ?? "Vote",
        proposedBy: parsed.proposed_by,
        proposedAt: parsed.proposed_at,
        executeAfter: parsed.execute_after,
        requiredApprovals: parsed.required_approvals,
        approvals: parsed.approvals,
        status: parsed.status,
        daoId: parsed.dao_id,
    };
}
export async function getDaoVkProposal(daoId) {
    const args = [StellarSdk.nativeToScVal(daoId, { type: "u64" })];
    const response = await simulateContractCall("get_dao_vk_proposal", args);
    if (!response?.result)
        return null;
    const scVal = response.result.retval;
    if (!scVal.map())
        return null;
    const mapEntries = scVal.map() ?? [];
    const parsed = {};
    for (const entry of mapEntries) {
        const key = entry.key().sym()?.toString() ?? "";
        const val = entry.val();
        switch (key) {
            case "id":
                parsed[key] = Number(val.u32()?.toString() ?? val.i32()?.toString() ?? 0);
                break;
            case "circuit_id":
                parsed[key] = val.str()?.toString() ?? val.sym()?.toString() ?? "";
                break;
            case "circuit_type":
                parsed[key] = val.sym()?.toString() ?? "";
                break;
            case "proposed_by":
                parsed[key] = val.addr()?.toString() ?? "";
                break;
            case "proposed_at":
            case "execute_after":
                parsed[key] = Number(val.u64()?.toString() ?? val.i64()?.toString() ?? 0);
                break;
            case "required_approvals":
            case "approvals":
                parsed[key] = Number(val.u32()?.toString() ?? val.i32()?.toString() ?? 0);
                break;
            case "status":
                parsed[key] = val.sym()?.toString() ?? "";
                break;
        }
    }
    return {
        id: parsed.id,
        circuitId: parsed.circuit_id,
        circuitType: parsed.circuit_type ?? "Vote",
        proposedBy: parsed.proposed_by,
        proposedAt: parsed.proposed_at,
        executeAfter: parsed.execute_after,
        requiredApprovals: parsed.required_approvals,
        approvals: parsed.approvals,
        status: parsed.status,
    };
}
//# sourceMappingURL=circuit-registry.js.map