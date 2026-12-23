/**
 * Composition Root (#358 / #1071)
 *
 * The single place that explicitly constructs and wires service dependencies
 * at startup. Refactored services receive their dependencies via `init*`
 * functions; they never import the `stellar.js` or `db.js` module-level
 * singletons to get what they need. The entry point consumes the container
 * returned here — every field it dereferences is part of `AppServices`.
 */

import {
  config,
  resolveStartupProfile,
  type StartupProfileInput,
  type StartupProfile,
} from "./config.js";
import { log, logger } from "./services/logger.js";
import {
  server,
  relayerKeypair,
  relayerRotation,
  stopCoverTraffic,
  callWithTimeout,
  simulateWithBackoff,
  sequenceManager,
  waitForTransaction,
  withSequenceLock,
  waitForSequenceLockIdle,
  getPendingSequenceLockOps,
  u256ToScVal,
  proofToScVal,
} from "./services/stellar.js";
import type { StellarContext } from "./services/interfaces.js";
import type { RelayerRotationOrchestrator } from "./services/relayer-rotation.js";
import { initCircuitRegistry } from "./services/circuit-registry.js";
import { LedgerService } from "./services/ledger.js";
import { initHaltStatus } from "./services/haltStatus.js";
import { initAntiSpam } from "./services/anti-spam.js";
import { initTtlService } from "./services/ttl.js";
import { initSbtGuard } from "./services/sbt-guard.js";
import { initExclusionProof } from "./services/exclusion-proof.js";
import { bootDualWrite } from "./services/dualWriteBoot.js";
import { kysely } from "./services/kysely.js";
import * as dbService from "./services/db.js";
import { initOnboardingFunnel } from "./services/onboardingFunnel.js";
import { initTtlChecker } from "./services/ttl-checker.js";
import {
  queryInstanceTTLWithFallback,
  queryPersistentTTLWithFallback,
  needsRenewal,
  isInGracePeriod,
  formatRemaining,
} from "./services/ttl-checker.js";
import { initSyncService } from "./services/sync.js";
import { initBridgeRelay } from "./services/bridge.js";
import { createEvmRpc } from "./services/bridge-evm.js";
import * as indexer from "./services/indexer.js";
import { startIndexer, stopIndexer } from "./services/indexer.js";
import { markDegraded, markHealthy } from "./services/service-health.js";
import { JobScheduler, defaultJobScheduler } from "./services/job-scheduler.js";
import {
  WorkerRegistry,
  type BackgroundWorker,
} from "./services/worker.js";
import { startTTLRenewal, stopTTLRenewal } from "./services/ttl.js";
import {
  startSbtTransferWatch,
  stopSbtTransferWatch,
} from "./services/sbt-guard.js";
import {
  startDaoSync,
  stopDaoSync,
  startMembershipSync,
  stopMembershipSync,
} from "./services/sync.js";

/** DI services whose `init*` functions the root has called. */
export const ROOT_INITIALIZED_SERVICES = [
  "circuit-registry",
  "halt-status",
  "anti-spam",
  "onboarding-funnel",
  "ttl",
  "ttl-checker",
  "sync",
  "bridge",
  "sbt-guard",
  "exclusion-proof",
  "job-scheduler",
] as const;

export type InitializedServiceName =
  (typeof ROOT_INITIALIZED_SERVICES)[number];

/** The explicitly-wired service container consumed by the entry point. */
export interface AppServices {
  /** Immutable app configuration (validated before construction). */
  config: typeof config;
  /** Structured logger. */
  logger: typeof logger;
  /** The Stellar/Soroban surface, injected into consumer services. */
  stellar: StellarContext;
  /** Relayer key-rotation orchestrator (ticker owned by the entry point). */
  relayerRotation: RelayerRotationOrchestrator;
  /** Stop cover-traffic emission (drain path, injected instead of imported). */
  stopCoverTraffic: typeof stopCoverTraffic;
  /** Background job scheduler for maintenance and session cleanup. */
  scheduler: JobScheduler;
  /** Double-entry ledger sharing the Kysely dialect. */
  ledger: LedgerService;
  /** Resolved startup profile flags (#358 follow-up). */
  profile: ResolvedStartupProfile["profile"];
  enableRelayer: boolean;
  enableIndexer: boolean;
  enableApi: boolean;
  /** Every background worker, started/drained through one registry. */
  workers: WorkerRegistry;
  /** Names of the services wired through `init*` factories here. */
  initializedServices: ReadonlyArray<InitializedServiceName>;
}

/** Contract IDs the event indexer should watch (configured ones only). */
function indexerContracts(): string[] {
  return [
    config.votingContractId,
    config.treeContractId,
    config.commentsContractId,
    config.daoRegistryContractId,
    config.membershipSbtContractId,
    config.bridgeContractId,
  ].filter((id): id is string => Boolean(id));
}

/**
 * Declare every background loop as a `BackgroundWorker`. The registry starts
 * them in registration order and drains them in reverse order with a bounded
 * timeout, which is also what graceful shutdown and supervisor recovery use.
 */
function buildWorkerRegistry(): WorkerRegistry {
  const registry = new WorkerRegistry({
    drainTimeoutMs: config.shutdownDrainTimeoutMs,
  });

  registry.registerAll([
    {
      name: "ttl-renewal",
      start: () => startTTLRenewal(),
      stop: () => stopTTLRenewal(),
      enabled: config.ttlCheckEnabled,
    },
    {
      name: "sbt-transfer-watch",
      start: () => startSbtTransferWatch(),
      stop: () => stopSbtTransferWatch(),
    },
    {
      name: "indexer",
      start: () =>
        startIndexer(server, indexerContracts(), config.indexerPollIntervalMs),
      stop: () => stopIndexer(),
      enabled: config.indexerEnabled,
    },
    {
      name: "dao-sync",
      start: () => startDaoSync(),
      stop: () => stopDaoSync(),
      enabled: Boolean(config.daoRegistryContractId),
    },
    {
      name: "membership-sync",
      start: () => startMembershipSync(),
      stop: () => stopMembershipSync(),
      enabled: Boolean(config.membershipSbtContractId),
    },
  ]);

  return registry;
}

/**
 * Construct and wire every service. Must be called after `validateEnv()`.
 * This is the only place that reaches for the module singletons of the
 * foundational services (logger/stellar/db); consumer services get their
 * dependencies from here instead.
 */
export function buildAppServices(
  input: StartupProfileInput | StartupProfile = {},
): AppServices {
  // Attach the shadow writer once, at boot. Off by default; a missing URL or a
  // failed pool construction leaves the primary store untouched.
  void bootDualWrite();

  const profile = resolveStartupProfile(
    typeof input === "string" || (typeof input === "object" && Object.keys(input).length > 0)
      ? input
      : {
          profile: config.startupProfile,
          enableRelayer: config.enableRelayer,
          enableIndexer: config.enableIndexer,
          enableApi: config.enableApi,
        },
  );

  const stellar: StellarContext = {
    server,
    relayerKeypair,
    callWithTimeout,
    simulateWithBackoff,
    waitForTransaction,
    withSequenceLock,
    waitForSequenceLockIdle,
    u256ToScVal,
    proofToScVal,
    getPendingSequenceLockOps,
  };

  // Wire refactored services with their explicit dependencies (#358).
  initCircuitRegistry({
    server,
    relayerKeypair,
    callWithTimeout,
    circuitRegistryContractId: config.circuitRegistryContractId,
    networkPassphrase: config.networkPassphrase,
    logger,
  });

  // Tiered emergency halt status (ZV-114 / #954): read-only, same DI
  // convention as circuit-registry above.
  initHaltStatus({
    server,
    relayerKeypair,
    callWithTimeout,
    votingContractId: config.votingContractId,
    networkPassphrase: config.networkPassphrase,
    logger,
  });

  // Wire the anti-spam service with explicit dependencies (#358): the write
  // DB handle, the Kysely query builder and the structured logger.
  initAntiSpam({ getDb: dbService.getWriteDb, kysely, logger });

  // Wire the onboarding funnel metrics service (ZV-108) with the shared
  // Kysely query builder.
  initOnboardingFunnel({ kysely });

  // Wire the TTL renewal service with explicit dependencies (#358).
  initTtlService({
    server,
    relayerKeypair,
    callWithTimeout,
    withSequenceLock,
    waitForTransaction,
    testMode: config.testMode,
    networkPassphrase: config.networkPassphrase,
    ttlMaxFee: config.ttlMaxFee,
    ttlCheckEnabled: config.ttlCheckEnabled,
    ttlCostTrackingEnabled: config.ttlCostTrackingEnabled,
    ttlBatchSize: config.ttlBatchSize,
    ttlRenewalIntervalMs: config.ttlRenewalIntervalMs,
    contractIds: {
      votingContractId: config.votingContractId,
      treeContractId: config.treeContractId,
      commentsContractId: config.commentsContractId,
      daoRegistryContractId: config.daoRegistryContractId,
      membershipSbtContractId: config.membershipSbtContractId,
    },
    db: {
      getAllCachedDaos: dbService.getAllCachedDaos,
      upsertTTLTracking: dbService.upsertTTLTracking,
      createTTLCostLog: dbService.createTTLCostLog,
      updateTTLCostLog: dbService.updateTTLCostLog,
    },
    checker: {
      queryInstanceTTLWithFallback,
      queryPersistentTTLWithFallback,
      needsRenewal,
      isInGracePeriod,
      formatRemaining,
    },
    health: { markHealthy, markDegraded },
    log: logger.log.bind(logger),
  });

  // Wire the TTL checker with explicit dependencies (#358).
  initTtlChecker({
    server,
    ttlGracePeriodMs: config.ttlGracePeriodMs,
    ttlRenewalThresholdMs: config.ttlRenewalThresholdMs,
    testMode: config.testMode,
    getTTLTracking: dbService.getTTLTracking,
    upsertTTLTracking: dbService.upsertTTLTracking,
    log: logger.log.bind(logger),
  });

  // Wire the cache-sync service with explicit dependencies (#358). Prometheus
  // metrics stay module-scoped by design (process-global counters, outside
  // the #358 singleton-import scope).
  initSyncService({
    server,
    relayerKeypair,
    callWithTimeout,
    simulateWithBackoff,
    sequenceManager,
    maxCachedDaos: config.maxCachedDaos,
    daoRegistryContractId: config.daoRegistryContractId,
    membershipSbtContractId: config.membershipSbtContractId,
    networkPassphrase: config.networkPassphrase,
    daoSyncIntervalMs: config.daoSyncIntervalMs,
    membershipSyncIntervalMs: config.membershipSyncIntervalMs,
    dbService: {
      getAllCachedDaos: dbService.getAllCachedDaos,
      upsertDaos: dbService.upsertDaos,
      setDaosSyncTime: dbService.setDaosSyncTime,
    },
    ensureDaoCreateEvent: indexer.ensureDaoCreateEvent,
    markHealthy,
    markDegraded,
    log: logger.log.bind(logger),
  });

  // Wire the bridge relay service with explicit dependencies (#358).
  initBridgeRelay({
    server,
    relayerKeypair,
    testMode: config.testMode,
    bridgeContractId: config.bridgeContractId,
    networkPassphrase: config.networkPassphrase,
    callWithTimeout,
    simulateWithBackoff,
    waitForTransaction,
    withSequenceLock,
    u256ToScVal,
    log: logger.log.bind(logger),
    // EVM side of the relayer (#887): only when Bridge.sol is configured.
    evm:
      config.bridgeEvm.rpcUrl && config.bridgeEvm.contractAddress
        ? {
            rpc: createEvmRpc(config.bridgeEvm.rpcUrl),
            contractAddress: config.bridgeEvm.contractAddress,
            confirmations: config.bridgeEvm.confirmations,
            startBlock: config.bridgeEvm.startBlock,
            maxBlockRange: config.bridgeEvm.maxBlockRange,
            maxAttempts: config.bridgeEvm.relayMaxAttempts,
          }
        : undefined,
  });

  // Wire the SBT transfer-watch service with explicit dependencies (#358).
  initSbtGuard({
    server,
    testMode: config.testMode,
    membershipSbtContractId: config.membershipSbtContractId,
    sbtTransferWatchIntervalMs: config.sbtTransferWatchIntervalMs,
    adminAlertWebhookUrl: config.adminAlertWebhookUrl,
    addEvent: dbService.addEvent,
    health: { markHealthy, markDegraded },
    log: logger.log.bind(logger),
  });

  // Wire the exclusion-proof service with explicit dependencies (#358).
  initExclusionProof({ getDb: dbService.getDb, log: logger.log.bind(logger) });

  // The ledger is Kysely-native; routing it through the shared handle makes
  // its writes use the same dialect as every other repository-backed path.
  const ledger = new LedgerService(
    kysely as unknown as ConstructorParameters<typeof LedgerService>[0],
  );

  const services: AppServices = {
    config,
    logger,
    stellar,
    relayerRotation,
    stopCoverTraffic,
    scheduler: defaultJobScheduler,
    ledger,
    profile: profile.profile,
    enableRelayer: profile.enableRelayer,
    enableIndexer: profile.enableIndexer,
    enableApi: profile.enableApi,
    workers: buildWorkerRegistry(),
    initializedServices: ROOT_INITIALIZED_SERVICES,
  };

  log("info", "composition_root_wired", {
    services: ROOT_INITIALIZED_SERVICES,
    profile: profile.profile,
    enabled: {
      relayer: profile.enableRelayer,
      indexer: profile.enableIndexer,
      api: profile.enableApi,
    },
    workers: services.workers
      .list()
      .map((worker: BackgroundWorker) => worker.name),
  });

  return services;
}
