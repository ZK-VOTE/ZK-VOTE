/**
 * Automated Error Recovery & Remediation System
 *
 * Classifies backend runtime errors, executes automated remediations,
 * manages escalation rules, tracks MTTR metrics, and maintains remediation history.
 */
import { Counter, Gauge } from "prom-client";
export type ErrorType = "RPC_CONNECTIVITY" | "RPC_RATE_LIMITED" | "SQLITE_LOCKED" | "SQLITE_CORRUPT" | "PINATA_DOWN" | "MEMORY_EXHAUSTION" | "SEQUENCE_MISMATCH" | "BACKGROUND_SERVICE_CRASH";
export type PaymentFailureClass = 
/** User supplied a wrong address, bad memo, or wrong asset. */
"USER_ERROR"
/** Relayer sequence desync, reserve drain, or duplicate fee burn. */
 | "RELAYER_ERROR"
/** DEX/swap drift between quote and execution price. */
 | "MARKET_DRIFT"
/** Anchor (Circle/Tempo/partner) failed to settle or process. */
 | "ANCHOR_ERROR";
export type PaymentRemedy = 
/** An automated or support-initiated correction path exists. */
"COMPENSABLE_VIA_POOL"
/** Anchor recall or contact-recipient process may recover funds. */
 | "ESCALATE_TO_ANCHOR"
/**
 * No recovery path exists on Stellar.  User is informed with full
 * explanation; outcome is documented in the audit trail.  No off-book
 * refund is permitted — doing so creates double-spend risk.
 */
 | "NO_REMEDY_FINAL"
/** DEX slippage within tolerance; within the quoted range; no action. */
 | "WITHIN_QUOTED_TOLERANCE";
/** Authoritative remedy per failure class.  Drives support tooling. */
export declare const PAYMENT_REMEDY_MAP: Record<PaymentFailureClass, PaymentRemedy>;
export interface PaymentFailureRecord {
    paymentId: string;
    timestamp: string;
    failureClass: PaymentFailureClass;
    remedy: PaymentRemedy;
    /** Stroop amount affected (string to avoid float64 loss). */
    affectedAmountStroops: string;
    /** Redacted destination (first 8 chars only). */
    destinationPrefix: string;
    notes?: string;
}
export type EscalationLevel = "AUTO_REMEDIATE" | "ALERT" | "PAGE";
export interface RemediationRecord {
    id: string;
    timestamp: string;
    errorType: ErrorType;
    errorMessage: string;
    escalationLevel: EscalationLevel;
    actionTaken: string;
    success: boolean;
    recoveryTimeMs: number;
    details?: Record<string, unknown>;
}
export interface MTTRStats {
    errorType: ErrorType;
    totalOccurrences: number;
    successfulRecoveries: number;
    failedRecoveries: number;
    totalRecoveryTimeMs: number;
    mttrMs: number;
}
export declare const remediationActionsTotal: Counter<"status" | "error_type" | "escalation">;
export declare const mttrGauge: Gauge<"error_type">;
export declare function setBackupRpcUrls(urls: string[]): void;
export declare function getCurrentRpcUrl(): string;
export declare function getCurrentPollingInterval(): number;
export declare function getRetryQueueLength(): number;
export declare function classifyError(error: unknown): ErrorType;
export declare function remediateError(errorType: ErrorType, error: unknown, context?: Record<string, unknown>): Promise<RemediationRecord>;
export declare function getRemediationHistory(limit?: number): RemediationRecord[];
export declare function getMTTRStats(): MTTRStats[];
export declare function clearRemediationHistory(): void;
//# sourceMappingURL=remediation.d.ts.map