/**
 * Prometheus Metrics Service
 *
 * Central metrics registry for all application metrics.
 * Uses prom-client for Prometheus-compatible export.
 */
import { Registry, Counter, Histogram, Gauge } from "prom-client";
export declare const register: Registry<"text/plain; version=0.0.4; charset=utf-8">;
export declare const httpRequestsTotal: Counter<"status" | "method" | "route">;
export declare const httpRequestDuration: Histogram<"status" | "method" | "route">;
export declare const httpRequestSize: Histogram<"method" | "route">;
export declare const httpRequestsInFlight: Gauge<"method" | "route">;
export declare const httpResponseSize: Histogram<"status" | "method" | "route">;
/**
 * Normalise SingleFlight / coalescing deduplication key to a bounded operation category.
 * Prevents dynamic IDs (daoId, proposalId) from creating unbounded metric series.
 */
export declare function normalizeCoalesceKey(key: string): string;
export declare const coalescingHitsTotal: Counter<"operation">;
export declare const coalescingMissesTotal: Counter<"operation">;
export declare const coalescingWaitTime: Histogram<"operation">;
export declare const membershipRegistrationTotal: Counter<"status">;
export declare const membershipRegistrationLimited: Counter<"reason">;
export declare const rateLimitDecisions: Counter<"limiter" | "decision">;
export declare const rateLimitStoreErrors: Counter<"limiter">;
export declare const rpcCallsTotal: Counter<"status" | "method">;
export declare const rpcCallDuration: Histogram<"status" | "method">;
export declare const rpcErrors: Counter<"method" | "error_type">;
export declare const rpcPoolHealthyEndpoints: Gauge<string>;
export declare const rpcPoolTotalEndpoints: Gauge<string>;
/**
 * Normalise RPC endpoint URL to a bounded hostname or alias.
 * Strips authentication tokens, query parameters, paths, and user info.
 */
export declare function normalizeEndpoint(rawUrl: string): string;
export declare const rpcEndpointLatency: Gauge<"endpoint">;
export declare const dbQueriesTotal: Counter<"status" | "operation">;
export declare const dbQueryDuration: Histogram<"operation">;
export declare const dbConnectionsActive: Gauge<string>;
export declare const dbWalSizeBytes: Gauge<string>;
export declare const dbSlowQueries: Counter<string>;
export declare const dbCacheHitRate: Gauge<string>;
export declare const dbReadLagMs: Gauge<string>;
export declare const dbWriteFailoverTotal: Counter<"result">;
export declare const dbWriteHealthy: Gauge<string>;
export declare const ipfsPinsTotal: Counter<"status" | "type">;
export declare const ipfsFetchDuration: Histogram<"type">;
export declare const ipfsCacheHits: Counter<string>;
export declare const ipfsCacheMisses: Counter<string>;
export declare const ipfsPinsVerified: Gauge<string>;
export declare const ipfsPinsFailed: Gauge<string>;
export declare const serviceLastRunTime: Gauge<"service">;
export declare const serviceErrors: Counter<"service">;
export declare const serviceProcessingLag: Gauge<"service">;
export declare const serviceRunning: Gauge<"service">;
export declare const jobSchedulerRunsTotal: Counter<"outcome">;
export declare const rateLimitRejectionsTotal: Counter<"limiter">;
export declare const votesProcessed: Counter<"status">;
export declare const proofVerificationDuration: Histogram<string>;
export declare const proofValidationErrors: Counter<"reason">;
export declare const proofSubmissionsTotal: Counter<"status">;
export declare const voteNullifierConflictsTotal: Counter<string>;
export declare const relayAttemptsTotal: Counter<"status">;
export declare const relayDuration: Histogram<string>;
export declare const relayErrors: Counter<"reason">;
export declare const relayQueueDepth: Gauge<string>;
export declare const rootFetchFailuresTotal: Counter<"reason">;
export declare const paymentOpsPerMinute: Histogram<string>;
export declare const healthEndpointStatus: Gauge<string>;
export declare const commentsSubmitted: Counter<"status">;
export declare const daosSynced: Counter<string>;
export declare const membershipSyncsTotal: Counter<"status">;
export declare const indexerEventsProcessed: Counter<"event_type">;
export declare const indexerLag: Gauge<string>;
export declare const indexerWatermarkLedger: Gauge<string>;
export declare const indexerPollDuration: Histogram<string>;
export declare const indexerOverrunSkips: Counter<string>;
export declare const indexerPollMissesTotal: Counter<string>;
export declare const indexerQueueDepth: Gauge<string>;
export declare const indexerRpcStreamReconnectsTotal: Counter<string>;
export declare const indexerGapRecoveriesTotal: Counter<string>;
export declare const circuitBreakerState: Gauge<"breaker">;
export declare const circuitBreakerTripsTotal: Counter<"breaker">;
export declare const endpointHealthy: Gauge<"endpoint" | "dependency">;
export declare const endpointLedgerLag: Gauge<"endpoint" | "dependency">;
export declare const endpointLatencySeconds: Gauge<"endpoint" | "dependency">;
export declare const endpointRequestsTotal: Counter<"endpoint" | "dependency" | "op_class" | "outcome">;
export declare const endpointFailoverTotal: Counter<"dependency" | "op_class">;
export declare const endpointFailoverLatency: Histogram<"dependency">;
export declare const endpointRetriesTotal: Counter<"reason" | "dependency" | "op_class">;
export declare const endpointRetryBudgetExhaustedTotal: Counter<"dependency">;
export declare const endpointStaleRejectedTotal: Counter<"dependency" | "op_class">;
export declare const endpointDisagreementTotal: Counter<"dependency">;
export declare const dependencyAvailableEndpoints: Gauge<"dependency">;
export declare const dependencyTotalEndpoints: Gauge<"dependency">;
export declare const swapContractRejectedTotal: Counter<"reason">;
export declare const swapFrontRunDetectedTotal: Counter<"pair">;
export declare const trustlinePreflightFailureTotal: Counter<"reason" | "role" | "asset">;
export declare const sponsorshipReserveXlm: Gauge<string>;
export declare const sponsorshipReserveDepletedTotal: Counter<string>;
export declare const sequenceRecoveriesTotal: Counter<"status">;
export declare const sequenceMismatchesTotal: Counter<string>;
export declare const sequenceRecoveryDuration: Histogram<string>;
export declare const sequenceHealthStatus: Gauge<string>;
export declare const memoryUsageRatio: Gauge<string>;
export declare const memoryThresholdBreachesTotal: Counter<"level">;
export declare const txConfirmationsTotal: Counter<"status">;
export declare const txConfirmationDuration: Histogram<"status">;
export declare const txConfirmationAttempts: Histogram<"status">;
export declare const txConfirmationQueueDepth: Gauge<string>;
export declare const txConfirmationCacheSize: Gauge<string>;
export declare const txConfirmationPollTotal: Counter<string>;
export declare const wsConnections: Gauge<string>;
export declare const wsMessagesSent: Counter<string>;
export declare const wsAuthDuration: Histogram<string>;
export declare const wsMessageDuration: Histogram<string>;
export declare const wsRateLimitTotal: Counter<string>;
export declare const relayerKeyBalance: Gauge<"role">;
export declare const relayerKeyRotationsTotal: Counter<"status" | "trigger">;
export declare const relayerKeyAgeSeconds: Gauge<"role">;
export declare const relayerKeyTransactionsTotal: Counter<"role">;
/**
 * Register where the active key's activation time comes from. Only the
 * process-wide relayerKeyManager calls this; test fixtures with their own
 * managers must not take over the process gauge.
 */
export declare function setActiveKeyAgeSource(source: () => string | null): void;
export declare const relayerActiveKeyAgeSeconds: Gauge<string>;
export declare const relayerKeyMaxAgeSeconds: Gauge<string>;
export declare const relayerFundedStandbyKeys: Gauge<string>;
export declare const relayerDrainingKeys: Gauge<string>;
export declare const relayerSigningRefusedTotal: Counter<"reason">;
export declare const notificationDeliveriesTotal: Counter<"channel" | "result">;
export declare const notificationDeadLetterTotal: Counter<"channel">;
export declare const relayerSigningTierTotal: Counter<"tier">;
export declare const relayerThresholdSigningTotal: Counter<"outcome">;
export declare const relayerSigningHalted: Gauge<string>;
export declare const relayerRotationPhase: Gauge<"phase">;
export declare const relayerRotationsCompletedTotal: Counter<"outcome" | "kind">;
export declare const relayerRotationDurationSeconds: Histogram<"kind">;
export declare const relayerCompromiseTimeToRotatedSeconds: Gauge<string>;
export declare const relayerCompromiseSloBreachesTotal: Counter<string>;
export declare const relayerCompromiseDeclarationsTotal: Counter<"outcome">;
export declare const relayerSweepsTotal: Counter<"outcome">;
/**
 * Normalise Express route path to a low-cardinality label.
 * Strips parameter values, hashes, addresses, and query strings.
 */
export declare function normalizeRoute(path: string): string;
export declare const archivalRunsTotal: Counter<"status">;
export declare const archivalDuration: Histogram<string>;
export declare const archivalLastSuccessTimestamp: Gauge<string>;
export declare const archiveRestoreDrillTotal: Counter<"result">;
export declare const unauthenticated_rejection_total: Counter<"reason" | "endpoint">;
/**
 * Normalise target resource to a bounded category.
 * Prevents dynamic resource IDs/paths from expanding Prometheus cardinality.
 */
export declare function normalizeResourceType(resource: string): string;
export declare const cross_tenant_denial_total: Counter<"reason" | "resource_type">;
export declare const reconciliation_mismatch_total: Counter<"component" | "mismatch_type">;
export declare const audit_chain_valid: Gauge<string>;
export declare const audit_chain_last_verified_timestamp_seconds: Gauge<string>;
export declare const coverTrafficScheduledTotal: Counter<string>;
export declare const rate_limit_store_size: Gauge<string>;
export declare const factorySagasTotal: Counter<"result">;
export declare const factorySagaStepsTotal: Counter<"result" | "operation">;
export declare const factoryCompensationsTotal: Counter<"reason" | "result">;
export declare const sharedRateLimitDecisionsTotal: Counter<"type" | "result">;
export declare const quotaOverridesReloadedTotal: Counter<string>;
export declare const randomnessOperationsTotal: Counter<"result" | "operation">;
export declare const circuitRegistryOperationsTotal: Counter<"result" | "operation">;
export declare const durableRecoveriesTotal: Counter<"result" | "operation">;
export declare const session_store_size: Gauge<string>;
export declare const batch_partial_failure_total: Counter<"batch_type" | "reason">;
export declare const priorityStarvationTotal: Counter<"route" | "priority">;
export declare const priorityQueueDepth: Gauge<"tier">;
export declare const priorityQueueInFlight: Gauge<"tier">;
export declare const backupKeyRotationsTotal: Counter<"status">;
export declare const backupAgeSeconds: Gauge<string>;
export declare const auditChainValid: Gauge<string>;
export declare const auditAnchorLastSuccess: Gauge<string>;
export declare const backupRestoreDrillTotal: Counter<"status">;
export declare const backupTamperDetected: Counter<string>;
export declare const backupRestoreSuccess: Counter<string>;
export declare const backupRestoreFailed: Counter<"reason">;
export declare const backupEncryptionDuration: Histogram<string>;
export declare const backupDecryptionDuration: Histogram<string>;
export declare const daoReconciliationRunsTotal: Counter<"status">;
export declare const daoReconciliationLastOk: Gauge<string>;
export declare const abuseDetectionTotal: Counter<"pattern" | "confidence_level">;
export declare const abusePatternConfidence: Histogram<"pattern">;
export declare const suspiciousPaymentVolume: Histogram<"pattern">;
export declare const paymentDestinationFanout: Histogram<string>;
export declare const paymentHoldsTotal: Counter<"pattern" | "action">;
export declare const kycDataMinimizationTotal: Counter<"status" | "has_excess_fields">;
export declare const kycAccessDenialTotal: Counter<"field" | "access_level">;
export declare const kycRetentionPurgeTotal: Counter<"status">;
export declare const offlineRetryTotal: Counter<"status" | "type">;
export declare const outboxLagGauge: Gauge<"channel">;
export declare const storageEntriesUsage: Gauge<"status" | "category">;
export declare const storageBytesUsage: Gauge<"category">;
export declare const storageLimitsConfigured: Gauge<"type">;
export declare const storageQuotaRejectionsTotal: Counter<"reason" | "category">;
export declare const ttlBudgetConsumptionTotal: Counter<"priority">;
export declare const ttlExtensionRejectionsTotal: Counter<"reason" | "priority">;
export declare const ttlBudgetExhaustionWarnings: Counter<"priority">;
export declare const archivalOperationsTotal: Counter<"status" | "operation">;
export declare const archivalVerificationFailuresTotal: Counter<"reason">;
export interface StorageAlertPayload {
    alertType: "footprint_limit_warning" | "footprint_limit_exceeded" | "ttl_budget_warning" | "ttl_budget_exhausted" | "archival_failure" | "verification_failure";
    level: "warn" | "error";
    daoId?: number;
    details: Record<string, unknown>;
}
/**
 * Dispatch or log rent and storage alerts. Integrates with ZV-044 alerting if
 * configured, or surfaces structured logger alerts with deduplication.
 */
export declare function dispatchRentAlert(payload: StorageAlertPayload): void;
export declare function checkStorageFootprintAlert(daoId: number, currentEntries: number, maxEntries: number, currentBytes: number, maxBytes: number): void;
export declare function checkTtlBudgetAlert(daoId: number, consumedBudget: number, maxBudget: number, priority: string): void;
/**
 * High-cardinality and attacker-controlled label dimensions banned from
 * Prometheus metrics. The policy (bounds, budgets, runtime guard) lives in
 * metric-cardinality.ts; any metric declaring one of these fails the CI gate.
 */
export declare const PROHIBITED_METRIC_LABELS: ReadonlySet<string>;
export interface CardinalityAuditResult {
    valid: boolean;
    totalMetrics: number;
    violations: Array<{
        metric: string;
        reason: string;
        labels?: string[];
    }>;
}
export declare const webhookQueueDepth: Gauge<string>;
export declare const webhookAttemptsTotal: Counter<"status" | "event_type">;
export declare const webhookDeadLetterTotal: Counter<"event_type">;
export declare const webhookDeliveryDuration: Histogram<"status">;
/**
 * Audits the registry against cardinality governance rules: no prohibited
 * labels, every label declared with a bound, live children within each
 * metric's budget, and modeled samples within the global budget.
 */
export declare function auditRegistryCardinality(customRegister?: Registry): Promise<CardinalityAuditResult>;
//# sourceMappingURL=metrics.d.ts.map