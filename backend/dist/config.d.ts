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
import { type StartupProfile, type StartupProfileInput } from "./config-schema.js";
export { envSchema, resolveStartupProfile, STARTUP_PROFILES, configSchema, maskSecrets, detectConfigChanges, isHotReloadable, applyHotReload, } from "./config-schema.js";
export type { EnvConfig, ResolvedStartupProfile, StartupProfile, StartupProfileInput, ConfigSnapshot, } from "./config-schema.js";
/**
 * Validate Stellar contract ID format
 */
export declare function isValidContractId(contractId: string | undefined): contractId is string;
export declare const config: {
    readonly NODE_ENV: "development" | "production" | "test";
    readonly startupProfile: "all" | "relayer" | "indexer" | "api";
    readonly enableRelayer: boolean;
    readonly enableIndexer: boolean;
    readonly enableApi: boolean;
    readonly port: number;
    readonly otelExporterOtlpEndpoint: string | undefined;
    readonly otelServiceName: string;
    readonly otelSdkDisabled: boolean;
    readonly otelExportTimeoutMs: number;
    readonly clusterEnabled: boolean;
    readonly clusterWorkers: number;
    readonly rpcUrl: string;
    readonly rpcUrls: string[];
    readonly networkPassphrase: string;
    readonly rpcTimeoutMs: number;
    readonly shutdownDrainTimeoutMs: number;
    readonly relayerAuthToken: string | undefined;
    readonly relayerSecretKey: string | undefined;
    readonly relayerSecondarySecretKey: string | undefined;
    readonly relayerSecondaryPublicKey: string | undefined;
    readonly relayerMinBalanceXlm: number;
    readonly relayerAutoRotateLowBalance: boolean;
    readonly relayerRotationDrainWindowMs: number;
    readonly relayerRotationMinFundingXlm: number;
    readonly relayerKeyMaxAgeDays: number;
    readonly relayerCompromiseSloSeconds: number;
    readonly relayerCompromiseCooldownMs: number;
    readonly relayerSweepSafeAccount: string | undefined;
    readonly relayerSigningTiersEnabled: boolean;
    readonly relayerTierLimits: string | undefined;
    readonly relayerCosignerKeys: string | undefined;
    readonly relayerBreakGlassSecret: string | undefined;
    readonly friendbotUrl: string | undefined;
    readonly relayerSignerType: "local" | "aws_kms" | "gcp_kms" | "pkcs11" | "threshold";
    readonly relayerPublicKey: string;
    readonly relayerThresholdParticipants: string | undefined;
    readonly kmsKeyId: string | undefined;
    readonly kmsRegion: string | undefined;
    readonly kmsProvider: string | undefined;
    readonly decentralizedRelayEnabled: any;
    readonly mpcQuorumSize: any;
    readonly mpcRelayNodeUrls: any;
    readonly relayQuorumSize: any;
    readonly coverTrafficEnabled: any;
    readonly coverTrafficIntervalMs: any;
    readonly coverTrafficBatchSize: any;
    readonly missingVoteMonitorIntervalMs: any;
    readonly missingVoteMonitorThreshold: any;
    readonly missingVoteAlertThresholdMs: any;
    readonly anonymousSubmissionEnabled: any;
    readonly authMasterKey: string | undefined;
    readonly tokenRotationEnabled: boolean;
    readonly tokenRotationIntervalMs: number;
    readonly tokenRotationTransitionMs: number;
    readonly defaultTokenLifetimeMs: number;
    readonly tokenAuditLogEnabled: boolean;
    readonly votingContractId: string | undefined;
    readonly treeContractId: string | undefined;
    readonly commentsContractId: string | undefined;
    readonly daoRegistryContractId: string | undefined;
    readonly membershipSbtContractId: string | undefined;
    readonly bridgeContractId: string | undefined;
    readonly bridgeVkeyPath: string | undefined;
    readonly bridgeEvm: {
        readonly rpcUrl: string | null;
        readonly contractAddress: string | null;
        readonly confirmations: number;
        readonly startBlock: number;
        readonly maxBlockRange: number;
        readonly relayMaxAttempts: number;
    };
    readonly ipHashSalt: string;
    readonly circuitRegistryContractId: string | undefined;
    readonly rewardsContractId: string | undefined;
    readonly treasuryContractId: string | undefined;
    readonly tokenContractId: any;
    readonly usdcIssuer: string;
    readonly eurcIssuer: string;
    readonly horizonUrl: string;
    readonly anchorUsdcUrl: string;
    readonly anchorEurcUrl: string;
    readonly horizonUrls: string[];
    readonly anchorUsdcUrls: string[];
    readonly anchorEurcUrls: string[];
    readonly endpointMaxFinalityLagLedgers: number;
    readonly endpointHealthIntervalMs: number;
    readonly endpointRequestTimeoutMs: number;
    readonly endpointRetryMaxAttempts: number;
    readonly endpointRetryBaseMs: number;
    readonly endpointRetryMaxMs: number;
    readonly endpointRetryBudgetRatio: number;
    readonly endpointArbitrationQuorum: number;
    readonly soroswapApi: string;
    readonly soroswapContractId: string | undefined;
    readonly staticVkVersion: number | undefined;
    readonly corsOrigins: string[];
    readonly corsAllowedMethods: string[];
    readonly corsAllowedHeaders: string[];
    readonly corsMaxAge: 3600;
    readonly logClientIp: "plain" | "hash" | undefined;
    readonly logRequestBody: boolean;
    readonly stripRequestBodies: boolean;
    readonly voteSessionRequired: boolean;
    readonly voteAuthChainId: any;
    readonly logSampleRate: number | undefined;
    readonly genericErrors: boolean;
    readonly healthExposeDetails: boolean;
    readonly healthcheckPing: boolean;
    readonly logSamplingRate: number;
    readonly logSamplingErrorRate: number;
    readonly logSamplingSlowRate: number;
    readonly logSlowThresholdMs: number;
    readonly logBodyMaxChars: number;
    readonly hotReloadEnabled: boolean;
    readonly indexerEnabled: boolean;
    readonly indexerPollIntervalMs: number;
    readonly daoSyncIntervalMs: number;
    readonly membershipSyncIntervalMs: number;
    readonly pinataJwt: string | undefined;
    readonly pinataGateway: string | undefined;
    readonly ipfsEnabled: boolean;
    readonly ipfsSubdomain: string | undefined;
    readonly ipfsQuarantineDir: any;
    readonly ipfsBackupDir: string;
    readonly web3StorageToken: string | undefined;
    readonly pinVerifyIntervalMs: number;
    readonly pinAlertThreshold: number;
    readonly pinAutoRepin: boolean;
    readonly powEnabled: boolean;
    readonly powDifficulty: number;
    readonly powChallengeTtlMs: number;
    readonly commitmentRateLimit: number;
    readonly commitmentRateWindowMs: number;
    readonly commitmentRegistrationRateLimit: number;
    readonly commitmentRegistrationRateWindowMs: number;
    readonly flagThreshold: number;
    readonly flagPowDifficulty: number;
    readonly ttlRenewalIntervalMs: number;
    readonly ttlRenewalThresholdMs: number;
    readonly ttlGracePeriodMs: number;
    readonly ttlBatchSize: number;
    readonly ttlCheckEnabled: boolean;
    readonly ttlCostTrackingEnabled: boolean;
    readonly ttlMaxFee: string;
    readonly ttlSlippageLedgers: number;
    readonly sbtTransferWatchIntervalMs: number;
    readonly adminAlertWebhookUrl: string | undefined;
    readonly abuseSiemWebhookUrl: any;
    readonly backupIntervalMs: number;
    readonly s3Bucket: string | undefined;
    readonly objectStorageUrl: any;
    readonly litestreamEnabled: boolean;
    readonly litestreamS3Bucket: any;
    readonly backupEncryptionEnabled: boolean;
    readonly backupEncryptionAutoInit: boolean;
    readonly backupEncryptionKey: string | undefined;
    readonly backupEncryptionKeyFile: string | undefined;
    readonly backupKeyRingDir: string | undefined;
    readonly backupRetentionCount: number;
    readonly archivalAgeDays: number;
    readonly archivalIntervalMs: number;
    readonly archivalRetentionDays: number;
    readonly auditLogRetentionDays: number;
    readonly auditLogRotationIntervalMs: number;
    readonly auditLogArchiveDir: string;
    readonly auditAnchorSecretKey: string | undefined;
    readonly auditAnchorIntervalMs: number;
    readonly maxProofAgeSeconds: number;
    readonly requireClientCert: boolean;
    readonly walletRateLimitMax: number;
    readonly walletRateLimitWindowMs: number;
    readonly rateLimitTokenHmacSecret: string | undefined;
    readonly rateLimitOverridesJson: string | undefined;
    readonly rateLimitStore: "memory" | "database";
    readonly factoryContractId: string | undefined;
    readonly factoryTxPollTimeoutMs: number;
    readonly factoryTxPollIntervalMs: number;
    readonly circuitRegistryAllowMock: boolean;
    readonly maxSponsoredFeeStroops: number;
    readonly sponsoredVoteFunction: any;
    readonly circuitBreakerRpcFailureThreshold: number;
    readonly circuitBreakerRpcResetMs: number;
    readonly circuitBreakerPinataFailureThreshold: number;
    readonly circuitBreakerPinataResetMs: number;
    readonly circuitBreakerGatewayFailureThreshold: number;
    readonly circuitBreakerGatewayResetMs: number;
    readonly memoryMonitorIntervalMs: number;
    readonly memoryLimitMb: number;
    readonly memoryWarnRatio: number;
    readonly memoryCriticalRatio: number;
    readonly memoryAutoRestart: boolean;
    readonly maxCachedDaos: number;
    readonly dbQueryCacheMaxEntries: number;
    readonly dbBackend: "sqlite" | "postgres" | "spanner";
    readonly databaseUrl: string | undefined;
    readonly dbDualWrite: boolean;
    readonly dbDualWriteUrl: string | undefined;
    readonly dbDualWriteStrict: boolean;
    readonly dbWriteCutover: "legacy" | "repository";
    readonly dbBusyTimeoutMs: number;
    readonly dbCheckpointIntervalMs: number;
    readonly dbCheckpointTransactionCount: number;
    readonly dbWalWarningThresholdBytes: number;
    readonly dbBackupIntervalMs: number;
    readonly dbRetryCount: number;
    readonly dbRetryBaseDelayMs: number;
    readonly dbRetryMaxDelayMs: number;
    readonly dbSlowQueryThresholdMs: any;
    readonly dbExplainThresholdMs: any;
    readonly circuitsBuildDir: any;
    readonly registryAllowlist: any;
    readonly daoProvisioningDir: any;
    readonly blackoutBufferSeconds: any;
    readonly blackoutOverrideToken: any;
    readonly blackoutOverrideTtlSeconds: any;
    readonly relaySessionPrivateKey: any;
    readonly relayReplayCapture: any;
    readonly relayReplayDir: any;
    readonly submitQueueMaxDepth: number;
    readonly submitQueueItemTimeoutMs: number;
    readonly rpcMaxConcurrentRequests: number;
    readonly nullifierCacheTtlMs: number;
    readonly proofCacheTtlMs: number;
    readonly membershipCacheTtlMs: number;
    readonly nullifierCacheMaxEntries: number;
    readonly proofCacheMaxEntries: number;
    readonly maxSequenceRetryAttempts: number;
    readonly voteSubmissionPendingTtlMs: number;
    readonly voteQueueMaxDepth: number;
    readonly daRequired: boolean;
    readonly testMode: boolean;
    readonly confirmationQueueEnabled: boolean;
    readonly confirmationInitialDelayMs: number;
    readonly confirmationMaxDelayMs: number;
    readonly confirmationMaxWaitMs: number;
    readonly confirmationBackoffFactor: number;
    readonly confirmationJitterEnabled: boolean;
    readonly confirmationResultCacheTtlMs: number;
    readonly confirmationWsEnabled: boolean;
    readonly confirmationWsPath: string;
    readonly quotaEnabled: boolean;
    readonly quotaDefaultRateLimit: number;
    readonly quotaDefaultRateWindowMs: number;
    readonly quotaDefaultLedgerLimit: number;
    readonly quotaDefaultStorageLimitBytes: number;
    readonly quotaDefaultQueueDepth: number;
    readonly quotaAbuseAlertThreshold: number;
    readonly quotaAbuseAlertWindowMs: number;
    readonly quotaOverageJson: string | undefined;
    readonly notifications: {
        readonly emailRelayUrl: string | null;
        readonly emailRelayToken: string | null;
        readonly emailFrom: string;
        readonly vapidPublicKey: string | null;
        readonly vapidPrivateKey: string | null;
        readonly vapidSubject: string;
        readonly publicUrl: string;
        readonly subscriptionTtlDays: number;
        readonly batchSize: number;
        readonly maxAttempts: number;
    };
    readonly clamav: {
        readonly socket: any;
        readonly host: any;
        readonly port: any;
        readonly timeoutMs: any;
    };
};
export declare const corsOptions: {
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => void;
    methods: string[];
    allowedHeaders: string[];
    maxAge: 3600;
};
export declare const LIMITS: {
    readonly MAX_IMAGE_SIZE: number;
    readonly MAX_IMAGE_DIMENSION: 4096;
    readonly MAX_UPLOAD_MEMORY_LIMIT: number;
    readonly MAX_METADATA_SIZE: number;
    readonly MAX_PROPOSAL_BODY: 100000;
    readonly MAX_COMMENT_BODY: 10000;
    readonly MAX_JSON_BODY: number;
    readonly IPFS_CACHE_TTL: number;
};
export declare const ALLOWED_IMAGE_MIMES: readonly ["image/jpeg", "image/png", "image/gif", "image/webp"];
export declare const IMAGE_UPLOAD_SECURITY: {
    readonly ENFORCE_MAGIC_BYTES: true;
    readonly MAX_DIMENSION: 4096;
    readonly MEMORY_LIMIT: number;
    readonly STRIP_METADATA: true;
    readonly REJECT_POLYGLOTS: true;
    readonly MALWARE_SCAN_ENABLED: true;
    readonly AUDIT_LOG_ENABLED: true;
};
export declare const BN254_MODULUS: bigint;
export declare const BN254_SCALAR_FIELD: bigint;
/**
 * Validate required environment variables and business logic constraints.
 * Zod validates structural/type constraints on module load; this function
 * validates business logic (required fields, contract ID format, key strength).
 * Throws if validation fails.
 */
export declare function validateEnv(): void;
/** Thrown by `validateStartupConfig` (throwable counterpart of `validateEnv`). */
export declare class StartupConfigError extends Error {
    readonly errors: readonly string[];
    constructor(errors: readonly string[]);
}
export interface StartupValidationInput {
    /** Profile whose enabled roles determine which keys are critical. */
    profile?: StartupProfileInput | StartupProfile;
    /** Env overrides for tests (only keys present here override config). */
    env?: Record<string, string | undefined>;
    /** Override the production check (defaults to config.NODE_ENV). */
    isProduction?: boolean;
    /** Override test-mode relaxations (defaults to config.testMode). */
    testMode?: boolean;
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
export declare function validateStartupConfig(input?: StartupValidationInput): void;
//# sourceMappingURL=config.d.ts.map