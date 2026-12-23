/**
 * Unified Background Job Scheduler
 *
 * Coordinates periodic maintenance and reconciliation jobs:
 * - cleanup_stale_sessions: evicts expired relay sessions, nonces, and updates session_store_size
 * - token:maintenance: expires, revokes, and rotates auth tokens
 * - rate_limit:maintenance: computes and updates rate_limit_store_size
 * - reconciliation:check: verifies integrity between SQLite WAL, relayer state, and on-chain ledger
 */
import { createLogger } from "./logger.js";
import { runMaintenanceTasks } from "./authTokens.js";
import { getDb } from "./db.js";
import { verifyAuditChain } from "./audit.js";
import { updateRateLimitStoreMetric } from "../middleware/rateLimit.js";
import { configuredAnchorStore, runAuditAnchorCycle } from "./audit-anchor.js";
import { config } from "../config.js";
import { factoryOrchestrator } from "./factory-orchestrator.js";
import { reloadQuotaOverridesFromConfig } from "../middleware/rateLimiter.js";
import { reclaimExpiredLeases, getQueueHealth } from "./durable-jobs.js";
import { session_store_size, rate_limit_store_size, reconciliation_mismatch_total, daoReconciliationRunsTotal, daoReconciliationLastOk, serviceLastRunTime, audit_chain_valid, audit_chain_last_verified_timestamp_seconds, backupAgeSeconds, jobSchedulerRunsTotal, } from "./metrics.js";
const logger = createLogger("job-scheduler");
export class JobScheduler {
    timer = null;
    running = false;
    intervalMs;
    lastAuditChainCheckMs = 0;
    nextAuditAnchorAt = 0;
    constructor(options = {}) {
        this.intervalMs = options.intervalMs ?? 60_000;
    }
    /**
     * Start recurring job scheduler loop
     */
    start() {
        if (this.timer) {
            logger.warn("job_scheduler_already_running");
            return;
        }
        logger.info("job_scheduler_started", { intervalMs: this.intervalMs });
        this.timer = setInterval(() => {
            this.tick().catch((err) => {
                logger.error("job_scheduler_tick_error", {
                    error: err.message,
                });
            });
        }, this.intervalMs);
        // Initial immediate tick
        this.tick().catch((err) => {
            logger.error("job_scheduler_initial_tick_error", {
                error: err.message,
            });
        });
    }
    /**
     * Stop recurring scheduler
     */
    stop() {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
            logger.info("job_scheduler_stopped");
        }
    }
    /**
     * Run a single tick of all registered scheduled tasks
     */
    async tick() {
        if (this.running) {
            logger.debug("job_scheduler_skip_concurrent_tick");
            jobSchedulerRunsTotal.inc({ outcome: "skipped" });
            return {
                cleanedSessions: 0,
                tokenMaintenance: null,
                rateLimitKeys: 0,
                recoveredSagas: 0,
            };
        }
        this.running = true;
        try {
            // 1. Cleanup stale sessions
            const cleanedSessions = this.cleanupStaleSessions();
            // 2. Auth token maintenance
            const tokenMaintenance = runMaintenanceTasks();
            // 3. Reconcile live quota overrides and update gauge metrics
            try {
                reloadQuotaOverridesFromConfig();
            }
            catch (err) {
                logger.warn("quota_override_reload_failed", {
                    error: err.message,
                });
            }
            const rateLimitKeys = this.updateStoreMetrics();
            this.updateBackupAge();
            // 4. State reconciliation check
            this.checkStateReconciliation();
            // 5. Durable job queue — reclaim expired leases so stuck jobs re-enter
            //    the ready pool, and log queue depth for observability.
            try {
                reclaimExpiredLeases();
                const qh = getQueueHealth();
                logger.debug("durable_job_queue_health", qh);
            }
            catch (err) {
                // Jobs table may not exist in environments running old migrations.
                logger.debug("durable_job_queue_unavailable", { error: err.message });
            }
            const recoveredSagas = await this.recoverStalledSagas();
            await this.runAuditAnchorIfDue();
            jobSchedulerRunsTotal.inc({ outcome: "success" });
            return {
                cleanedSessions,
                tokenMaintenance,
                rateLimitKeys,
                recoveredSagas,
            };
        }
        catch (err) {
            jobSchedulerRunsTotal.inc({ outcome: "failure" });
            throw err;
        }
        finally {
            this.running = false;
        }
    }
    /** Run the audit anchor cycle once per configured interval. */
    async runAuditAnchorIfDue(now = Date.now()) {
        if (now < this.nextAuditAnchorAt)
            return;
        this.nextAuditAnchorAt = now + config.auditAnchorIntervalMs;
        try {
            await runAuditAnchorCycle(configuredAnchorStore());
        }
        catch (err) {
            logger.error("audit_anchor_cycle_failed", {
                error: err.message,
            });
        }
    }
    /**
     * Evicts expired relay sessions and capabilities
     */
    cleanupStaleSessions() {
        const db = getDb();
        let cleaned = 0;
        try {
            const nowIso = new Date().toISOString();
            const res = db
                .prepare("DELETE FROM relay_session_capabilities WHERE expires_at < ?")
                .run(nowIso);
            cleaned = res.changes;
            // Update session_store_size gauge
            const activeCount = db
                .prepare("SELECT COUNT(*) as count FROM relay_session_capabilities")
                .get();
            session_store_size.set(activeCount ? activeCount.count : 0);
            if (cleaned > 0) {
                logger.info("cleanup_stale_sessions_completed", { cleaned, active: activeCount?.count });
            }
        }
        catch (err) {
            // Table might not be migrated yet in early tests
            session_store_size.set(0);
        }
        return cleaned;
    }
    /**
     * Inspect and update rate limit metrics (#598).
     *
     * Previously hardcoded to 0, so `zkvote_rate_limit_store_size` never moved
     * and the exhaustion alert could not fire. Now sums the bounded in-process
     * limiter stores (best-effort: middleware may not be loaded in all contexts).
     */
    updateStoreMetrics() {
        let count = updateRateLimitStoreMetric();
        try {
            // Dynamic import path avoided to keep scheduler free of middleware
            // cycles; resolve via the global registry when available.
            const g = globalThis;
            if (typeof g.__rateLimitStoreSize === "function") {
                count = Math.max(count, g.__rateLimitStoreSize());
            }
        }
        catch {
            count = 0;
        }
        try {
            rate_limit_store_size.set(count);
        }
        catch {
            // metrics registry may be unavailable in unit tests
        }
        return count;
    }
    /**
     * Resume DAO-creation sagas that are still `in_progress`/`failed` after a
     * restart. Each saga resumes from its last committed step; stepping is
     * idempotent so a recovered worker never redeploys an existing component.
     */
    async recoverStalledSagas() {
        try {
            const count = await factoryOrchestrator.recoverStalled();
            if (count > 0) {
                logger.info("factory_sagas_recovered", { count });
            }
            return count;
        }
        catch (err) {
            logger.error("factory_saga_recovery_failed", {
                error: err.message,
            });
            return 0;
        }
    }
    /**
     * Track backup staleness for the DR alert (#600). Age is derived from the
     * backup module's last-success timestamp when available; unknown stays put
     * so the alert only fires on measured staleness.
     */
    updateBackupAge() {
        try {
            const g = globalThis;
            const at = typeof g.__lastBackupAt === "function" ? g.__lastBackupAt() : null;
            if (at) {
                const ageSec = Math.max(0, (Date.now() - Date.parse(at)) / 1000);
                backupAgeSeconds.set(ageSec);
            }
        }
        catch {
            // metrics registry may be unavailable in unit tests
        }
    }
    /**
     * End-to-end DAO reconciliation (#577).
     *
     * Verifies the full `create_dao → mint → register → proposal → vote → tally`
     * pipeline stays consistent between the SQLite cache (DB counts), the
     * relayer pipeline tables (`vote_submissions`, `vote_jobs`,
     * `transaction_log`, `proof_commitments`) and the on-chain hashes recorded
     * in per-DAO `events_<daoId>` tables (sourced from Horizon/Soroban, see
     * FIX_REPORT.md blast-radius workflow). Any divergence increments
     * `reconciliation_mismatch_total{component="dao_tally"}` so the Grafana /
     * Prometheus `ZKVoteRelayerDaoTallyMismatch` alert fires.
     */
    checkStateReconciliation() {
        const db = getDb();
        let mismatches = 0;
        const now = Date.now();
        if (now - this.lastAuditChainCheckMs >= 5 * 60 * 1000) {
            this.lastAuditChainCheckMs = now;
            try {
                const verification = verifyAuditChain();
                audit_chain_valid.set(verification.valid ? 1 : 0);
                audit_chain_last_verified_timestamp_seconds.set(now / 1000);
                if (!verification.valid) {
                    reconciliation_mismatch_total.inc({
                        component: "audit_log",
                        mismatch_type: "hash_chain_invalid",
                    });
                    logger.error("audit_chain_verification_failed", {
                        checkedCount: verification.checkedCount,
                        brokenAtId: verification.brokenAtId,
                        reason: verification.reason,
                    });
                }
            }
            catch (err) {
                audit_chain_valid.set(0);
                logger.error("audit_chain_verification_error", {
                    error: err.message,
                });
            }
        }
        try {
            // Check for orphan events or broken hashes in audit_log
            const unhashedAudit = db
                .prepare("SELECT COUNT(*) as count FROM audit_log WHERE hash IS NULL OR hash = ''")
                .get();
            if (unhashedAudit && unhashedAudit.count > 0) {
                reconciliation_mismatch_total.inc({ component: "audit_log", mismatch_type: "unhashed_entries" }, unhashedAudit.count);
                logger.warn("reconciliation_mismatch_audit_log", { unhashedCount: unhashedAudit.count });
                mismatches += unhashedAudit.count;
            }
        }
        catch {
            // Ignore if table doesn't exist
        }
        try {
            mismatches += this.reconcileDaoTallies();
        }
        catch (err) {
            logger.warn("dao_reconciliation_failed", {
                error: err.message,
            });
        }
        try {
            serviceLastRunTime.set({ service: "reconciliation" }, Date.now() / 1000);
        }
        catch {
            // metrics registry may be unavailable in unit tests
        }
    }
    /**
     * Compare per-DAO `vote_cast` event counts (on-chain hashes mirrored from
     * Horizon) against the relayer pipeline tables, plus pipeline-internal
     * consistency (stuck pendings, dead letters, hash-less confirmations).
     * Returns the number of mismatched groups found.
     */
    reconcileDaoTallies() {
        const db = getDb();
        let mismatches = 0;
        const tableExists = (name) => {
            try {
                return !!db
                    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
                    .get(name);
            }
            catch {
                return false;
            }
        };
        const countWhere = (table, where) => {
            try {
                const row = db
                    .prepare(`SELECT COUNT(*) as count FROM "${table}" WHERE ${where}`)
                    .get();
                return row?.count ?? 0;
            }
            catch {
                return 0;
            }
        };
        // 1. Pipeline-internal consistency: stuck `pending` submissions older than 5m.
        if (tableExists("vote_submissions")) {
            const stuck = countWhere("vote_submissions", `status = 'pending' AND updated_at < ${Date.now() - 5 * 60 * 1000}`);
            if (stuck > 0) {
                reconciliation_mismatch_total.inc({ component: "dao_tally", mismatch_type: "stuck_pending_submissions" }, stuck);
                logger.warn("reconciliation_mismatch_stuck_pending", { stuck });
                mismatches += 1;
            }
            // Confirmed submissions must always carry a tx hash for Horizon audit.
            const confirmedWithoutHash = countWhere("vote_submissions", "status = 'confirmed' AND (tx_hash IS NULL OR tx_hash = '')");
            if (confirmedWithoutHash > 0) {
                reconciliation_mismatch_total.inc({ component: "dao_tally", mismatch_type: "confirmed_without_tx_hash" }, confirmedWithoutHash);
                logger.warn("reconciliation_mismatch_confirmed_without_hash", {
                    count: confirmedWithoutHash,
                });
                mismatches += 1;
            }
        }
        // 2. Dead-letter vote jobs diverge the DB count from the on-chain tally.
        if (tableExists("vote_jobs")) {
            const deadLetters = countWhere("vote_jobs", "status = 'DEAD_LETTER'");
            if (deadLetters > 0) {
                reconciliation_mismatch_total.inc({ component: "dao_tally", mismatch_type: "dead_letter_jobs" }, deadLetters);
                logger.warn("reconciliation_mismatch_dead_letters", {
                    count: deadLetters,
                });
                mismatches += 1;
            }
        }
        // 3. Per-DAO hash-vs-count check: `events_<daoId>` vote_cast rows (each
        // with a tx hash verifiable on Horizon/stellar.expert) vs committed
        // pipeline rows for that DAO.
        if (tableExists("daos")) {
            let daos = [];
            try {
                daos = db.prepare("SELECT id FROM daos").all();
            }
            catch {
                daos = [];
            }
            for (const { id: daoId } of daos) {
                const eventsTable = `events_${daoId}`;
                if (!tableExists(eventsTable))
                    continue;
                let eventVotes = 0;
                let eventHashes = 0;
                try {
                    const row = db
                        .prepare(`SELECT COUNT(*) as cnt, COUNT(DISTINCT tx_hash) as hashes FROM "${eventsTable}" WHERE type = 'vote_cast'`)
                        .get();
                    eventVotes = row?.cnt ?? 0;
                    eventHashes = row?.hashes ?? 0;
                }
                catch {
                    continue;
                }
                let pipelineVotes = 0;
                if (tableExists("vote_jobs")) {
                    try {
                        const row = db
                            .prepare("SELECT COUNT(*) as cnt FROM vote_jobs WHERE dao_id = ? AND status IN ('COMPLETED','PROCESSING','QUEUED')")
                            .get(daoId);
                        pipelineVotes = row?.cnt ?? 0;
                    }
                    catch {
                        pipelineVotes = 0;
                    }
                }
                if (eventVotes !== pipelineVotes) {
                    const drift = Math.abs(eventVotes - pipelineVotes);
                    reconciliation_mismatch_total.inc({ component: "dao_tally", mismatch_type: "hash_vs_db_count" }, drift);
                    logger.warn("reconciliation_mismatch_dao_tally", {
                        daoId,
                        eventVotes,
                        pipelineVotes,
                        eventHashes,
                        difference: eventVotes - pipelineVotes,
                    });
                    mismatches += 1;
                }
            }
        }
        const status = mismatches === 0 ? "ok" : "mismatch";
        try {
            daoReconciliationRunsTotal.inc({ status });
            if (mismatches === 0) {
                daoReconciliationLastOk.set(Date.now() / 1000);
            }
        }
        catch {
            // ignore metrics failures in tests
        }
        return mismatches;
    }
}
export const defaultJobScheduler = new JobScheduler();
//# sourceMappingURL=job-scheduler.js.map