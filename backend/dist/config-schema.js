/**
 * Configuration Schema (Zod) — single source of truth (#1078).
 *
 * This module owns the *authoritative* environment schema (`envSchema`, also
 * aliased as `configSchema`). The runtime config object (`src/config.ts`) is
 * derived from it, and `.env.example` is generated from it
 * (`npm run config:generate`). No environment variable may be read anywhere in
 * the backend without being declared here; CI enforces this with
 * `npm run env:coverage` (scripts/check-env-coverage.ts).
 */
import { z } from "zod";
// ============================================
// URL-list helper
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
// ============================================
// STARTUP PROFILE (#358 follow-up)
// ============================================
/** Roles a process can be started as. `all` is the backwards-compatible default. */
export const STARTUP_PROFILES = ["all", "relayer", "indexer", "api"];
/**
 * Resolve a startup profile into explicit role flags. An `all` profile enables
 * every role; the single-role profiles enable exactly one. Explicit boolean
 * overrides always win, so deployments can combine roles without a new enum.
 */
export function resolveStartupProfile(input = {}) {
    const options = typeof input === "string" ? { profile: input } : input;
    const profile = options.profile ?? "all";
    if (!STARTUP_PROFILES.includes(profile)) {
        throw new Error(`Unknown STARTUP_PROFILE "${profile}"; expected one of ${STARTUP_PROFILES.join(", ")}`);
    }
    const defaults = profile === "all"
        ? {
            profile,
            enableRelayer: true,
            enableIndexer: true,
            enableApi: true,
        }
        : {
            profile,
            enableRelayer: profile === "relayer",
            enableIndexer: profile === "indexer",
            enableApi: profile === "api",
        };
    return {
        ...defaults,
        enableRelayer: options.enableRelayer ?? defaults.enableRelayer,
        enableIndexer: options.enableIndexer ?? defaults.enableIndexer,
        enableApi: options.enableApi ?? defaults.enableApi,
    };
}
// ============================================
// ENVIRONMENT SCHEMA (ZOD VALIDATION)
// ============================================
/**
 * The one environment schema. Declared once here; `src/config.ts` parses it at
 * boot (fail-fast per SPIKE-130) and `scripts/generate-env-example.ts` derives
 * `.env.example` from it. Keys are grouped by subsystem; every key that any
 * module reads via `validatedEnv.*` or `process.env.*` must appear here.
 */
export const envSchema = z.object({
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
    RELAYER_THRESHOLD_PARTICIPANTS: z.string().optional(),
    RELAYER_SECONDARY_SECRET_KEY: z.string().optional(),
    RELAYER_SECONDARY_PUBLIC_KEY: z.string().optional(),
    RELAYER_MIN_BALANCE_XLM: z.coerce.number().positive().default(5),
    RELAYER_AUTO_ROTATE_LOW_BALANCE: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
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
    // Declared exactly once (#1078): optional override of the derived key.
    RELAYER_PUBLIC_KEY: z.string().default(""),
    KMS_KEY_ID: z.string().optional(),
    KMS_REGION: z.string().optional(),
    KMS_PROVIDER: z.string().optional(),
    AUTH_MASTER_KEY: z.string().optional(),
    // Notification delivery (ZV-037 / #886).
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
    // Decentralized relay network (MPC submitter). Off by default: the
    // centralized relayer remains the submission path until MPC nodes exist.
    DECENTRALIZED_RELAY_ENABLED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    MPC_QUORUM_SIZE: z.coerce.number().int().min(1).default(1),
    MPC_RELAY_NODE_URLS: urlListSchema("MPC_RELAY_NODE_URLS"),
    RELAY_QUORUM_SIZE: z.coerce.number().int().min(1).default(3),
    // Cover traffic / missing-vote monitor loop over the decentralized relay.
    COVER_TRAFFIC_ENABLED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    COVER_TRAFFIC_INTERVAL_MS: z.coerce.number().int().positive().default(60000),
    COVER_TRAFFIC_BATCH_SIZE: z.coerce.number().int().positive().default(1),
    MISSING_VOTE_MONITOR_INTERVAL_MS: z.coerce.number().int().positive().default(300000),
    MISSING_VOTE_MONITOR_THRESHOLD: z.coerce.number().int().positive().default(3),
    MISSING_VOTE_ALERT_THRESHOLD_MS: z.coerce.number().int().positive().default(60000),
    ANONYMOUS_SUBMISSION_ENABLED: z
        .enum(["true", "false"])
        .default("true")
        .transform((v) => v !== "false"),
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
    // EVM side of the bridge relayer (ZV-038 / #887).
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
    TREASURY_CONTRACT_ID: z.string().optional(),
    TOKEN_CONTRACT_ID: z.string().optional(),
    USDC_ISSUER: z.string().optional(),
    EURC_ISSUER: z.string().optional(),
    HORIZON_URL: z.string().url().optional(),
    ANCHOR_USDC_URL: z.string().url().optional(),
    ANCHOR_EURC_URL: z.string().url().optional(),
    // Endpoint pools (#745): comma-separated, tried in health-weighted order.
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
    // 0 means auto-detect; declared with a default in both consumers (#1078).
    VOTING_VK_VERSION: z.coerce.number().int().min(0).default(0),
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
    VOTE_SESSION_REQUIRED: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    VOTE_AUTH_CHAIN_ID: z.string().optional(),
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
    LOG_SAMPLING_RATE: z.coerce.number().min(0).max(1).default(0.1),
    LOG_SAMPLING_ERROR_RATE: z.coerce.number().min(0).max(1).default(1.0),
    LOG_SAMPLING_SLOW_RATE: z.coerce.number().min(0).max(1).default(1.0),
    LOG_SLOW_THRESHOLD_MS: z.coerce.number().int().positive().default(1000),
    LOG_BODY_MAX_CHARS: z.coerce.number().int().positive().default(2000),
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
    IPFS_QUARANTINE_DIR: z.string().optional(),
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
    ABUSE_SIEM_WEBHOOK_URL: z.string().url().optional(),
    BACKUP_INTERVAL_MS: z.coerce.number().int().positive().default(86400000),
    BACKUP_S3_BUCKET: z.string().optional(),
    S3_BUCKET: z.string().optional(),
    OBJECT_STORAGE_URL: z.string().optional(),
    LITESTREAM_ENABLED: z.string().optional(),
    LITESTREAM_S3_BUCKET: z.string().optional(),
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
    AUDIT_LOG_RETENTION_DAYS: z.coerce.number().int().positive().default(90),
    AUDIT_LOG_ROTATION_INTERVAL_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(86400000),
    AUDIT_LOG_ARCHIVE_DIR: z.string().default("./data/audit-archive"),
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
    RATE_LIMIT_TOKEN_HMAC_SECRET: z.string().min(16).optional(),
    RATE_LIMIT_OVERRIDES_JSON: z.string().optional(),
    RATE_LIMIT_MAX_KEYS: z.coerce.number().int().positive().default(10000),
    ALLOW_PRIVATE_WEBHOOKS: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    // DAO factory saga: real transaction-status polling (no simulated sleeps).
    FACTORY_CONTRACT_ID: z.string().optional(),
    FACTORY_TX_POLL_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
    FACTORY_TX_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(1_000),
    // Fail closed: mock VK fallbacks are rejected unless explicitly enabled.
    CIRCUIT_REGISTRY_ALLOW_MOCK: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    MAX_SPONSORED_FEE_STROOPS: z.coerce
        .number()
        .int()
        .positive()
        .max(1_000_000)
        .default(100000),
    SPONSORED_VOTE_FUNCTION: z.string().default("vote_with_auth"),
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
    DB_SLOW_QUERY_THRESHOLD_MS: z.coerce.number().int().positive().default(100),
    DB_EXPLAIN_THRESHOLD_MS: z.coerce.number().int().positive().default(500),
    SUBMIT_QUEUE_MAX_DEPTH: z.coerce.number().int().positive().default(100),
    SUBMIT_QUEUE_ITEM_TIMEOUT_MS: z.coerce
        .number()
        .int()
        .positive()
        .default(120000), // 2 minutes
    RPC_MAX_CONCURRENT_REQUESTS: z.coerce.number().int().positive().default(10),
    NULLIFIER_CACHE_TTL_MS: z.coerce.number().int().positive().default(600000),
    PROOF_CACHE_TTL_MS: z.coerce.number().int().positive().default(600000),
    MEMBERSHIP_CACHE_TTL_MS: z.coerce.number().int().positive().default(300000),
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
    // Transaction confirmation queue (#172).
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
    // Malware scanning (ClamAV) for the IPFS upload pipeline.
    CLAMAV_SOCKET: z.string().optional(),
    CLAMAV_HOST: z.string().optional(),
    CLAMAV_PORT: z.coerce.number().int().positive().default(3310),
    CLAMAV_TIMEOUT_MS: z.coerce.number().int().positive().default(10000),
    // Circuit artifact / registry locations.
    CIRCUITS_BUILD_DIR: z.string().optional(),
    REGISTRY_ALLOWLIST: z.string().default(""),
    // DAO provisioning fixtures directory (dao-provisioning service).
    DAO_PROVISIONING_DIR: z.string().optional(),
    // Proposal blackout calendar (#357 adjacent).
    BLACKOUT_BUFFER_SECONDS: z.coerce.number().int().positive().default(3600),
    BLACKOUT_OVERRIDE_TOKEN: z.string().optional(),
    BLACKOUT_OVERRIDE_TTL_SECONDS: z.coerce.number().int().positive().default(1800),
    // Relay session signing (relaySessions service) and replay capture (#323).
    RELAY_SESSION_PRIVATE_KEY: z.string().optional(),
    RELAYER_SESSION_PRIVATE_KEY: z.string().optional(),
    RELAY_REPLAY_CAPTURE: z
        .enum(["true", "false"])
        .default("false")
        .transform((v) => v === "true"),
    RELAY_REPLAY_DIR: z.string().optional(),
    // CLI-facing variables (relayer-key-cli, seed scripts). Declared so the
    // coverage check keeps them documented in .env.example.
    RELAYER_URL: z.string().optional(),
    RELAYER_COSIGNER_ID: z.string().optional(),
    RELAYER_COSIGNER_SECRET: z.string().optional(),
    ADMIN_PUBLIC_KEY: z.string().optional(),
});
/**
 * Alias kept for the historical import sites and tooling. There is exactly one
 * schema object now: the runtime schema above (#1078).
 */
export const configSchema = envSchema;
// ============================================
// SECRETS MASKING
// ============================================
/** Keys whose values must never be logged in plain text */
const SECRET_KEYS = new Set([
    "RELAYER_AUTH_TOKEN",
    "RELAYER_SECRET_KEY",
    "RELAYER_SECONDARY_SECRET_KEY",
    "RELAYER_BREAK_GLASS_SECRET",
    "RELAYER_COSIGNER_KEYS",
    "RELAYER_COSIGNER_SECRET",
    "RELAYER_SESSION_PRIVATE_KEY",
    "RELAY_SESSION_PRIVATE_KEY",
    "AUTH_MASTER_KEY",
    "PINATA_JWT",
    "WEB3_STORAGE_TOKEN",
    "NOTIFY_EMAIL_RELAY_TOKEN",
    "NOTIFY_VAPID_PRIVATE_KEY",
    "BACKUP_ENCRYPTION_KEY",
    "BACKUP_S3_BUCKET",
    "S3_BUCKET",
]);
/**
 * Return a copy of the raw config with secret values masked.
 * Used for /config display and diagnostic logging.
 */
export function maskSecrets(env) {
    const masked = {};
    for (const [key, value] of Object.entries(env)) {
        if (SECRET_KEYS.has(key) && value) {
            masked[key] = `${value.slice(0, 4)}...${value.slice(-4)} (${value.length} chars)`;
        }
        else {
            masked[key] = value;
        }
    }
    return masked;
}
/**
 * Detect and report differences between two config snapshots.
 * Returns a list of changed variables with old → new values (secrets masked).
 */
export function detectConfigChanges(previous, current) {
    const changes = [];
    const allKeys = new Set([...Object.keys(previous), ...Object.keys(current)]);
    for (const key of allKeys) {
        if (previous[key] !== current[key]) {
            changes.push({
                key,
                old: SECRET_KEYS.has(key) ? "***" : previous[key],
                new: SECRET_KEYS.has(key) ? "***" : current[key],
            });
        }
    }
    return changes;
}
// ============================================
// HOT-RELOAD SUPPORT
// ============================================
/** Settings that can be changed without restarting */
const HOT_RELOAD_KEYS = new Set([
    "LOG_REQUEST_BODY",
    "LOG_CLIENT_IP",
    "LOG_SAMPLING_RATE",
    "LOG_SAMPLING_ERROR_RATE",
    "LOG_SAMPLING_SLOW_RATE",
    "LOG_SLOW_THRESHOLD_MS",
    "LOG_BODY_MAX_CHARS",
    "HEALTH_EXPOSE_DETAILS",
    "HEALTHCHECK_PING",
    "POW_DIFFICULTY",
    "FLAG_THRESHOLD",
    "FLAG_POW_DIFFICULTY",
    "MAX_CACHED_DAOS",
    "DB_QUERY_CACHE_MAX_ENTRIES",
]);
/** Check if a config key is safe to hot-reload. */
export function isHotReloadable(key) {
    return HOT_RELOAD_KEYS.has(key);
}
/** Apply hot-reload changes to a config snapshot. */
export function applyHotReload(current, updates) {
    const merged = { ...current };
    for (const [key, value] of Object.entries(updates)) {
        if (HOT_RELOAD_KEYS.has(key)) {
            merged[key] = value;
        }
    }
    return merged;
}
/**
 * Curated documentation for the generated .env.example. Keys are grouped for
 * readability; any schema key not covered here is still emitted (commented
 * out) in the auto-discovered section below, so the file can never silently
 * stop covering a declared variable (#1078).
 */
const ENV_DOC_CATEGORIES = [
    {
        name: "Server",
        vars: [{ key: "PORT", description: "HTTP server port", default: "3001", required: false }],
    },
    {
        name: "Soroban RPC",
        vars: [
            { key: "SOROBAN_RPC_URL", description: "Primary Soroban RPC endpoint", default: "http://localhost:8000/soroban/rpc", required: false },
            { key: "SOROBAN_RPC_URLS", description: "Comma-separated RPC URLs for load balancing", default: "(empty — uses SOROBAN_RPC_URL)", required: false },
            { key: "NETWORK_PASSPHRASE", description: "Stellar network passphrase", default: "Standalone Network ; February 2017", required: false },
            { key: "RPC_TIMEOUT_MS", description: "RPC call timeout in ms", default: "30000", required: false },
            { key: "SHUTDOWN_DRAIN_TIMEOUT_MS", description: "Graceful-shutdown drain budget in ms", default: "30000", required: false },
        ],
    },
    {
        name: "Authentication (REQUIRED)",
        vars: [
            { key: "RELAYER_AUTH_TOKEN", description: "Shared secret for write endpoints (min 32 chars)", default: "REPLACE_ME_WITH_SECURE_TOKEN_MIN_32_CHARS", required: true },
            { key: "RELAYER_SECRET_KEY", description: "Stellar relayer secret key (from Vault/Fly secrets)", default: "(from secrets backend)", required: false },
            { key: "RELAYER_THRESHOLD_PARTICIPANTS", description: "JSON array of three Vault Transit participant descriptors (required for threshold mode)", default: "(configured by secret-file references)", required: false },
            { key: "RELAYER_PUBLIC_KEY", description: "Optional override of the derived relayer public key", default: "(derived from RELAYER_SECRET_KEY)", required: false },
            { key: "AUTH_MASTER_KEY", description: "Master key for token-management endpoints (min 32 chars)", default: "REPLACE_ME_WITH_SECURE_MASTER_KEY_MIN_32_CHARS", required: false },
        ],
    },
    {
        name: "Contract IDs (REQUIRED)",
        vars: [
            { key: "VOTING_CONTRACT_ID", description: "Voting contract address", default: "CXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX", required: true },
            { key: "TREE_CONTRACT_ID", description: "MembershipTree contract address", default: "CXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX", required: true },
            { key: "COMMENTS_CONTRACT_ID", description: "Comments contract address", default: "CXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX", required: false },
            { key: "DAO_REGISTRY_CONTRACT_ID", description: "DaoRegistry contract address", default: "(optional)", required: false },
            { key: "MEMBERSHIP_SBT_CONTRACT_ID", description: "MembershipSBT contract address", default: "(optional)", required: false },
            { key: "BRIDGE_CONTRACT_ID", description: "Bridge contract address", default: "(optional)", required: false },
            { key: "CIRCUIT_REGISTRY_CONTRACT_ID", description: "CircuitRegistry contract address", default: "(optional)", required: false },
            { key: "REWARDS_CONTRACT_ID", description: "Rewards (Vote-to-Earn) contract address", default: "(optional)", required: false },
            { key: "TREASURY_CONTRACT_ID", description: "Treasury contract address", default: "(optional)", required: false },
            { key: "TOKEN_CONTRACT_ID", description: "Token contract address (seed scripts)", default: "(optional)", required: false },
        ],
    },
    {
        name: "VK Version",
        vars: [{ key: "VOTING_VK_VERSION", description: "Static VK version override (0 = auto)", default: "0", required: false }],
    },
    {
        name: "CORS",
        vars: [
            { key: "CORS_ORIGIN", description: "Comma-separated allowed origins", default: "* (all origins)", required: false },
            { key: "CORS_ORIGINS", description: "Alias of CORS_ORIGIN kept for compatibility", default: "(same as CORS_ORIGIN)", required: false },
        ],
    },
    {
        name: "Decentralized relay (MPC submitter)",
        vars: [
            { key: "DECENTRALIZED_RELAY_ENABLED", description: "Route submissions through the MPC relay network", default: "false", required: false },
            { key: "MPC_QUORUM_SIZE", description: "MPC relay quorum size", default: "1", required: false },
            { key: "MPC_RELAY_NODE_URLS", description: "Comma-separated MPC relay node URLs", default: "(empty)", required: false },
            { key: "RELAY_QUORUM_SIZE", description: "Relay agreement quorum used by monitoring", default: "3", required: false },
            { key: "ANONYMOUS_SUBMISSION_ENABLED", description: "Accept anonymous (unauthenticated) submissions", default: "true", required: false },
        ],
    },
    {
        name: "Cover traffic & missing-vote monitor",
        vars: [
            { key: "COVER_TRAFFIC_ENABLED", description: "Emit cover traffic through the relay network", default: "false", required: false },
            { key: "COVER_TRAFFIC_INTERVAL_MS", description: "Cover-traffic emission interval in ms", default: "60000", required: false },
            { key: "COVER_TRAFFIC_BATCH_SIZE", description: "Cover-traffic messages per interval", default: "1", required: false },
            { key: "MISSING_VOTE_MONITOR_INTERVAL_MS", description: "Missing-vote monitor sweep interval in ms", default: "300000", required: false },
            { key: "MISSING_VOTE_MONITOR_THRESHOLD", description: "Missing votes before alerting", default: "3", required: false },
            { key: "MISSING_VOTE_ALERT_THRESHOLD_MS", description: "Vote age before a missing-vote alert", default: "60000", required: false },
        ],
    },
    {
        name: "Logging",
        vars: [
            { key: "LOG_CLIENT_IP", description: "IP logging: 'plain' | 'hash' (omit = skip)", default: "(skip)", required: false },
            { key: "LOG_REQUEST_BODY", description: "Log request body keys", default: "true", required: false },
            { key: "STRIP_REQUEST_BODIES", description: "Reject requests with a body (test safety)", default: "false", required: false },
            { key: "RELAYER_GENERIC_ERRORS", description: "Suppress error details in responses", default: "false", required: false },
            { key: "HEALTH_EXPOSE_DETAILS", description: "Expose detailed health info", default: "true", required: false },
            { key: "HEALTHCHECK_PING", description: "Ping RPC on /health", default: "false", required: false },
        ],
    },
    {
        name: "Event Indexer",
        vars: [
            { key: "INDEXER_ENABLED", description: "Enable event indexer polling", default: "true", required: false },
            { key: "INDEXER_POLL_INTERVAL_MS", description: "Polling interval in ms", default: "5000", required: false },
        ],
    },
    {
        name: "DAO Sync",
        vars: [{ key: "DAO_SYNC_INTERVAL_MS", description: "DAO metadata sync interval", default: "30000", required: false }],
    },
    {
        name: "Membership Sync",
        vars: [{ key: "MEMBERSHIP_SYNC_INTERVAL_MS", description: "Membership state sync interval", default: "600000", required: false }],
    },
    {
        name: "IPFS / Pinata",
        vars: [
            { key: "PINATA_JWT", description: "Pinata API JWT", default: "(optional)", required: false },
            { key: "PINATA_GATEWAY", description: "Custom Pinata gateway URL", default: "gateway.pinata.cloud", required: false },
        ],
    },
    {
        name: "IPFS Pin Redundancy",
        vars: [
            { key: "IPFS_BACKUP_DIR", description: "Local backup directory", default: "./data/ipfs-backup", required: false },
            { key: "IPFS_QUARANTINE_DIR", description: "Quarantine directory for malware-positive uploads", default: "./data/ipfs-quarantine", required: false },
            { key: "WEB3_STORAGE_TOKEN", description: "Web3.Storage API token", default: "(optional)", required: false },
            { key: "PIN_VERIFY_INTERVAL_MS", description: "Pin verification scan interval", default: "3600000", required: false },
            { key: "PIN_ALERT_THRESHOLD", description: "Failures before alerting", default: "3", required: false },
            { key: "PIN_AUTO_REPIN", description: "Auto re-pin failed content", default: "true", required: false },
        ],
    },
    {
        name: "Anti-Spam: Proof of Work",
        vars: [
            { key: "POW_ENABLED", description: "Enable PoW anti-spam", default: "true", required: false },
            { key: "POW_DIFFICULTY", description: "PoW difficulty", default: "20", required: false },
            { key: "POW_CHALLENGE_TTL_MS", description: "PoW challenge TTL", default: "300000", required: false },
        ],
    },
    {
        name: "Anti-Spam: Rate Limiting",
        vars: [
            { key: "COMMITMENT_RATE_LIMIT", description: "Max commitments per window", default: "5", required: false },
            { key: "COMMITMENT_RATE_WINDOW_MS", description: "Rate limit window", default: "60000", required: false },
            { key: "COMMITMENT_REGISTRATION_RATE_LIMIT", description: "Per-member commitment registrations per window (#371)", default: "5", required: false },
            { key: "COMMITMENT_REGISTRATION_RATE_WINDOW_MS", description: "Per-member registration window", default: "60000", required: false },
            { key: "RATE_LIMIT_MAX_KEYS", description: "Bounded rate-limit key store size", default: "10000", required: false },
            { key: "ALLOW_PRIVATE_WEBHOOKS", description: "Allow webhook delivery to private addresses (dangerous)", default: "false", required: false },
        ],
    },
    {
        name: "Anti-Spam: Community Flagging",
        vars: [
            { key: "FLAG_THRESHOLD", description: "Flags to trigger action", default: "3", required: false },
            { key: "FLAG_POW_DIFFICULTY", description: "PoW difficulty for flags", default: "10", required: false },
        ],
    },
    {
        name: "TTL Renewal",
        vars: [
            { key: "TTL_RENEWAL_INTERVAL_MS", description: "Renewal check interval", default: "604800000", required: false },
            { key: "TTL_RENEWAL_THRESHOLD_MS", description: "Renewal threshold", default: "1209600000", required: false },
            { key: "TTL_GRACE_PERIOD_MS", description: "Grace period", default: "259200000", required: false },
            { key: "TTL_BATCH_SIZE", description: "Max renewals per batch", default: "5", required: false },
            { key: "TTL_CHECK_ENABLED", description: "Enable periodic TTL checks", default: "true", required: false },
            { key: "TTL_COST_TRACKING_ENABLED", description: "Track TTL costs", default: "true", required: false },
            { key: "TTL_MAX_FEE", description: "Max fee for TTL renewal", default: "1000000", required: false },
            { key: "TTL_SLIPPAGE_LEDGERS", description: "Ledger slippage safety", default: "8640", required: false },
        ],
    },
    {
        name: "Membership SBT transfer watch (#357)",
        vars: [
            { key: "SBT_TRANSFER_WATCH_INTERVAL_MS", description: "Transfer-attempt scan interval", default: "300000", required: false },
            { key: "ADMIN_ALERT_WEBHOOK_URL", description: "HTTPS webhook for admin alerts", default: "(optional)", required: false },
            { key: "ABUSE_SIEM_WEBHOOK_URL", description: "HTTPS SIEM webhook for abuse detections", default: "(optional)", required: false },
        ],
    },
    {
        name: "Backup & Archival",
        vars: [
            { key: "BACKUP_INTERVAL_MS", description: "Backup interval", default: "86400000", required: false },
            { key: "BACKUP_S3_BUCKET", description: "S3 bucket for backups", default: "(optional)", required: false },
            { key: "OBJECT_STORAGE_URL", description: "S3-compatible endpoint override", default: "(optional)", required: false },
            { key: "LITESTREAM_ENABLED", description: "Litestream continuous replication", default: "false", required: false },
            { key: "LITESTREAM_S3_BUCKET", description: "Litestream destination bucket", default: "(optional)", required: false },
            { key: "ARCHIVAL_AGE_DAYS", description: "Days before archival", default: "90", required: false },
            { key: "ARCHIVAL_INTERVAL_MS", description: "Archival check interval", default: "86400000", required: false },
        ],
    },
    {
        name: "Circuit Breakers",
        vars: [
            { key: "CIRCUIT_BREAKER_RPC_FAILURE_THRESHOLD", description: "RPC failures before open", default: "5", required: false },
            { key: "CIRCUIT_BREAKER_RPC_RESET_MS", description: "RPC circuit reset", default: "30000", required: false },
            { key: "CIRCUIT_BREAKER_PINATA_FAILURE_THRESHOLD", description: "Pinata failures before open", default: "5", required: false },
            { key: "CIRCUIT_BREAKER_PINATA_RESET_MS", description: "Pinata circuit reset", default: "30000", required: false },
            { key: "CIRCUIT_BREAKER_GATEWAY_FAILURE_THRESHOLD", description: "Gateway failures before open", default: "5", required: false },
            { key: "CIRCUIT_BREAKER_GATEWAY_RESET_MS", description: "Gateway circuit reset", default: "30000", required: false },
        ],
    },
    {
        name: "Memory Monitoring",
        vars: [
            { key: "MEMORY_MONITOR_INTERVAL_MS", description: "Memory check interval", default: "60000", required: false },
            { key: "MEMORY_LIMIT_MB", description: "Container memory limit (MB)", default: "512", required: false },
            { key: "MEMORY_WARN_RATIO", description: "Warning threshold ratio", default: "0.8", required: false },
            { key: "MEMORY_CRITICAL_RATIO", description: "Critical threshold ratio", default: "0.95", required: false },
            { key: "MEMORY_AUTO_RESTART", description: "Auto-restart on critical memory", default: "true", required: false },
        ],
    },
    {
        name: "Cache",
        vars: [
            { key: "MAX_CACHED_DAOS", description: "Max DAOs cached", default: "5000", required: false },
            { key: "DB_QUERY_CACHE_MAX_ENTRIES", description: "Max DB cache entries", default: "500", required: false },
        ],
    },
    {
        name: "Test Mode",
        vars: [{ key: "RELAYER_TEST_MODE", description: "Enable test mode", default: "false", required: false }],
    },
    {
        name: "Logging Sampling",
        vars: [
            { key: "LOG_SAMPLING_RATE", description: "Default sampling rate (0.0-1.0)", default: "0.1", required: false },
            { key: "LOG_SAMPLING_ERROR_RATE", description: "Error response sampling (recommend 1.0)", default: "1.0", required: false },
            { key: "LOG_SAMPLING_SLOW_RATE", description: "Slow request sampling (recommend 1.0)", default: "1.0", required: false },
            { key: "LOG_SLOW_THRESHOLD_MS", description: "Slow request threshold (ms)", default: "1000", required: false },
            { key: "LOG_BODY_MAX_CHARS", description: "Max chars logged from bodies", default: "2000", required: false },
        ],
    },
    {
        name: "Hot-Reload",
        vars: [{ key: "HOT_RELOAD_ENABLED", description: "Enable config hot-reload", default: "false", required: false }],
    },
];
/**
 * Generate a .env.example file from the Zod schema.
 * Called via: npm run config:generate
 *
 * Curated categories above provide the human-facing documentation; every
 * remaining schema key is appended (sorted, commented out) so the generated
 * file always covers 100% of `envSchema`.
 */
export function generateEnvExample() {
    const lines = [
        "# ============================================",
        "# ZKVote Relayer — Auto-generated .env.example",
        "# Generated from src/config-schema.ts (single source of truth, #1078)",
        "# DO NOT EDIT MANUALLY — regenerate with: npm run config:generate",
        "# ============================================",
        "",
    ];
    const documented = new Set();
    for (const category of ENV_DOC_CATEGORIES) {
        lines.push(`# ── ${category.name} ${"─".repeat(Math.max(0, 40 - category.name.length))}`);
        lines.push("");
        for (const v of category.vars) {
            documented.add(v.key);
            lines.push(`# ${v.description}`);
            if (v.required) {
                lines.push(`${v.key}=${v.default}`);
            }
            else {
                lines.push(`# ${v.key}=${v.default}`);
            }
            lines.push("");
        }
    }
    const shape = envSchema.shape;
    const remaining = Object.keys(shape)
        .filter((key) => !documented.has(key))
        .sort();
    if (remaining.length > 0) {
        lines.push("# ── Additional schema variables (auto-discovered) ────");
        lines.push("");
        lines.push("# Declared in envSchema and read by backend modules; optional with");
        lines.push("# safe defaults. Uncomment and set to override.");
        lines.push("");
        for (const key of remaining) {
            lines.push(`# ${key}=`);
        }
        lines.push("");
    }
    lines.push("# ============================================");
    lines.push("# BN254 CONSTANTS (DO NOT CHANGE)");
    lines.push("# ============================================");
    lines.push("# BN254 scalar field modulus (Fr):");
    lines.push("# 21888242871839275222246405745257275088548364400416034343698204186575808495617");
    lines.push("# BN254 base field modulus (Fq):");
    lines.push("# 21888242871839275222246405745288696311157297823662689037894645226208583");
    lines.push("");
    return lines.join("\n");
}
//# sourceMappingURL=config-schema.js.map