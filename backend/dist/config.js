/**
 * Environment Configuration — runtime view of the single schema (#1078).
 *
 * All environment variables are declared exactly once, in
 * `src/config-schema.ts` (`envSchema`, aliased `configSchema`). This module
 * loads dotenv files, parses that schema fail-fast (SPIKE-130), and derives the
 * frozen `config` object consumed by the rest of the backend. Startup-profile
 * helpers are owned by the schema module and re-exported here for backwards
 * compatibility with existing import sites.
 */
import dotenv from "dotenv";
import os from "node:os";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { resolveStartupProfile, STARTUP_PROFILES, } from "./config-schema.js";
// Re-exported for the historical import sites (composition root, scripts).
export { envSchema, resolveStartupProfile, STARTUP_PROFILES, configSchema, maskSecrets, detectConfigChanges, isHotReloadable, applyHotReload, } from "./config-schema.js";
const nodeEnv = process.env.NODE_ENV || "development";
// Load environment variables in order of priority (highest to lowest)
// 1. Existing process.env variables (dotenv doesn't override by default)
// 2. .env.${NODE_ENV}.local
// 3. .env.${NODE_ENV}
// 4. .env.local
// 5. .env
const envFiles = [
    `.env.${nodeEnv}.local`,
    `.env.${nodeEnv}`,
    `.env.local`,
    `.env`,
];
for (const file of envFiles) {
    const envPath = path.resolve(process.cwd(), file);
    if (fs.existsSync(envPath)) {
        dotenv.config({ path: envPath });
    }
}
// Fallback in case none existed
dotenv.config();
function parseOptionalBoolean(value) {
    return value === undefined ? undefined : value === "true";
}
// ============================================
// ENVIRONMENT SCHEMA (ZOD VALIDATION)
// ============================================
function urlListSchema(name) {
    return z
        .string()
        .optional()
        .refine((value) => !value ||
        value
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .every((s) => z.string().url().safeParse(s).success), `${name} must be a comma-separated list of URLs`);
}
/** Merge singular + plural URL env vars into a de-duplicated pool. */
function urlPool(fallback, ...values) {
    const urls = values
        .flatMap((v) => (v ? v.split(",") : []))
        .map((s) => s.trim())
        .filter(Boolean);
    return urls.length > 0 ? Array.from(new Set(urls)) : [fallback];
}
const legacyEnvSchema = z.object({
    STARTUP_PROFILE: z.enum(STARTUP_PROFILES).default("all"),
    ENABLE_RELAYER: z.enum(["true", "false"]).optional(),
    ENABLE_INDEXER: z.enum(["true", "false"]).optional(),
    ENABLE_API: z.enum(["true", "false"]).optional(),
    NODE_ENV: z
        .enum(["development", "production", "test"])
        .default("development"),
    PORT: z.coerce.number().int().positive().default(3001),
    CLUSTER_ENABLED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    CLUSTER_WORKERS: z.coerce.number().int().positive().optional(),
    WORKER_COUNT: z.coerce.number().int().positive().optional(),
    WEB_CONCURRENCY: z.coerce.number().int().positive().optional(),
    SOROBAN_RPC_URL: z.string().url().optional(),
    SOROBAN_RPC_URLS: z.string().optional(),
    NETWORK_PASSPHRASE: z.string().optional(),
    RPC_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    SHUTDOWN_DRAIN_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
    RELAYER_AUTH_TOKEN: z.string().optional(),
    RELAYER_SECRET_KEY: z.string().optional(),
    RELAYER_SECONDARY_SECRET_KEY: z.string().optional(),
    RELAYER_SECONDARY_PUBLIC_KEY: z.string().optional(),
    RELAYER_MIN_BALANCE_XLM: z.coerce.number().positive().default(5),
    RELAYER_AUTO_ROTATE_LOW_BALANCE: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    // Relayer key lifecycle (#746)
    // Notification delivery (ZV-037 / #886). Every provider is optional: an
    // unconfigured channel is simply not offered, and nothing is sent.
    NOTIFY_EMAIL_RELAY_URL: z.string().url().optional(),
    NOTIFY_EMAIL_RELAY_TOKEN: z.string().min(1).optional(),
    NOTIFY_EMAIL_FROM: z.string().min(3).default("ZK-VOTE <no-reply@zkvote.local>"),
    NOTIFY_VAPID_PUBLIC_KEY: z.string().min(1).optional(),
    NOTIFY_VAPID_PRIVATE_KEY: z.string().min(1).optional(),
    NOTIFY_VAPID_SUBJECT: z.string().min(1).default("mailto:ops@zkvote.local"),
    NOTIFY_PUBLIC_URL: z.string().url().default("http://localhost:3000"),
    NOTIFY_SUBSCRIPTION_TTL_DAYS: z.coerce.number().int().positive().default(180),
    NOTIFY_BATCH_SIZE: z.coerce.number().int().positive().max(500).default(50),
    NOTIFY_MAX_ATTEMPTS: z.coerce.number().int().positive().max(20).default(5),
    RELAYER_ROTATION_DRAIN_WINDOW_MS: z.coerce.number().int().min(0).default(300000),
    RELAYER_ROTATION_MIN_FUNDING_XLM: z.coerce.number().min(0).default(10),
    RELAYER_KEY_MAX_AGE_DAYS: z.coerce.number().positive().default(90),
    RELAYER_COMPROMISE_SLO_SECONDS: z.coerce.number().positive().default(300),
    RELAYER_COMPROMISE_COOLDOWN_MS: z.coerce.number().int().min(0).default(600000),
    RELAYER_SWEEP_SAFE_ACCOUNT: z
        .string()
        .regex(/^G[A-Z2-7]{55}$/, "RELAYER_SWEEP_SAFE_ACCOUNT must be a Stellar G... account")
        .optional(),
    RELAYER_SIGNING_TIERS_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    RELAYER_TIER_LIMITS: z.string().optional(),
    RELAYER_COSIGNER_KEYS: z.string().optional(),
    RELAYER_BREAK_GLASS_SECRET: z.string().min(32).optional(),
    FRIENDBOT_URL: z.string().url().optional(),
    RELAYER_SIGNER_TYPE: z
        .enum(["local", "aws_kms", "gcp_kms", "pkcs11", "threshold"])
        .default("local"),
    RELAYER_PUBLIC_KEY: z.string().optional(),
    RELAYER_THRESHOLD_PARTICIPANTS: z.string().optional(),
    KMS_KEY_ID: z.string().optional(),
    KMS_REGION: z.string().optional(),
    KMS_PROVIDER: z.string().optional(),
    AUTH_MASTER_KEY: z.string().optional(),
    TOKEN_ROTATION_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    TOKEN_ROTATION_INTERVAL_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(2592000000),
    TOKEN_ROTATION_TRANSITION_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(172800000),
    DEFAULT_TOKEN_LIFETIME_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(5184000000),
    TOKEN_AUDIT_LOG_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    VOTING_CONTRACT_ID: z.string().min(1).optional(),
    TREE_CONTRACT_ID: z.string().min(1).optional(),
    COMMENTS_CONTRACT_ID: z.string().min(1).optional(),
    DAO_REGISTRY_CONTRACT_ID: z.string().min(1).optional(),
    MEMBERSHIP_SBT_CONTRACT_ID: z.string().min(1).optional(),
    BRIDGE_CONTRACT_ID: z.string().min(1).optional(),
    /** Path to bridge circuit verification_key.json used by POST /bridge/vote */
    BRIDGE_VKEY_PATH: z.string().min(1).optional(),
    // EVM side of the bridge relayer (ZV-038 / #887). The relay loop runs only
    // when both the RPC URL and the Bridge.sol address are set.
    BRIDGE_EVM_RPC_URL: z.string().url().optional(),
    BRIDGE_EVM_CONTRACT_ADDRESS: z
        .string()
        .regex(/^0x[0-9a-fA-F]{40}$/, "must be a 0x-prefixed 20-byte address")
        .optional(),
    BRIDGE_EVM_CONFIRMATIONS: z.coerce.number().int().min(0).default(12),
    BRIDGE_EVM_START_BLOCK: z.coerce.number().int().min(0).default(0),
    BRIDGE_EVM_MAX_BLOCK_RANGE: z.coerce.number().int().positive().default(2000),
    BRIDGE_RELAY_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
    /** Salt mixed into IP hashes so truncated SHA-256 is not rainbow-tableable */
    IP_HASH_SALT: z.string().default(""),
    CIRCUIT_REGISTRY_CONTRACT_ID: z.string().min(1).optional(),
    REWARDS_CONTRACT_ID: z.string().min(1).optional(),
    TREASURY_CONTRACT_ID: z.string().min(1).optional(),
    USDC_ISSUER: z.string().optional(),
    EURC_ISSUER: z.string().optional(),
    HORIZON_URL: z.string().url().optional(),
    ANCHOR_USDC_URL: z.string().url().optional(),
    ANCHOR_EURC_URL: z.string().url().optional(),
    // Endpoint pools (#745): comma-separated, tried in health-weighted order.
    // The singular *_URL stays the first member for backward compatibility.
    HORIZON_URLS: urlListSchema("HORIZON_URLS"),
    ANCHOR_USDC_URLS: urlListSchema("ANCHOR_USDC_URLS"),
    ANCHOR_EURC_URLS: urlListSchema("ANCHOR_EURC_URLS"),
    ENDPOINT_MAX_FINALITY_LAG_LEDGERS: z.coerce.number().int().min(0).default(5),
    ENDPOINT_HEALTH_INTERVAL_MS: z.coerce.number().int().positive().default(15000),
    ENDPOINT_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    ENDPOINT_RETRY_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(3),
    ENDPOINT_RETRY_BASE_MS: z.coerce.number().int().positive().default(200),
    ENDPOINT_RETRY_MAX_MS: z.coerce.number().int().positive().default(5000),
    ENDPOINT_RETRY_BUDGET_RATIO: z.coerce.number().min(0).max(1).default(0.2),
    ENDPOINT_ARBITRATION_QUORUM: z.coerce.number().int().min(1).default(2),
    SOROSWAP_API: z.string().url().optional(),
    SOROSWAP_CONTRACT_ID: z
        .string()
        .regex(/^C[A-Z2-7]{55}$/, "SOROSWAP_CONTRACT_ID must be a Stellar C... contract id")
        .optional(),
    VOTING_VK_VERSION: z.coerce.number().int().optional(),
    CORS_ORIGIN: z.string().optional(),
    CORS_ORIGINS: z.string().optional(),
    OTEL_EXPORTER_OTLP_ENDPOINT: z.string().url().optional(),
    OTEL_SERVICE_NAME: z.string().min(1).default("zkvote-relayer"),
    OTEL_SDK_DISABLED: z.enum(["true", "false"]).default("false").transform((v) => v === "true"),
    OTEL_EXPORT_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
    LOG_CLIENT_IP: z.enum(["plain", "hash"]).optional(),
    LOG_REQUEST_BODY: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    STRIP_REQUEST_BODIES: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    // Reject /vote without a wallet-session binding (#750). Off by default so
    // the backend can ship before the frontend that sends it.
    VOTE_SESSION_REQUIRED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    LOG_SAMPLE_RATE: z.coerce.number().min(0).max(1).optional(),
    RELAYER_GENERIC_ERRORS: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    HEALTH_EXPOSE_DETAILS: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    HEALTHCHECK_PING: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    // Logging Sampling
    LOG_SAMPLING_RATE: z.coerce.number().min(0).max(1).default(0.1),
    LOG_SAMPLING_ERROR_RATE: z.coerce.number().min(0).max(1).default(1.0),
    LOG_SAMPLING_SLOW_RATE: z.coerce.number().min(0).max(1).default(1.0),
    LOG_SLOW_THRESHOLD_MS: z.coerce.number().int().positive().default(1000),
    LOG_BODY_MAX_CHARS: z.coerce.number().int().positive().default(2000),
    // Hot-Reload
    HOT_RELOAD_ENABLED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    INDEXER_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    INDEXER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(5000),
    DAO_SYNC_INTERVAL_MS: z.coerce.number().int().positive().default(30000),
    MEMBERSHIP_SYNC_INTERVAL_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(600000),
    PINATA_JWT: z.string().optional(),
    PINATA_GATEWAY: z.string().optional(),
    IPFS_SUBDOMAIN: z.string().optional(),
    IPFS_BACKUP_DIR: z.string().default("./data/ipfs-backup"),
    WEB3_STORAGE_TOKEN: z.string().optional(),
    PIN_VERIFY_INTERVAL_MS: z.coerce.number().int().positive().default(3600000),
    PIN_ALERT_THRESHOLD: z.coerce.number().int().positive().default(3),
    PIN_AUTO_REPIN: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    POW_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    POW_DIFFICULTY: z.coerce.number().int().positive().default(20),
    POW_CHALLENGE_TTL_MS: z.coerce.number().int().positive().default(300000),
    COMMITMENT_RATE_LIMIT: z.coerce.number().int().positive().default(5),
    COMMITMENT_RATE_WINDOW_MS: z.coerce.number().int().positive().default(60000),
    // #371: per-member commitment registration rate limit (relayer route).
    // Mirrors the on-chain per-member cooldown in the membership-tree contract.
    COMMITMENT_REGISTRATION_RATE_LIMIT: z.coerce
        .number()
        .int()
        .positive()
        .default(5),
    COMMITMENT_REGISTRATION_RATE_WINDOW_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(60000),
    FLAG_THRESHOLD: z.coerce.number().int().positive().default(3),
    FLAG_POW_DIFFICULTY: z.coerce.number().int().positive().default(10),
    TTL_RENEWAL_INTERVAL_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(604800000),
    TTL_RENEWAL_THRESHOLD_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(1209600000),
    TTL_GRACE_PERIOD_MS: z.coerce.number().int().positive().default(259200000),
    TTL_BATCH_SIZE: z.coerce.number().int().positive().default(5),
    TTL_CHECK_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    TTL_COST_TRACKING_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    TTL_MAX_FEE: z.string().default("1000000"),
    TTL_SLIPPAGE_LEDGERS: z.coerce.number().int().positive().default(8640),
    // Membership SBT transfer-attempt monitoring (#357)
    SBT_TRANSFER_WATCH_INTERVAL_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(300000), // 5 minutes
    ADMIN_ALERT_WEBHOOK_URL: z.string().url().optional(),
    BACKUP_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
    BACKUP_S3_BUCKET: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    // Encrypted relay DB snapshots (#359)
    BACKUP_ENCRYPTION_ENABLED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    BACKUP_ENCRYPTION_AUTO_INIT: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    BACKUP_ENCRYPTION_KEY: z.string().optional(),
    BACKUP_ENCRYPTION_KEY_FILE: z.string().optional(),
    BACKUP_KEY_RING_DIR: z.string().optional(),
    BACKUP_RETENTION_COUNT: z.coerce.number().int().positive().default(10),
    ARCHIVAL_AGE_DAYS: z.coerce.number().int().positive().default(90),
    ARCHIVAL_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
    ARCHIVE_RETENTION_DAYS: z.coerce.number().int().positive().default(365),
    AUDIT_LOG_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
    AUDIT_LOG_ROTATION_INTERVAL_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(86400000),
    AUDIT_LOG_ARCHIVE_DIR: z.string().default("./data/audit-archive"),
    // Dedicated Stellar account that publishes audit chain heads (#1098).
    AUDIT_ANCHOR_SECRET_KEY: z.string().optional(),
    AUDIT_ANCHOR_INTERVAL_MS: z.coerce.number().int().positive().default(3600000),
    MAX_PROOF_AGE_SECONDS: z.coerce.number().int().positive().default(300),
    REQUIRE_CLIENT_CERT: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    WALLET_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(5),
    WALLET_RATE_LIMIT_WINDOW_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(60000),
    // Shared (cross-replica) token-bucket limiter. A signed membership token is
    // keyed by HMAC of this secret; without it, IP is only a weak fallback.
    RATE_LIMIT_TOKEN_HMAC_SECRET: z.string().min(16).optional(),
    RATE_LIMIT_OVERRIDES_JSON: z.string().optional(),
    RATE_LIMIT_STORE: z.enum(["memory", "database"]).default("memory"),
    // DAO factory saga: real transaction-status polling (no simulated sleeps).
    FACTORY_CONTRACT_ID: z.string().optional(),
    FACTORY_TX_POLL_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
    FACTORY_TX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1_000),
    // Fail closed: mock VK fallbacks are rejected unless explicitly enabled.
    CIRCUIT_REGISTRY_ALLOW_MOCK: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    RELAYER_PUBLIC_KEY: z.string().default(""),
    MAX_SPONSORED_FEE_STROOPS: z.coerce
        .number()
        .int()
        .positive()
        .max(1_000_000)
        .default(100000),
    CIRCUIT_BREAKER_RPC_FAILURE_THRESHOLD: z.coerce
        .number()
        .int()
        .positive()
        .default(5),
    CIRCUIT_BREAKER_RPC_RESET_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(30000),
    CIRCUIT_BREAKER_PINATA_FAILURE_THRESHOLD: z.coerce
        .number()
        .int()
        .positive()
        .default(5),
    CIRCUIT_BREAKER_PINATA_RESET_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(30000),
    CIRCUIT_BREAKER_GATEWAY_FAILURE_THRESHOLD: z.coerce
        .number()
        .int()
        .positive()
        .default(5),
    CIRCUIT_BREAKER_GATEWAY_RESET_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(30000),
    MEMORY_MONITOR_INTERVAL_MS: z.coerce.number().int().positive().default(60000),
    MEMORY_LIMIT_MB: z.coerce.number().int().positive().default(512),
    MEMORY_WARN_RATIO: z.coerce.number().min(0).max(1).default(0.8),
    MEMORY_CRITICAL_RATIO: z.coerce.number().min(0).max(1).default(0.95),
    MEMORY_AUTO_RESTART: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    MAX_CACHED_DAOS: z.coerce.number().int().positive().default(5000),
    DB_QUERY_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(500),
    DB_BACKEND: z.enum(["sqlite", "postgres", "spanner"]).default("sqlite"),
    DATABASE_URL: z.string().optional(),
    DB_DUAL_WRITE: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    DB_DUAL_WRITE_URL: z.string().optional(),
    DB_DUAL_WRITE_STRICT: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    // `repository` routes hot-path writes through the Kysely repository layer;
    // `legacy` keeps the historical raw prepares until parity is proven.
    DB_WRITE_CUTOVER: z.enum(["legacy", "repository"]).default("legacy"),
    DB_BUSY_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    DB_CHECKPOINT_INTERVAL_MS: z.coerce.number().int().positive().default(60000),
    DB_CHECKPOINT_TRANSACTION_COUNT: z.coerce
        .number()
        .int()
        .positive()
        .default(1000),
    DB_WAL_WARNING_THRESHOLD_BYTES: z.coerce
        .number()
        .int()
        .positive()
        .default(104857600),
    DB_BACKUP_INTERVAL_MS: z.coerce.number().int().positive().default(3600000),
    DB_RETRY_COUNT: z.coerce.number().int().positive().default(5),
    DB_RETRY_BASE_DELAY_MS: z.coerce.number().int().positive().default(50),
    DB_RETRY_MAX_DELAY_MS: z.coerce.number().int().positive().default(2000),
    // Submit Queue (for bounded concurrency and backpressure)
    SUBMIT_QUEUE_MAX_DEPTH: z.coerce.number().int().positive().default(100),
    SUBMIT_QUEUE_ITEM_TIMEOUT_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(120000), // 2 minutes
    // RPC Concurrency Limits
    RPC_MAX_CONCURRENT_REQUESTS: z.coerce.number().int().positive().default(10),
    // Cache TTLs (for memory bounding)
    NULLIFIER_CACHE_TTL_MS: z.coerce.number().int().positive().default(600000), // 10 minutes
    PROOF_CACHE_TTL_MS: z.coerce.number().int().positive().default(600000), // 10 minutes
    MEMBERSHIP_CACHE_TTL_MS: z.coerce.number().int().positive().default(300000), // 5 minutes
    NULLIFIER_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(10000),
    PROOF_CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(5000),
    MAX_SEQUENCE_RETRY_ATTEMPTS: z.coerce.number().int().positive().default(1),
    VOTE_SUBMISSION_PENDING_TTL_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(300000),
    VOTE_QUEUE_MAX_DEPTH: z.coerce.number().int().positive().default(100),
    RELAYER_TEST_MODE: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    // Transaction confirmation queue (#172): confirmation polling is delegated
    // to a single background worker that polls with exponential backoff + jitter.
    CONFIRMATION_QUEUE_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v === "true"),
    CONFIRMATION_INITIAL_DELAY_MS: z.coerce.number().int().positive().default(2000),
    CONFIRMATION_MAX_DELAY_MS: z.coerce.number().int().positive().default(30000),
    CONFIRMATION_MAX_WAIT_MS: z.coerce.number().int().positive().default(60000),
    CONFIRMATION_BACKOFF_FACTOR: z.coerce.number().min(1).default(2),
    CONFIRMATION_JITTER_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    CONFIRMATION_RESULT_CACHE_TTL_MS: z.coerce.number().int().positive().default(300000),
    // WebSocket confirmation notifications (#172)
    CONFIRMATION_WS_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    CONFIRMATION_WS_PATH: z.string().default("/ws/confirmations"),
    // Multi-tenant resource isolation & quota enforcement (#307)
    QUOTA_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
    QUOTA_DEFAULT_RATE_LIMIT: z.coerce.number().int().positive().default(100),
    QUOTA_DEFAULT_RATE_WINDOW_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(60000),
    QUOTA_DEFAULT_LEDGER_LIMIT: z.coerce.number().int().positive().default(1000),
    QUOTA_DEFAULT_STORAGE_LIMIT_BYTES: z.coerce
        .number()
        .int()
        .positive()
        .default(104857600), // 100MB
    QUOTA_DEFAULT_QUEUE_DEPTH: z.coerce.number().int().positive().default(20),
    QUOTA_ABUSE_ALERT_THRESHOLD: z.coerce.number().int().positive().default(3),
    QUOTA_ABUSE_ALERT_WINDOW_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(60000),
    QUOTA_OVERAGE_JSON: z.string().optional(),
});
function validateBootEnv() {
    const parseResult = legacyEnvSchema.safeParse(process.env);
    if (!parseResult.success) {
        const errors = parseResult.error.issues.map((issue) => {
            const field = issue.path.join(".");
            return `  ${field}: ${issue.message}`;
        });
        console.error(JSON.stringify({
            level: "error",
            event: "invalid_environment_config",
            errorCount: errors.length,
        }));
        console.error("\nInvalid environment configuration:");
        errors.forEach((e) => console.error(e));
        console.error("\nRun ./scripts/init-local.sh to generate backend/.env or configure your environment variables.");
        process.exit(1);
    }
    return parseResult.data;
}
// Validate environment on module load
const validatedEnv = validateBootEnv();
/** Role flags derived from STARTUP_PROFILE + explicit ENABLE_* overrides. */
const resolvedStartupProfile = resolveStartupProfile({
    profile: validatedEnv.STARTUP_PROFILE,
    enableRelayer: parseOptionalBoolean(validatedEnv.ENABLE_RELAYER),
    enableIndexer: parseOptionalBoolean(validatedEnv.ENABLE_INDEXER),
    enableApi: parseOptionalBoolean(validatedEnv.ENABLE_API),
});
// ============================================
// VALIDATION HELPERS
// ============================================
/**
 * Validate Stellar contract ID format
 */
export function isValidContractId(contractId) {
    if (typeof contractId !== "string")
        return false;
    // Stellar contract IDs are 56-character C-addresses
    if (contractId.length !== 56)
        return false;
    if (!contractId.startsWith("C"))
        return false;
    // Base32 alphabet (uppercase)
    return /^C[A-Z2-7]{55}$/.test(contractId);
}
// ============================================
// CONFIGURATION
// ============================================
export const config = {
    // Environment
    NODE_ENV: validatedEnv.NODE_ENV,
    // Startup profile (#358 follow-up). `all` keeps legacy behaviour: relayer,
    // indexer and API are all started in a single process.
    startupProfile: resolvedStartupProfile.profile,
    enableRelayer: resolvedStartupProfile.enableRelayer,
    enableIndexer: resolvedStartupProfile.enableIndexer,
    enableApi: resolvedStartupProfile.enableApi,
    // Server
    port: validatedEnv.PORT,
    otelExporterOtlpEndpoint: validatedEnv.OTEL_EXPORTER_OTLP_ENDPOINT,
    otelServiceName: validatedEnv.OTEL_SERVICE_NAME,
    otelSdkDisabled: validatedEnv.OTEL_SDK_DISABLED,
    otelExportTimeoutMs: validatedEnv.OTEL_EXPORT_TIMEOUT_MS,
    // Clustering
    clusterEnabled: validatedEnv.CLUSTER_ENABLED,
    clusterWorkers: Math.max(1, validatedEnv.CLUSTER_WORKERS ||
        validatedEnv.WORKER_COUNT ||
        validatedEnv.WEB_CONCURRENCY ||
        (typeof os.availableParallelism === "function"
            ? os.availableParallelism()
            : os.cpus().length) ||
        2),
    // Soroban RPC
    rpcUrl: validatedEnv.SOROBAN_RPC_URL || "http://localhost:8000/soroban/rpc",
    rpcUrls: validatedEnv.SOROBAN_RPC_URLS
        ? validatedEnv.SOROBAN_RPC_URLS.split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [validatedEnv.SOROBAN_RPC_URL || "http://localhost:8000/soroban/rpc"],
    networkPassphrase: validatedEnv.NETWORK_PASSPHRASE || "Standalone Network ; February 2017",
    rpcTimeoutMs: validatedEnv.RPC_TIMEOUT_MS,
    shutdownDrainTimeoutMs: validatedEnv.SHUTDOWN_DRAIN_TIMEOUT_MS,
    // Authentication (read from env as fallback; see getSecret() for dynamic retrieval)
    relayerAuthToken: validatedEnv.RELAYER_AUTH_TOKEN,
    relayerSecretKey: validatedEnv.RELAYER_SECRET_KEY,
    relayerSecondarySecretKey: validatedEnv.RELAYER_SECONDARY_SECRET_KEY,
    relayerSecondaryPublicKey: validatedEnv.RELAYER_SECONDARY_PUBLIC_KEY,
    relayerMinBalanceXlm: validatedEnv.RELAYER_MIN_BALANCE_XLM,
    relayerAutoRotateLowBalance: validatedEnv.RELAYER_AUTO_ROTATE_LOW_BALANCE,
    // Relayer key lifecycle (#746)
    relayerRotationDrainWindowMs: validatedEnv.RELAYER_ROTATION_DRAIN_WINDOW_MS,
    relayerRotationMinFundingXlm: validatedEnv.RELAYER_ROTATION_MIN_FUNDING_XLM,
    relayerKeyMaxAgeDays: validatedEnv.RELAYER_KEY_MAX_AGE_DAYS,
    relayerCompromiseSloSeconds: validatedEnv.RELAYER_COMPROMISE_SLO_SECONDS,
    relayerCompromiseCooldownMs: validatedEnv.RELAYER_COMPROMISE_COOLDOWN_MS,
    relayerSweepSafeAccount: validatedEnv.RELAYER_SWEEP_SAFE_ACCOUNT,
    relayerSigningTiersEnabled: validatedEnv.RELAYER_SIGNING_TIERS_ENABLED,
    relayerTierLimits: validatedEnv.RELAYER_TIER_LIMITS,
    relayerCosignerKeys: validatedEnv.RELAYER_COSIGNER_KEYS,
    relayerBreakGlassSecret: validatedEnv.RELAYER_BREAK_GLASS_SECRET,
    friendbotUrl: validatedEnv.FRIENDBOT_URL,
    relayerSignerType: validatedEnv.RELAYER_SIGNER_TYPE,
    relayerPublicKey: validatedEnv.RELAYER_PUBLIC_KEY,
    relayerThresholdParticipants: validatedEnv.RELAYER_THRESHOLD_PARTICIPANTS,
    kmsKeyId: validatedEnv.KMS_KEY_ID,
    kmsRegion: validatedEnv.KMS_REGION,
    kmsProvider: validatedEnv.KMS_PROVIDER,
    // Decentralized relay network (MPC submitter + cover traffic). Every knob is
    // declared in envSchema (#1078) so it is never silently undefined.
    decentralizedRelayEnabled: validatedEnv.DECENTRALIZED_RELAY_ENABLED,
    mpcQuorumSize: validatedEnv.MPC_QUORUM_SIZE,
    mpcRelayNodeUrls: validatedEnv.MPC_RELAY_NODE_URLS
        ? validatedEnv.MPC_RELAY_NODE_URLS.split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : [],
    relayQuorumSize: validatedEnv.RELAY_QUORUM_SIZE,
    coverTrafficEnabled: validatedEnv.COVER_TRAFFIC_ENABLED,
    coverTrafficIntervalMs: validatedEnv.COVER_TRAFFIC_INTERVAL_MS,
    coverTrafficBatchSize: validatedEnv.COVER_TRAFFIC_BATCH_SIZE,
    missingVoteMonitorIntervalMs: validatedEnv.MISSING_VOTE_MONITOR_INTERVAL_MS,
    missingVoteMonitorThreshold: validatedEnv.MISSING_VOTE_MONITOR_THRESHOLD,
    missingVoteAlertThresholdMs: validatedEnv.MISSING_VOTE_ALERT_THRESHOLD_MS,
    anonymousSubmissionEnabled: validatedEnv.ANONYMOUS_SUBMISSION_ENABLED,
    // Master key for token management endpoints (REQUIRED - must be at least 32 chars)
    authMasterKey: validatedEnv.AUTH_MASTER_KEY,
    // Token rotation configuration
    tokenRotationEnabled: validatedEnv.TOKEN_ROTATION_ENABLED,
    tokenRotationIntervalMs: validatedEnv.TOKEN_ROTATION_INTERVAL_MS,
    tokenRotationTransitionMs: validatedEnv.TOKEN_ROTATION_TRANSITION_MS,
    defaultTokenLifetimeMs: validatedEnv.DEFAULT_TOKEN_LIFETIME_MS,
    // Audit logging
    tokenAuditLogEnabled: validatedEnv.TOKEN_AUDIT_LOG_ENABLED,
    // Contract IDs — read from the validated schema, never raw process.env,
    // so an undeclared read cannot slip back in (#1078).
    votingContractId: validatedEnv.VOTING_CONTRACT_ID,
    treeContractId: validatedEnv.TREE_CONTRACT_ID,
    commentsContractId: validatedEnv.COMMENTS_CONTRACT_ID,
    daoRegistryContractId: validatedEnv.DAO_REGISTRY_CONTRACT_ID,
    membershipSbtContractId: validatedEnv.MEMBERSHIP_SBT_CONTRACT_ID,
    bridgeContractId: validatedEnv.BRIDGE_CONTRACT_ID,
    bridgeVkeyPath: validatedEnv.BRIDGE_VKEY_PATH,
    bridgeEvm: {
        rpcUrl: validatedEnv.BRIDGE_EVM_RPC_URL ?? null,
        contractAddress: validatedEnv.BRIDGE_EVM_CONTRACT_ADDRESS ?? null,
        confirmations: validatedEnv.BRIDGE_EVM_CONFIRMATIONS,
        startBlock: validatedEnv.BRIDGE_EVM_START_BLOCK,
        maxBlockRange: validatedEnv.BRIDGE_EVM_MAX_BLOCK_RANGE,
        relayMaxAttempts: validatedEnv.BRIDGE_RELAY_MAX_ATTEMPTS,
    },
    ipHashSalt: validatedEnv.IP_HASH_SALT,
    circuitRegistryContractId: validatedEnv.CIRCUIT_REGISTRY_CONTRACT_ID,
    rewardsContractId: validatedEnv.REWARDS_CONTRACT_ID,
    treasuryContractId: validatedEnv.TREASURY_CONTRACT_ID,
    tokenContractId: validatedEnv.TOKEN_CONTRACT_ID,
    usdcIssuer: validatedEnv.USDC_ISSUER || "GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
    eurcIssuer: validatedEnv.EURC_ISSUER || "GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
    horizonUrl: validatedEnv.HORIZON_URL || "https://horizon-testnet.stellar.org",
    anchorUsdcUrl: validatedEnv.ANCHOR_USDC_URL || "https://anchor.circle.com",
    anchorEurcUrl: validatedEnv.ANCHOR_EURC_URL || "https://anchor.eurc.circle.com",
    // Endpoint pools (#745). The singular URL, when set, is always a member.
    horizonUrls: urlPool("https://horizon-testnet.stellar.org", validatedEnv.HORIZON_URL, validatedEnv.HORIZON_URLS),
    anchorUsdcUrls: urlPool("https://anchor.circle.com", validatedEnv.ANCHOR_USDC_URL, validatedEnv.ANCHOR_USDC_URLS),
    anchorEurcUrls: urlPool("https://anchor.eurc.circle.com", validatedEnv.ANCHOR_EURC_URL, validatedEnv.ANCHOR_EURC_URLS),
    endpointMaxFinalityLagLedgers: validatedEnv.ENDPOINT_MAX_FINALITY_LAG_LEDGERS,
    endpointHealthIntervalMs: validatedEnv.ENDPOINT_HEALTH_INTERVAL_MS,
    endpointRequestTimeoutMs: validatedEnv.ENDPOINT_REQUEST_TIMEOUT_MS,
    endpointRetryMaxAttempts: validatedEnv.ENDPOINT_RETRY_MAX_ATTEMPTS,
    endpointRetryBaseMs: validatedEnv.ENDPOINT_RETRY_BASE_MS,
    endpointRetryMaxMs: validatedEnv.ENDPOINT_RETRY_MAX_MS,
    endpointRetryBudgetRatio: validatedEnv.ENDPOINT_RETRY_BUDGET_RATIO,
    endpointArbitrationQuorum: validatedEnv.ENDPOINT_ARBITRATION_QUORUM,
    soroswapApi: validatedEnv.SOROSWAP_API || "https://api.soroswap.finance/quote",
    // Soroswap fallback is disabled unless the exact router contract is pinned.
    soroswapContractId: validatedEnv.SOROSWAP_CONTRACT_ID,
    // VK Version: schema default is 0 = auto-detect; normalize to undefined so
    // consumers keep treating "unset" and "0" identically (#1078).
    staticVkVersion: validatedEnv.VOTING_VK_VERSION > 0 ? validatedEnv.VOTING_VK_VERSION : undefined,
    // CORS
    corsOrigins: (validatedEnv.CORS_ORIGIN || validatedEnv.CORS_ORIGINS)
        ? (validatedEnv.CORS_ORIGIN || validatedEnv.CORS_ORIGINS).split(",")
            .map((origin) => origin.trim())
            .filter(Boolean)
        : ["*"],
    corsAllowedMethods: ["GET", "POST", "OPTIONS"],
    corsAllowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-CSRF-Token",
    ],
    corsMaxAge: 3600,
    // Logging
    logClientIp: validatedEnv.LOG_CLIENT_IP,
    logRequestBody: validatedEnv.LOG_REQUEST_BODY,
    stripRequestBodies: validatedEnv.STRIP_REQUEST_BODIES,
    voteSessionRequired: validatedEnv.VOTE_SESSION_REQUIRED,
    voteAuthChainId: validatedEnv.VOTE_AUTH_CHAIN_ID,
    logSampleRate: validatedEnv.LOG_SAMPLE_RATE,
    genericErrors: validatedEnv.RELAYER_GENERIC_ERRORS,
    healthExposeDetails: validatedEnv.HEALTH_EXPOSE_DETAILS,
    healthcheckPing: validatedEnv.HEALTHCHECK_PING,
    // Logging Sampling
    logSamplingRate: validatedEnv.LOG_SAMPLING_RATE,
    logSamplingErrorRate: validatedEnv.LOG_SAMPLING_ERROR_RATE,
    logSamplingSlowRate: validatedEnv.LOG_SAMPLING_SLOW_RATE,
    logSlowThresholdMs: validatedEnv.LOG_SLOW_THRESHOLD_MS,
    logBodyMaxChars: validatedEnv.LOG_BODY_MAX_CHARS,
    // Hot-Reload
    hotReloadEnabled: validatedEnv.HOT_RELOAD_ENABLED,
    // Event Indexer
    indexerEnabled: validatedEnv.INDEXER_ENABLED,
    indexerPollIntervalMs: validatedEnv.INDEXER_POLL_INTERVAL_MS,
    // DAO Sync
    daoSyncIntervalMs: validatedEnv.DAO_SYNC_INTERVAL_MS,
    // Membership Sync
    membershipSyncIntervalMs: validatedEnv.MEMBERSHIP_SYNC_INTERVAL_MS,
    // IPFS/Pinata (read from env as fallback; see getSecret() for dynamic retrieval)
    pinataJwt: validatedEnv.PINATA_JWT,
    pinataGateway: validatedEnv.PINATA_GATEWAY,
    ipfsEnabled: !!validatedEnv.PINATA_JWT,
    ipfsSubdomain: validatedEnv.IPFS_SUBDOMAIN,
    ipfsQuarantineDir: validatedEnv.IPFS_QUARANTINE_DIR,
    // IPFS Pin Redundancy
    ipfsBackupDir: validatedEnv.IPFS_BACKUP_DIR,
    web3StorageToken: validatedEnv.WEB3_STORAGE_TOKEN,
    pinVerifyIntervalMs: validatedEnv.PIN_VERIFY_INTERVAL_MS,
    pinAlertThreshold: validatedEnv.PIN_ALERT_THRESHOLD,
    pinAutoRepin: validatedEnv.PIN_AUTO_REPIN,
    // Anti-spam: proof-of-work
    powEnabled: validatedEnv.POW_ENABLED,
    powDifficulty: validatedEnv.POW_DIFFICULTY,
    powChallengeTtlMs: validatedEnv.POW_CHALLENGE_TTL_MS,
    // Anti-spam: per-commitment rate limiting
    commitmentRateLimit: validatedEnv.COMMITMENT_RATE_LIMIT,
    commitmentRateWindowMs: validatedEnv.COMMITMENT_RATE_WINDOW_MS,
    // Anti-spam: per-member commitment registration rate limiting (#371)
    commitmentRegistrationRateLimit: validatedEnv.COMMITMENT_REGISTRATION_RATE_LIMIT,
    commitmentRegistrationRateWindowMs: validatedEnv.COMMITMENT_REGISTRATION_RATE_WINDOW_MS,
    // Anti-spam: community flagging
    flagThreshold: validatedEnv.FLAG_THRESHOLD,
    flagPowDifficulty: validatedEnv.FLAG_POW_DIFFICULTY,
    // TTL Renewal Optimization
    ttlRenewalIntervalMs: validatedEnv.TTL_RENEWAL_INTERVAL_MS,
    ttlRenewalThresholdMs: validatedEnv.TTL_RENEWAL_THRESHOLD_MS,
    ttlGracePeriodMs: validatedEnv.TTL_GRACE_PERIOD_MS,
    ttlBatchSize: validatedEnv.TTL_BATCH_SIZE,
    ttlCheckEnabled: validatedEnv.TTL_CHECK_ENABLED,
    ttlCostTrackingEnabled: validatedEnv.TTL_COST_TRACKING_ENABLED,
    ttlMaxFee: validatedEnv.TTL_MAX_FEE,
    ttlSlippageLedgers: validatedEnv.TTL_SLIPPAGE_LEDGERS,
    // Membership SBT transfer-attempt monitoring (#357)
    sbtTransferWatchIntervalMs: validatedEnv.SBT_TRANSFER_WATCH_INTERVAL_MS,
    adminAlertWebhookUrl: validatedEnv.ADMIN_ALERT_WEBHOOK_URL,
    abuseSiemWebhookUrl: validatedEnv.ABUSE_SIEM_WEBHOOK_URL,
    // Backup & Archival
    backupIntervalMs: validatedEnv.BACKUP_INTERVAL_MS,
    s3Bucket: validatedEnv.BACKUP_S3_BUCKET || validatedEnv.S3_BUCKET,
    objectStorageUrl: validatedEnv.OBJECT_STORAGE_URL,
    litestreamEnabled: validatedEnv.LITESTREAM_ENABLED === "true",
    litestreamS3Bucket: validatedEnv.LITESTREAM_S3_BUCKET,
    // Encrypted relay DB snapshots (#359)
    backupEncryptionEnabled: validatedEnv.BACKUP_ENCRYPTION_ENABLED,
    backupEncryptionAutoInit: validatedEnv.BACKUP_ENCRYPTION_AUTO_INIT,
    backupEncryptionKey: validatedEnv.BACKUP_ENCRYPTION_KEY,
    backupEncryptionKeyFile: validatedEnv.BACKUP_ENCRYPTION_KEY_FILE,
    backupKeyRingDir: validatedEnv.BACKUP_KEY_RING_DIR,
    backupRetentionCount: validatedEnv.BACKUP_RETENTION_COUNT,
    archivalAgeDays: validatedEnv.ARCHIVAL_AGE_DAYS,
    archivalIntervalMs: validatedEnv.ARCHIVAL_INTERVAL_MS,
    archivalRetentionDays: validatedEnv.ARCHIVE_RETENTION_DAYS,
    // Audit log rotation and archival
    auditLogRetentionDays: validatedEnv.AUDIT_LOG_RETENTION_DAYS,
    auditLogRotationIntervalMs: validatedEnv.AUDIT_LOG_ROTATION_INTERVAL_MS,
    auditLogArchiveDir: validatedEnv.AUDIT_LOG_ARCHIVE_DIR,
    auditAnchorSecretKey: validatedEnv.AUDIT_ANCHOR_SECRET_KEY,
    auditAnchorIntervalMs: validatedEnv.AUDIT_ANCHOR_INTERVAL_MS,
    // Proof Security & Mitigations
    maxProofAgeSeconds: validatedEnv.MAX_PROOF_AGE_SECONDS,
    requireClientCert: validatedEnv.REQUIRE_CLIENT_CERT,
    walletRateLimitMax: validatedEnv.WALLET_RATE_LIMIT_MAX,
    walletRateLimitWindowMs: validatedEnv.WALLET_RATE_LIMIT_WINDOW_MS,
    rateLimitTokenHmacSecret: validatedEnv.RATE_LIMIT_TOKEN_HMAC_SECRET,
    rateLimitOverridesJson: validatedEnv.RATE_LIMIT_OVERRIDES_JSON,
    rateLimitStore: validatedEnv.RATE_LIMIT_STORE,
    factoryContractId: validatedEnv.FACTORY_CONTRACT_ID,
    factoryTxPollTimeoutMs: validatedEnv.FACTORY_TX_POLL_TIMEOUT_MS,
    factoryTxPollIntervalMs: validatedEnv.FACTORY_TX_POLL_INTERVAL_MS,
    circuitRegistryAllowMock: validatedEnv.CIRCUIT_REGISTRY_ALLOW_MOCK,
    maxSponsoredFeeStroops: validatedEnv.MAX_SPONSORED_FEE_STROOPS,
    sponsoredVoteFunction: validatedEnv.SPONSORED_VOTE_FUNCTION,
    // Circuit Breakers
    circuitBreakerRpcFailureThreshold: validatedEnv.CIRCUIT_BREAKER_RPC_FAILURE_THRESHOLD,
    circuitBreakerRpcResetMs: validatedEnv.CIRCUIT_BREAKER_RPC_RESET_MS,
    circuitBreakerPinataFailureThreshold: validatedEnv.CIRCUIT_BREAKER_PINATA_FAILURE_THRESHOLD,
    circuitBreakerPinataResetMs: validatedEnv.CIRCUIT_BREAKER_PINATA_RESET_MS,
    circuitBreakerGatewayFailureThreshold: validatedEnv.CIRCUIT_BREAKER_GATEWAY_FAILURE_THRESHOLD,
    circuitBreakerGatewayResetMs: validatedEnv.CIRCUIT_BREAKER_GATEWAY_RESET_MS,
    // Memory monitoring
    memoryMonitorIntervalMs: validatedEnv.MEMORY_MONITOR_INTERVAL_MS,
    memoryLimitMb: validatedEnv.MEMORY_LIMIT_MB,
    memoryWarnRatio: validatedEnv.MEMORY_WARN_RATIO,
    memoryCriticalRatio: validatedEnv.MEMORY_CRITICAL_RATIO,
    memoryAutoRestart: validatedEnv.MEMORY_AUTO_RESTART,
    // Cache eviction bounds
    maxCachedDaos: validatedEnv.MAX_CACHED_DAOS,
    dbQueryCacheMaxEntries: validatedEnv.DB_QUERY_CACHE_MAX_ENTRIES,
    // Pluggable Database Dialect
    dbBackend: validatedEnv.DB_BACKEND,
    databaseUrl: validatedEnv.DATABASE_URL,
    dbDualWrite: validatedEnv.DB_DUAL_WRITE,
    dbDualWriteUrl: validatedEnv.DB_DUAL_WRITE_URL,
    dbDualWriteStrict: validatedEnv.DB_DUAL_WRITE_STRICT,
    dbWriteCutover: validatedEnv.DB_WRITE_CUTOVER,
    // Database / WAL Resilience
    dbBusyTimeoutMs: validatedEnv.DB_BUSY_TIMEOUT_MS,
    dbCheckpointIntervalMs: validatedEnv.DB_CHECKPOINT_INTERVAL_MS,
    dbCheckpointTransactionCount: validatedEnv.DB_CHECKPOINT_TRANSACTION_COUNT,
    dbWalWarningThresholdBytes: validatedEnv.DB_WAL_WARNING_THRESHOLD_BYTES,
    dbBackupIntervalMs: validatedEnv.DB_BACKUP_INTERVAL_MS,
    dbRetryCount: validatedEnv.DB_RETRY_COUNT,
    dbRetryBaseDelayMs: validatedEnv.DB_RETRY_BASE_DELAY_MS,
    dbRetryMaxDelayMs: validatedEnv.DB_RETRY_MAX_DELAY_MS,
    dbSlowQueryThresholdMs: validatedEnv.DB_SLOW_QUERY_THRESHOLD_MS,
    dbExplainThresholdMs: validatedEnv.DB_EXPLAIN_THRESHOLD_MS,
    // Circuit artifact / registry locations
    circuitsBuildDir: validatedEnv.CIRCUITS_BUILD_DIR,
    registryAllowlist: validatedEnv.REGISTRY_ALLOWLIST,
    // DAO provisioning fixtures
    daoProvisioningDir: validatedEnv.DAO_PROVISIONING_DIR,
    // Proposal blackout calendar
    blackoutBufferSeconds: validatedEnv.BLACKOUT_BUFFER_SECONDS,
    blackoutOverrideToken: validatedEnv.BLACKOUT_OVERRIDE_TOKEN,
    blackoutOverrideTtlSeconds: validatedEnv.BLACKOUT_OVERRIDE_TTL_SECONDS,
    // Relay session signing / replay capture
    relaySessionPrivateKey: validatedEnv.RELAY_SESSION_PRIVATE_KEY ||
        validatedEnv.RELAYER_SESSION_PRIVATE_KEY,
    relayReplayCapture: validatedEnv.RELAY_REPLAY_CAPTURE,
    relayReplayDir: validatedEnv.RELAY_REPLAY_DIR,
    // Submit Queue
    submitQueueMaxDepth: validatedEnv.SUBMIT_QUEUE_MAX_DEPTH,
    submitQueueItemTimeoutMs: validatedEnv.SUBMIT_QUEUE_ITEM_TIMEOUT_MS,
    // RPC Concurrency
    rpcMaxConcurrentRequests: validatedEnv.RPC_MAX_CONCURRENT_REQUESTS,
    // Cache TTLs
    nullifierCacheTtlMs: validatedEnv.NULLIFIER_CACHE_TTL_MS,
    proofCacheTtlMs: validatedEnv.PROOF_CACHE_TTL_MS,
    membershipCacheTtlMs: validatedEnv.MEMBERSHIP_CACHE_TTL_MS,
    nullifierCacheMaxEntries: validatedEnv.NULLIFIER_CACHE_MAX_ENTRIES,
    proofCacheMaxEntries: validatedEnv.PROOF_CACHE_MAX_ENTRIES,
    // Sequence manager
    maxSequenceRetryAttempts: validatedEnv.MAX_SEQUENCE_RETRY_ATTEMPTS,
    // Vote submission idempotency
    voteSubmissionPendingTtlMs: validatedEnv.VOTE_SUBMISSION_PENDING_TTL_MS,
    voteQueueMaxDepth: validatedEnv.VOTE_QUEUE_MAX_DEPTH,
    // Fail closed on vote submission unless the proposal has a valid contract-bound DA root.
    daRequired: process.env.DA_REQUIRED !== "false",
    // Test mode
    testMode: validatedEnv.RELAYER_TEST_MODE,
    // Transaction confirmation queue (#172)
    confirmationQueueEnabled: validatedEnv.CONFIRMATION_QUEUE_ENABLED,
    confirmationInitialDelayMs: validatedEnv.CONFIRMATION_INITIAL_DELAY_MS,
    confirmationMaxDelayMs: validatedEnv.CONFIRMATION_MAX_DELAY_MS,
    confirmationMaxWaitMs: validatedEnv.CONFIRMATION_MAX_WAIT_MS,
    confirmationBackoffFactor: validatedEnv.CONFIRMATION_BACKOFF_FACTOR,
    confirmationJitterEnabled: validatedEnv.CONFIRMATION_JITTER_ENABLED,
    confirmationResultCacheTtlMs: validatedEnv.CONFIRMATION_RESULT_CACHE_TTL_MS,
    // WebSocket confirmation notifications (#172)
    confirmationWsEnabled: validatedEnv.CONFIRMATION_WS_ENABLED,
    confirmationWsPath: validatedEnv.CONFIRMATION_WS_PATH,
    // Multi-tenant resource isolation & quota enforcement (#307)
    quotaEnabled: validatedEnv.QUOTA_ENABLED,
    quotaDefaultRateLimit: validatedEnv.QUOTA_DEFAULT_RATE_LIMIT,
    quotaDefaultRateWindowMs: validatedEnv.QUOTA_DEFAULT_RATE_WINDOW_MS,
    quotaDefaultLedgerLimit: validatedEnv.QUOTA_DEFAULT_LEDGER_LIMIT,
    quotaDefaultStorageLimitBytes: validatedEnv.QUOTA_DEFAULT_STORAGE_LIMIT_BYTES,
    quotaDefaultQueueDepth: validatedEnv.QUOTA_DEFAULT_QUEUE_DEPTH,
    quotaAbuseAlertThreshold: validatedEnv.QUOTA_ABUSE_ALERT_THRESHOLD,
    quotaAbuseAlertWindowMs: validatedEnv.QUOTA_ABUSE_ALERT_WINDOW_MS,
    quotaOverageJson: validatedEnv.QUOTA_OVERAGE_JSON,
    // Notification delivery (ZV-037 / #886)
    notifications: {
        emailRelayUrl: validatedEnv.NOTIFY_EMAIL_RELAY_URL ?? null,
        emailRelayToken: validatedEnv.NOTIFY_EMAIL_RELAY_TOKEN ?? null,
        emailFrom: validatedEnv.NOTIFY_EMAIL_FROM,
        vapidPublicKey: validatedEnv.NOTIFY_VAPID_PUBLIC_KEY ?? null,
        vapidPrivateKey: validatedEnv.NOTIFY_VAPID_PRIVATE_KEY ?? null,
        vapidSubject: validatedEnv.NOTIFY_VAPID_SUBJECT,
        publicUrl: validatedEnv.NOTIFY_PUBLIC_URL,
        subscriptionTtlDays: validatedEnv.NOTIFY_SUBSCRIPTION_TTL_DAYS,
        batchSize: validatedEnv.NOTIFY_BATCH_SIZE,
        maxAttempts: validatedEnv.NOTIFY_MAX_ATTEMPTS,
    },
    // Malware scanning (ClamAV) for the IPFS upload pipeline
    clamav: {
        socket: validatedEnv.CLAMAV_SOCKET,
        host: validatedEnv.CLAMAV_HOST,
        port: validatedEnv.CLAMAV_PORT,
        timeoutMs: validatedEnv.CLAMAV_TIMEOUT_MS,
    },
};
export const corsOptions = {
    origin: (origin, callback) => {
        if (!origin ||
            config.corsOrigins.includes(origin) ||
            config.corsOrigins.includes("*")) {
            callback(null, true);
            return;
        }
        console.warn(JSON.stringify({
            level: "warn",
            event: "cors_origin_rejected",
            origin,
        }));
        callback(null, false);
    },
    methods: config.corsAllowedMethods,
    allowedHeaders: config.corsAllowedHeaders,
    maxAge: config.corsMaxAge,
};
// ============================================
// SIZE LIMITS
// ============================================
export const LIMITS = {
    MAX_IMAGE_SIZE: 5 * 1024 * 1024, // 5MB
    MAX_IMAGE_DIMENSION: 4096, // 4096×4096 pixels
    MAX_UPLOAD_MEMORY_LIMIT: 8 * 1024 * 1024, // 8MB memory buffer
    MAX_METADATA_SIZE: 100 * 1024, // 100KB
    MAX_PROPOSAL_BODY: 100_000, // 100KB text
    MAX_COMMENT_BODY: 10_000, // 10KB text
    MAX_JSON_BODY: 100 * 1024, // Express body limit
    IPFS_CACHE_TTL: 15 * 60 * 1000, // 15 minutes
};
// ============================================
// ALLOWED MIME TYPES
// ============================================
export const ALLOWED_IMAGE_MIMES = [
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
];
// Upload hardening options for the /ipfs/image Multer pipeline.
export const IMAGE_UPLOAD_SECURITY = {
    ENFORCE_MAGIC_BYTES: true,
    MAX_DIMENSION: LIMITS.MAX_IMAGE_DIMENSION,
    MEMORY_LIMIT: LIMITS.MAX_UPLOAD_MEMORY_LIMIT,
    STRIP_METADATA: true,
    REJECT_POLYGLOTS: true,
    MALWARE_SCAN_ENABLED: true,
    AUDIT_LOG_ENABLED: true,
};
// ============================================
// BN254 CONSTANTS
// ============================================
// BN254 field modulus (p)
export const BN254_MODULUS = BigInt("21888242871839275222246405745257275088548364400416034343698204186575808495617");
// BN254 scalar field modulus (r)
export const BN254_SCALAR_FIELD = BigInt("0x30644e72e131a029b85045b68181585d97816a916871ca8d3c208c16d87cfd47");
// ============================================
// ENVIRONMENT VALIDATION
// ============================================
/**
 * Validate required environment variables and business logic constraints.
 * Zod validates structural/type constraints on module load; this function
 * validates business logic (required fields, contract ID format, key strength).
 * Throws if validation fails.
 */
export function validateEnv() {
    const errors = [];
    const isProduction = config.NODE_ENV === "production";
    if (isProduction) {
        const corsOrigins = config.corsOrigins;
        if (corsOrigins.length === 0 || corsOrigins.includes("*")) {
            errors.push("CORS_ORIGIN must be set to explicit origins in production (no wildcards or regex)");
        }
        for (const origin of corsOrigins) {
            if (origin === "*")
                continue;
            if (origin.includes("*") || origin.includes("?") || /[\[\]{}()|]/.test(origin)) {
                errors.push(`CORS_ORIGIN contains wildcard or regex pattern: "${origin}"`);
                continue;
            }
            try {
                const parsed = new URL(origin);
                if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
                    errors.push(`CORS_ORIGIN is not a valid origin: "${origin}"`);
                }
            }
            catch {
                errors.push(`CORS_ORIGIN is not a valid origin: "${origin}"`);
            }
        }
    }
    if (!config.votingContractId)
        errors.push("VOTING_CONTRACT_ID is required");
    if (!config.treeContractId)
        errors.push("TREE_CONTRACT_ID is required");
    // The comments contract is optional in test mode (many service tests boot
    // without it); outside tests it gates the comment relay endpoints.
    if (!config.commentsContractId && !config.testMode)
        errors.push("COMMENTS_CONTRACT_ID is required");
    if (!config.relayerSecretKey)
        errors.push("RELAYER_SECRET_KEY is required");
    // AUTH_MASTER_KEY gates the token-management endpoints; it is optional in
    // test mode so service tests can boot without a master key.
    if (!config.authMasterKey && !config.testMode)
        errors.push("AUTH_MASTER_KEY is required");
    if (config.votingContractId && !isValidContractId(config.votingContractId)) {
        errors.push(`VOTING_CONTRACT_ID "${config.votingContractId}" is not a valid Stellar contract ID (must be 56-char C-address)`);
    }
    if (config.treeContractId && !isValidContractId(config.treeContractId)) {
        errors.push(`TREE_CONTRACT_ID "${config.treeContractId}" is not a valid Stellar contract ID`);
    }
    if (config.treasuryContractId && !isValidContractId(config.treasuryContractId)) {
        errors.push(`TREASURY_CONTRACT_ID "${config.treasuryContractId}" is not a valid Stellar contract ID`);
    }
    // Report missing env vars so operators notice gaps, derived from the
    // validated config object instead of raw process.env reads (#1078).
    // Critical keys abort startup; non-critical ones only warn in test mode.
    const requiredFields = [
        ["VOTING_CONTRACT_ID", config.votingContractId],
        ["TREE_CONTRACT_ID", config.treeContractId],
        ["COMMENTS_CONTRACT_ID", config.commentsContractId],
        ["RELAYER_SECRET_KEY", config.relayerSecretKey],
        ["RELAYER_AUTH_TOKEN", config.relayerAuthToken],
    ];
    const criticalKeys = [
        "VOTING_CONTRACT_ID",
        "TREE_CONTRACT_ID",
        "RELAYER_SECRET_KEY",
        "RELAYER_AUTH_TOKEN",
    ];
    const missing = requiredFields
        .filter(([, value]) => !value)
        .map(([key]) => key);
    const criticalMissing = missing.filter((k) => criticalKeys.includes(k));
    const nonCriticalMissing = missing.filter((k) => !criticalKeys.includes(k));
    if (criticalMissing.length > 0) {
        console.error(JSON.stringify({
            level: "error",
            event: "missing_env",
            missing: criticalMissing,
        }));
    }
    if (nonCriticalMissing.length > 0) {
        if (config.testMode) {
            console.warn(JSON.stringify({
                level: "warn",
                event: "missing_optional_env_in_test_mode",
                missing: nonCriticalMissing,
            }));
        }
        else {
            console.error(JSON.stringify({
                level: "error",
                event: "missing_env",
                missing: nonCriticalMissing,
            }));
            console.error("\nRun ./scripts/init-local.sh to generate backend/.env");
            process.exit(1);
        }
    }
    // Validate auth token strength (minimum 32 characters for security)
    // Skip validation in test mode since tests set short tokens for convenience
    if (config.relayerAuthToken &&
        config.relayerAuthToken.length < 32 &&
        !config.testMode) {
        errors.push("RELAYER_AUTH_TOKEN must be at least 32 characters (not in test mode)");
    }
    if (errors.length > 0) {
        console.error(JSON.stringify({
            level: "error",
            event: "env_validation_failed",
            errorCount: errors.length,
        }));
        console.error("\nEnvironment validation errors:");
        errors.forEach((e) => console.error(`  - ${e}`));
        console.error("\nRun ./scripts/init-local.sh to generate backend/.env or configure your environment variables.");
        process.exit(1);
    }
    const isProd = config.NODE_ENV === "production";
    if (!isProd &&
        config.relayerSecretKey &&
        config.relayerSecretKey.startsWith("S") &&
        config.relayerSecretKey.length === 56 &&
        !config.testMode &&
        config.relayerSecretKey !==
            "SCZANGBA5AKIA7VTJQXBDKPQOBFZD3NWKNR3CQULPSFMJUADSHWFUCS") {
        console.warn(JSON.stringify({
            level: "warn",
            event: "production_secret_in_non_prod",
        }));
        console.warn("WARNING: A valid Stellar Secret Key is being used in a non-production environment.");
    }
    // In test mode, a missing OR placeholder comments contract is allowed
    // (warned above, not fatal) so service tests can boot without one.
    if (config.commentsContractId &&
        !isValidContractId(config.commentsContractId) &&
        !config.testMode) {
        console.error(JSON.stringify({
            level: "error",
            event: "invalid_contract_id",
            var: "COMMENTS_CONTRACT_ID",
            value: config.commentsContractId,
        }));
        process.exit(1);
    }
}
/** Thrown by `validateStartupConfig` (throwable counterpart of `validateEnv`). */
export class StartupConfigError extends Error {
    errors;
    constructor(errors) {
        super(`Startup configuration validation failed: ${errors.join("; ")}`);
        this.errors = errors;
        this.name = "StartupConfigError";
    }
}
/**
 * Fail-closed startup validation. Unlike `validateEnv()` (which hard-exits for
 * backwards compatibility), this throws `StartupConfigError` so the startup
 * phase helper can record a failed `config` phase.
 *
 * Production (or any non-test-mode process) requires the keys needed to sign
 * and submit votes. `testMode` keeps the existing relaxations for optional
 * contract IDs and short auth tokens.
 */
export function validateStartupConfig(input = {}) {
    const env = input.env ?? {};
    const read = (key, fallback) => Object.prototype.hasOwnProperty.call(env, key) ? env[key] : fallback;
    const profile = resolveStartupProfile(input.profile ?? {
        profile: config.startupProfile,
        enableRelayer: config.enableRelayer,
        enableIndexer: config.enableIndexer,
        enableApi: config.enableApi,
    });
    const isProduction = input.isProduction ?? config.NODE_ENV === "production";
    const testMode = input.testMode ?? config.testMode;
    const errors = [];
    const votingContractId = read("VOTING_CONTRACT_ID", config.votingContractId);
    const treeContractId = read("TREE_CONTRACT_ID", config.treeContractId);
    const relayerSecretKey = read("RELAYER_SECRET_KEY", config.relayerSecretKey);
    const relayerAuthToken = read("RELAYER_AUTH_TOKEN", config.relayerAuthToken);
    const authMasterKey = read("AUTH_MASTER_KEY", config.authMasterKey);
    if (!testMode) {
        if (!votingContractId)
            errors.push("VOTING_CONTRACT_ID is required");
        if (!treeContractId)
            errors.push("TREE_CONTRACT_ID is required");
        if (!relayerSecretKey)
            errors.push("RELAYER_SECRET_KEY is required");
        if (!relayerAuthToken)
            errors.push("RELAYER_AUTH_TOKEN is required");
        if (profile.enableApi && !authMasterKey)
            errors.push("AUTH_MASTER_KEY is required for the API profile");
    }
    if (isProduction) {
        const corsValue = read("CORS_ORIGIN", undefined) ??
            read("CORS_ORIGINS", undefined) ??
            config.corsOrigins.join(",");
        const origins = corsValue
            .split(",")
            .map((origin) => origin.trim())
            .filter(Boolean);
        if (origins.length === 0 || origins.includes("*")) {
            errors.push("CORS_ORIGIN must be set to explicit origins in production (no wildcards)");
        }
        if (relayerAuthToken &&
            relayerAuthToken.length < 32 &&
            !testMode) {
            errors.push("RELAYER_AUTH_TOKEN must be at least 32 characters in production");
        }
    }
    if (votingContractId && !isValidContractId(votingContractId)) {
        errors.push("VOTING_CONTRACT_ID is not a valid Stellar contract ID");
    }
    if (treeContractId && !isValidContractId(treeContractId)) {
        errors.push("TREE_CONTRACT_ID is not a valid Stellar contract ID");
    }
    if (errors.length > 0)
        throw new StartupConfigError(errors);
}
//# sourceMappingURL=config.js.map