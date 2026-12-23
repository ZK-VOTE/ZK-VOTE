/**
 * Structured logger with PII/sensitive-data redaction.
 *
 * Security fix (ZV-083): detailedLevels (debug bypass) is now disabled in
 * production so pattern-based redaction (Stellar addresses, IPs, tx hashes,
 * IPFS CIDs) is never skipped regardless of log level.  Even outside
 * production, pattern-based redaction always runs on string values — only the
 * field-name exclusion list was relaxed in development to aid debugging.
 */
export type LogLevel = "debug" | "info" | "warn" | "error";
export interface LogMeta {
    [key: string]: unknown;
}
export interface RequestContext {
    requestId: string;
    method?: string;
    path?: string;
    userId?: string;
}
export interface RedactionPolicy {
    /**
     * Field names (case-insensitive substring match) that are always fully
     * redacted regardless of log level.
     */
    redactedFields: string[];
    /**
     * Log levels at which field-name redaction is relaxed.  MUST be empty in
     * production — set by IS_PRODUCTION guard below.
     */
    detailedLevels: LogLevel[];
    /** Maximum string length before truncation. */
    maxStringLength: number;
}
export declare function setRedactionPolicy(policy: Partial<RedactionPolicy>): void;
export declare function getRedactionPolicy(): RedactionPolicy;
export declare function hashIp(ip: string): string;
/**
 * Redact a log metadata object.
 *
 * Rules:
 * 1. Fields whose names match `redactedFields` are always replaced with
 *    `[REDACTED]`, regardless of log level or policy.
 * 2. String values are always pattern-scanned (Stellar addresses, IPs, etc.),
 *    even in detailed/debug mode — this is the production-safety fix.
 * 3. In non-production, debug-level logs relax the *field-name* exclusion so
 *    developers can see unredacted values, but pattern redaction still applies.
 */
export declare function redact(meta: LogMeta, level?: LogLevel): LogMeta;
export declare function runWithContext<T>(context: RequestContext, fn: () => T): T;
export declare function getRequestContext(): RequestContext | undefined;
export declare function log(level: LogLevel, event: string, meta?: LogMeta): void;
export declare function createLogger(defaultMeta?: LogMeta): {
    debug: (event: string, meta?: LogMeta) => void;
    info: (event: string, meta?: LogMeta) => void;
    warn: (event: string, meta?: LogMeta) => void;
    error: (event: string, meta?: LogMeta) => void;
};
/** Shared logger instance used by modules that import `{ logger }` directly. */
export declare const logger: {
    debug: (event: string, meta?: LogMeta) => void;
    info: (event: string, meta?: LogMeta) => void;
    warn: (event: string, meta?: LogMeta) => void;
    error: (event: string, meta?: LogMeta) => void;
};
//# sourceMappingURL=logger.d.ts.map