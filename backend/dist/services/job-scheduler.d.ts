/**
 * Unified Background Job Scheduler
 *
 * Coordinates periodic maintenance and reconciliation jobs:
 * - cleanup_stale_sessions: evicts expired relay sessions, nonces, and updates session_store_size
 * - token:maintenance: expires, revokes, and rotates auth tokens
 * - rate_limit:maintenance: computes and updates rate_limit_store_size
 * - reconciliation:check: verifies integrity between SQLite WAL, relayer state, and on-chain ledger
 */
export interface JobSchedulerOptions {
    intervalMs?: number;
    runImmediately?: boolean;
}
export declare class JobScheduler {
    private timer;
    private running;
    private intervalMs;
    private lastAuditChainCheckMs;
    private nextAuditAnchorAt;
    constructor(options?: JobSchedulerOptions);
    /**
     * Start recurring job scheduler loop
     */
    start(): void;
    /**
     * Stop recurring scheduler
     */
    stop(): void;
    /**
     * Run a single tick of all registered scheduled tasks
     */
    tick(): Promise<{
        cleanedSessions: number;
        tokenMaintenance: any;
        rateLimitKeys: number;
        recoveredSagas: number;
    }>;
    /** Run the audit anchor cycle once per configured interval. */
    runAuditAnchorIfDue(now?: number): Promise<void>;
    /**
     * Evicts expired relay sessions and capabilities
     */
    cleanupStaleSessions(): number;
    /**
     * Inspect and update rate limit metrics (#598).
     *
     * Previously hardcoded to 0, so `zkvote_rate_limit_store_size` never moved
     * and the exhaustion alert could not fire. Now sums the bounded in-process
     * limiter stores (best-effort: middleware may not be loaded in all contexts).
     */
    updateStoreMetrics(): number;
    /**
     * Resume DAO-creation sagas that are still `in_progress`/`failed` after a
     * restart. Each saga resumes from its last committed step; stepping is
     * idempotent so a recovered worker never redeploys an existing component.
     */
    recoverStalledSagas(): Promise<number>;
    /**
     * Track backup staleness for the DR alert (#600). Age is derived from the
     * backup module's last-success timestamp when available; unknown stays put
     * so the alert only fires on measured staleness.
     */
    updateBackupAge(): void;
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
    checkStateReconciliation(): void;
    /**
     * Compare per-DAO `vote_cast` event counts (on-chain hashes mirrored from
     * Horizon) against the relayer pipeline tables, plus pipeline-internal
     * consistency (stuck pendings, dead letters, hash-less confirmations).
     * Returns the number of mismatched groups found.
     */
    reconcileDaoTallies(): number;
}
export declare const defaultJobScheduler: JobScheduler;
//# sourceMappingURL=job-scheduler.d.ts.map