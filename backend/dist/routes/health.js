// @ts-nocheck
/**
 * Health Check Routes
 *
 * Provides health, readiness, and configuration endpoints.
 */
import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { config } from "../config.js";
import { extractAuthToken } from "../middleware/auth.js";
/** Constant-time token comparison to prevent timing attacks on health endpoints. */
function safeTokenMatch(supplied, expected) {
    if (!supplied || !expected)
        return false;
    const bufA = Buffer.from(supplied);
    const bufB = Buffer.from(expected);
    if (bufA.length !== bufB.length) {
        // Pad to same length so timingSafeEqual doesn't throw
        const len = Math.max(bufA.length, bufB.length);
        const padA = Buffer.alloc(len);
        const padB = Buffer.alloc(len);
        bufA.copy(padA);
        bufB.copy(padB);
        return timingSafeEqual(padA, padB) && bufA.length === bufB.length;
    }
    return timingSafeEqual(bufA, bufB);
}
import { getRateLimitMetrics } from "../middleware/rateLimit.js";
import { bodyLimit } from "../middleware/index.js";
import { getMembershipVerificationMetrics } from "../services/sync.js";
import { log } from "../services/logger.js";
import { getDbDiagnostics, getDbStatus, getDb, getCachedDaoCount, } from "../services/db.js";
import { getBackupStatus } from "../services/backup.js";
import { isMalwareScannerReady } from "../services/malwareScanner.js";
import { getLogMetrics } from "../middleware/logging.js";
import { getWalHealth } from "../services/walResilience.js";
import { relayerKeyManager } from "../services/relayerKeyManager.js";
import { rpcPoolManager, sequenceManager, getSequenceContentionMetrics } from "../services/stellar.js";
import { getAllCircuitBreakerMetrics } from "../services/circuit-breaker.js";
import { getEndpointPoolStatuses } from "../services/endpoint-pool.js";
import { getMemorySnapshot } from "../services/memory-monitor.js";
import { getOverallHealth, markDegraded, markHealthy, markUnavailable, } from "../services/service-health.js";
import { getSupervisor } from "../services/supervisor.js";
import { healthEndpointStatus } from "../services/metrics.js";
import v8 from "node:v8";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const router = Router();
const PUBLIC_STATS_CACHE_TTL_MS = 60_000;
let publicStatsCache = null;
function getPublicProtocolStats() {
    const now = Date.now();
    if (!publicStatsCache || now >= publicStatsCache.expiresAt) {
        let totalEvents = 0;
        let lastLedger = 0;
        try {
            const dbStatus = getDbStatus();
            totalEvents = Number(dbStatus.totalEvents ?? 0);
            lastLedger = Number(dbStatus.lastLedger ?? 0);
        }
        catch {
            // Database may not be initialized yet in early startup or test bootstrap.
        }
        publicStatsCache = {
            expiresAt: now + PUBLIC_STATS_CACHE_TTL_MS,
            stats: {
                totalDaos: getCachedDaoCount(),
                totalEvents,
                lastLedger,
                lastUpdated: new Date().toISOString(),
            },
        };
    }
    return publicStatsCache.stats;
}
// Dependencies injected during setup
let server = null;
let relayerPublicKey = "";
/**
 * Initialize health routes with dependencies
 */
export function initHealthRoutes(rpcServer, relayerPubKey) {
    server = rpcServer;
    relayerPublicKey = relayerPubKey;
}
/**
 * Check RPC health status
 */
async function rpcHealth() {
    if (!server) {
        return { ok: false, error: "RPC server not initialized" };
    }
    try {
        const info = await server.getHealth();
        // Soroban SDK returns 'healthy', but we check for both to be safe
        const status = info?.status;
        return { ok: status === "healthy" || status === "online", info };
    }
    catch (err) {
        return { ok: false, error: err.message };
    }
}
/**
 * GET /healthz
 * Kubernetes liveness probe (process is alive)
 * Returns 200 if process is running, 503 if critically degraded
 */
router.get("/healthz", async (req, res) => {
    const memory = getMemorySnapshot();
    const services = getOverallHealth();
    const rpc = config.healthcheckPing ? await rpcHealth() : { ok: true };
    if (rpc.ok) {
        markHealthy("soroban_rpc");
    }
    else {
        markUnavailable("soroban_rpc", rpc.error ?? "RPC unhealthy");
    }
    const httpStatus = services.status === "ok" ? 200 : 503;
    const response = {
        status: services.status,
        timestamp: new Date().toISOString(),
    };
    if (config.healthExposeDetails) {
        const token = extractAuthToken(req);
        if (safeTokenMatch(token, config.relayerAuthToken)) {
            response.services = services;
            response.memory = {
                rssMb: Math.round(memory.rss / 1024 / 1024),
                heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
            };
        }
    }
    return res.status(httpStatus).json(response);
});
/**
 * GET /health
 * Basic health check
 */
router.get("/public-stats", async (_req, res) => {
    try {
        const data = getPublicProtocolStats();
        return res.json({
            status: "ok",
            data,
            cached: true,
        });
    }
    catch (err) {
        return res.status(500).json({
            status: "error",
            message: err.message,
        });
    }
});
router.get("/health", async (req, res) => {
    const rpc = config.healthcheckPing ? await rpcHealth() : { ok: true };
    if (rpc.ok) {
        markHealthy("soroban_rpc");
    }
    else {
        markUnavailable("soroban_rpc", rpc.error ?? "RPC unhealthy");
    }
    const memory = getMemorySnapshot();
    const services = getOverallHealth();
    // Overall status is degraded when any tracked service is degraded/unavailable,
    // even if the process itself is up (graceful degradation #204).
    const base = {
        status: services.status,
        rpc: {
            ...rpc,
            pool: rpcPoolManager.getMetrics(),
        },
        // Horizon + anchor pools (#745): per-endpoint eligibility, lag, breaker.
        endpointPools: getEndpointPoolStatuses(),
        circuitBreakers: getAllCircuitBreakerMetrics(),
        services,
        memory: {
            rssMb: Math.round(memory.rss / 1024 / 1024),
            heapUsedMb: Math.round(memory.heapUsed / 1024 / 1024),
            heapTotalMb: Math.round(memory.heapTotal / 1024 / 1024),
            limitMb: memory.limitMb,
            usageRatio: Math.round(memory.usageRatio * 1000) / 1000,
        },
    };
    // Only expose details if auth token provided
    if (config.healthExposeDetails) {
        const token = extractAuthToken(req);
        if (safeTokenMatch(token, config.relayerAuthToken)) {
            base.relayer = relayerKeyManager.getPublicKey() || relayerPublicKey;
            base.relayerKeys = relayerKeyManager.getKeyHealth();
            base.votingContract = config.votingContractId;
            base.treeContract = config.treeContractId;
            base.vkVersion = config.staticVkVersion;
            base.rateLimits = getRateLimitMetrics();
            base.sequenceContention = getSequenceContentionMetrics();
            base.membershipVerification = getMembershipVerificationMetrics();
        }
    }
    // Always include basic DB status (no auth needed for aggregate stats)
    try {
        base.db = getDbStatus();
        base.backup = getBackupStatus();
        markHealthy("sqlite");
    }
    catch (err) {
        base.db = { error: err.message };
        markDegraded("sqlite", err.message);
    }
    // Issue #556 — health 503 degraded: return the correct HTTP status so
    // load-balancers and k8s probes can act on the degraded state instead of
    // silently keeping traffic flowing to an unhealthy instance.
    const httpStatus = services.status === "ok" ? 200 : 503;
    // Record the HTTP status as a Prometheus gauge so Grafana can alert when
    // the value deviates from 200 (config drift / service degradation).
    healthEndpointStatus.set(httpStatus);
    res.status(httpStatus).json(base);
});
/**
 * GET /readyz
 * Kubernetes readiness probe (verifies RPC and DB connectivity)
 * Returns 200 if ready to accept traffic, 503 if degraded
 */
router.get("/readyz", async (req, res) => {
    try {
        const rpcStatus = await rpcHealth();
        let dbHealth = { available: false };
        try {
            const database = getDb();
            dbHealth = {
                ...getWalHealth(database, ""),
                status: getDbStatus(),
            };
        }
        catch (dbErr) {
            dbHealth = { available: false, error: dbErr.message };
        }
        const isRpcOk = rpcStatus.ok;
        const isDbOk = dbHealth.available !== false;
        const malwareScannerOk = await isMalwareScannerReady();
        const overallStatus = isRpcOk && isDbOk && malwareScannerOk ? "ready" : "not_ready";
        const httpStatus = isRpcOk && isDbOk && malwareScannerOk ? 200 : 503;
        const base = {
            status: overallStatus,
            dependencies: {
                rpc: isRpcOk ? "ok" : "unavailable",
                db: isDbOk ? "ok" : "unavailable",
                malwareScanner: malwareScannerOk ? "ok" : "unavailable",
            },
        };
        if (config.healthExposeDetails) {
            const token = extractAuthToken(req);
            if (safeTokenMatch(token, config.relayerAuthToken)) {
                base.details = {
                    rpc: rpcStatus,
                    db: dbHealth,
                };
            }
        }
        return res.status(httpStatus).json(base);
    }
    catch (err) {
        log("error", "readyz_check_failed", { error: err.message });
        return res
            .status(503)
            .json({ status: "error", message: err.message });
    }
});
/**
 * GET /ready
 * Readiness check (verifies RPC connectivity)
 */
router.get("/ready", async (req, res) => {
    try {
        const rpcStatus = await rpcHealth();
        let dbHealth = { available: false };
        try {
            const database = getDb();
            dbHealth = {
                ...getWalHealth(database, ""),
                status: getDbStatus(),
            };
        }
        catch (dbErr) {
            dbHealth = { available: false, error: dbErr.message };
        }
        const isRpcOk = rpcStatus.ok;
        const isDbOk = dbHealth.available !== false;
        const malwareScannerOk = await isMalwareScannerReady();
        const overallStatus = isRpcOk && isDbOk && malwareScannerOk ? "ready" : "degraded";
        const httpStatus = isRpcOk && isDbOk && malwareScannerOk ? 200 : 503;
        const base = {
            status: overallStatus,
            rpc: rpcStatus,
            db: dbHealth,
            malwareScanner: malwareScannerOk ? "ok" : "unavailable",
        };
        if (config.healthExposeDetails) {
            const token = extractAuthToken(req);
            if (safeTokenMatch(token, config.relayerAuthToken)) {
                base.relayer = relayerPublicKey;
                base.votingContract = config.votingContractId;
                base.treeContract = config.treeContractId;
                base.vkVersion = config.staticVkVersion;
            }
        }
        return res.status(httpStatus).json(base);
    }
    catch (err) {
        log("error", "ready_check_failed", { error: err.message });
        return res
            .status(503)
            .json({ status: "error", message: err.message });
    }
});
/**
 * GET /services
 * Supervisor status for all background services (admin only)
 * Exposes per-service health, failure counts, and restart history
 */
router.get("/services", async (req, res) => {
    if (config.healthExposeDetails) {
        const token = extractAuthToken(req);
        if (!safeTokenMatch(token, config.relayerAuthToken)) {
            return res.status(401).json({ error: "Unauthorized" });
        }
    }
    try {
        const supervisor = getSupervisor();
        const status = supervisor.getStatus();
        res.json(status);
    }
    catch (err) {
        log("error", "supervisor_status_failed", { error: err.message });
        res.status(500).json({ error: "Failed to get supervisor status" });
    }
});
/**
 * GET /lifecycle
 * Lifecycle dashboard: compact per-worker state with summary counts (#924).
 * Admin-gated like /services.
 */
router.get("/lifecycle", async (req, res) => {
    if (config.healthExposeDetails) {
        const token = extractAuthToken(req);
        if (!safeTokenMatch(token, config.relayerAuthToken)) {
            return res.status(401).json({ error: "Unauthorized" });
        }
    }
    try {
        const supervisor = getSupervisor();
        res.json(supervisor.getLifecycleDashboard());
    }
    catch (err) {
        log("error", "lifecycle_dashboard_failed", { error: err.message });
        res.status(500).json({ error: "Failed to get lifecycle dashboard" });
    }
});
/**
 * GET /config
 * Returns public configuration (for frontend)
 */
router.get("/config", (_req, res) => {
    res.json({
        votingContract: config.votingContractId,
        treeContract: config.treeContractId,
        commentsContract: config.commentsContractId,
        daoRegistryContract: config.daoRegistryContractId,
        membershipSbtContract: config.membershipSbtContractId,
        networkPassphrase: config.networkPassphrase,
        rpcUrl: config.rpcUrl,
        ipfsEnabled: config.ipfsEnabled,
        pinataGateway: config.pinataGateway,
    });
});
/**
 * GET /log/metrics
 * Log volume and sampling metrics (admin only)
 */
router.get("/log/metrics", async (req, res) => {
    if (config.healthExposeDetails) {
        const token = extractAuthToken(req);
        if (!safeTokenMatch(token, config.relayerAuthToken)) {
            return res.status(401).json({ error: "Unauthorized" });
        }
    }
    res.json({
        metrics: getLogMetrics(),
        config: {
            samplingRate: config.logSamplingRate,
            errorRate: config.logSamplingErrorRate,
            slowRate: config.logSamplingSlowRate,
            slowThresholdMs: config.logSlowThresholdMs,
            bodyMaxChars: config.logBodyMaxChars,
            logRequestBody: config.logRequestBody,
        },
    });
});
/**
 * GET /db/stats
 * Database diagnostics endpoint (admin only)
 */
router.get("/db/stats", async (req, res) => {
    // Require auth token for detailed diagnostics
    if (config.healthExposeDetails) {
        const token = extractAuthToken(req);
        if (!safeTokenMatch(token, config.relayerAuthToken)) {
            // Return basic stats without diagnostics
            try {
                const dbStatus = getDbStatus();
                return res.json({ status: "unauthorized", db: dbStatus });
            }
            catch (err) {
                return res.status(500).json({ error: err.message });
            }
        }
    }
    try {
        const diagnostics = getDbDiagnostics();
        res.json(diagnostics);
    }
    catch (err) {
        log("error", "db_stats_failed", { error: err.message });
        res.status(500).json({ error: "Failed to get database statistics" });
    }
});
/**
 * POST /csp-report
 * Content Security Policy violation reporting endpoint
 * Receives CSP violation reports from browsers and logs them for monitoring
 */
router.post("/csp-report", bodyLimit("100kb"), (req, res) => {
    try {
        const report = req.body;
        log("warn", "csp_violation", {
            "csp-report": report["csp-report"] || report,
            userAgent: req.get("user-agent"),
            ip: req.ip,
        });
        res.status(204).send();
    }
    catch (err) {
        log("error", "csp_report_failed", { error: err.message });
        res.status(400).json({ error: "Invalid CSP report" });
    }
});
/**
 * GET /debug/heap
 * Writes a V8 heap snapshot and returns it for download (admin only).
 * Used to diagnose memory leaks in the long-running relayer process.
 */
router.get("/debug/heap", async (req, res) => {
    const token = extractAuthToken(req);
    if (!config.relayerAuthToken || !safeTokenMatch(token, config.relayerAuthToken)) {
        return res.status(401).json({ error: "Unauthorized" });
    }
    const snapshotPath = path.join(os.tmpdir(), `zkvote-heap-${Date.now()}.heapsnapshot`);
    try {
        log("info", "heap_snapshot_requested", { path: snapshotPath });
        v8.writeHeapSnapshot(snapshotPath);
        res.download(snapshotPath, path.basename(snapshotPath), (err) => {
            fs.unlink(snapshotPath, () => { });
            if (err) {
                log("error", "heap_snapshot_send_failed", { error: err.message });
            }
        });
    }
    catch (err) {
        log("error", "heap_snapshot_failed", { error: err.message });
        fs.unlink(snapshotPath, () => { });
        res.status(500).json({ error: "Failed to generate heap snapshot" });
    }
});
/**
 * GET /relay-test
 * Relay self-test / smoke endpoint
 * Tests core relay functionality: RPC connectivity, account status, and contract IDs
 * Issue #387
 */
router.get("/relay-test", async (req, res) => {
    // Auth-gate: this endpoint exposes relayer public key, sequence numbers,
    // contract IDs, RPC pool URLs, and DB internals — all sensitive.
    const token = extractAuthToken(req);
    if (!safeTokenMatch(token, config.relayerAuthToken)) {
        return res.status(401).json({ error: "Unauthorized" });
    }
    const startTime = Date.now();
    const results = {
        timestamp: new Date().toISOString(),
        tests: {},
    };
    try {
        // Test 1: RPC Health Check
        const rpcTest = await rpcHealth();
        results.tests = {
            ...results.tests,
            rpc_health: {
                passed: rpcTest.ok,
                message: rpcTest.ok ? "RPC is healthy" : rpcTest.error,
                info: rpcTest.info,
            },
        };
        // Test 2: Relayer Account Status
        if (server && relayerPublicKey) {
            try {
                const account = await server.getAccount(relayerPublicKey);
                results.tests = {
                    ...results.tests,
                    relayer_account: {
                        passed: true,
                        publicKey: relayerPublicKey,
                        sequence: account.sequenceNumber(),
                        message: "Relayer account exists and is accessible",
                    },
                };
            }
            catch (err) {
                results.tests = {
                    ...results.tests,
                    relayer_account: {
                        passed: false,
                        publicKey: relayerPublicKey,
                        error: err.message,
                        message: "Failed to fetch relayer account",
                    },
                };
            }
        }
        else {
            results.tests = {
                ...results.tests,
                relayer_account: {
                    passed: false,
                    message: "Relayer not initialized",
                },
            };
        }
        // Test 3: Contract IDs Validation
        const contractsValid = config.votingContractId?.length === 56 &&
            config.treeContractId?.length === 56;
        results.tests = {
            ...results.tests,
            contract_ids: {
                passed: contractsValid,
                voting: config.votingContractId,
                tree: config.treeContractId,
                comments: config.commentsContractId,
                message: contractsValid
                    ? "Contract IDs are valid"
                    : "Invalid contract ID format",
            },
        };
        // Test 4: Database Connectivity
        try {
            const dbStatus = getDbStatus();
            results.tests = {
                ...results.tests,
                database: {
                    passed: true,
                    message: "Database is accessible",
                    status: dbStatus,
                },
            };
        }
        catch (err) {
            results.tests = {
                ...results.tests,
                database: {
                    passed: false,
                    error: err.message,
                    message: "Database connectivity failed",
                },
            };
        }
        // Test 5: RPC Pool Status
        const poolMetrics = rpcPoolManager.getMetrics();
        const poolHealthy = poolMetrics.healthyEndpoints > 0;
        results.tests = {
            ...results.tests,
            rpc_pool: {
                passed: poolHealthy,
                message: poolHealthy
                    ? "RPC pool has available endpoints"
                    : "No available RPC endpoints",
                metrics: poolMetrics,
            },
        };
        // Test 6: Sequence Number Health
        const sequenceHealth = sequenceManager.getHealthStatus();
        results.tests = {
            ...results.tests,
            sequence_number: {
                passed: sequenceHealth.healthy,
                message: sequenceHealth.healthy
                    ? "Sequence number tracking is healthy"
                    : `Sequence tracking degraded: ${sequenceHealth.consecutiveErrors} consecutive errors`,
                ...sequenceHealth,
            },
        };
        // Overall result
        const allTests = Object.values(results.tests);
        const passedCount = allTests.filter((t) => t.passed).length;
        const totalCount = allTests.length;
        const allPassed = passedCount === totalCount;
        results.summary = {
            passed: passedCount,
            total: totalCount,
            success: allPassed,
            duration_ms: Date.now() - startTime,
        };
        const statusCode = allPassed ? 200 : 503;
        log("info", "relay_smoke_test", {
            success: allPassed,
            passed: passedCount,
            total: totalCount,
            duration_ms: Date.now() - startTime,
        });
        return res.status(statusCode).json(results);
    }
    catch (err) {
        log("error", "relay_smoke_test_failed", {
            error: err.message,
            duration_ms: Date.now() - startTime,
        });
        return res.status(500).json({
            timestamp: new Date().toISOString(),
            summary: {
                success: false,
                error: err.message,
                duration_ms: Date.now() - startTime,
            },
            tests: results.tests,
        });
    }
});
/**
 * GET /sequence/health
 * Sequence number health check endpoint
 * Returns detailed status of the relayer sequence number tracking
 */
router.get("/sequence/health", async (req, res) => {
    try {
        const health = sequenceManager.getHealthStatus();
        const statusCode = health.healthy ? 200 : 503;
        const response = {
            timestamp: new Date().toISOString(),
            healthy: health.healthy,
            consecutiveErrors: health.consecutiveErrors,
            dirty: health.dirty,
        };
        // Include detailed info if authenticated
        if (config.healthExposeDetails) {
            const token = extractAuthToken(req);
            if (safeTokenMatch(token, config.relayerAuthToken)) {
                Object.assign(response, {
                    lastKnownSequence: health.lastKnownSequence,
                });
            }
        }
        return res.status(statusCode).json(response);
    }
    catch (err) {
        log("error", "sequence_health_check_failed", {
            error: err.message,
        });
        return res
            .status(500)
            .json({ error: "Failed to check sequence health" });
    }
});
router.post("/api/performance/vitals", (req, res) => {
    if (req.headers.dnt === "1" || req.headers["sec-gpc"] === "1") {
        return res.status(204).end();
    }
    const { name, value, rating, viewport } = req.body ?? {};
    if (typeof name !== "string" || typeof value !== "number" || !Number.isFinite(value)) {
        return res.status(400).json({ error: "Invalid web-vital payload" });
    }
    log("info", "web_vital_recorded", {
        name,
        value,
        rating: typeof rating === "string" ? rating : "unknown",
        viewport: typeof viewport === "string" ? viewport : "unknown",
    });
    return res.status(202).json({ accepted: true });
});
export default router;
//# sourceMappingURL=health.js.map