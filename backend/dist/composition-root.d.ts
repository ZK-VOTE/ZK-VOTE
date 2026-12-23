/**
 * Composition Root (#358 / #1071)
 *
 * The single place that explicitly constructs and wires service dependencies
 * at startup. Refactored services receive their dependencies via `init*`
 * functions; they never import the `stellar.js` or `db.js` module-level
 * singletons to get what they need. The entry point consumes the container
 * returned here — every field it dereferences is part of `AppServices`.
 */
import { config, type StartupProfileInput, type StartupProfile } from "./config.js";
import { logger } from "./services/logger.js";
import { stopCoverTraffic } from "./services/stellar.js";
import type { StellarContext } from "./services/interfaces.js";
import type { RelayerRotationOrchestrator } from "./services/relayer-rotation.js";
import { LedgerService } from "./services/ledger.js";
import { JobScheduler } from "./services/job-scheduler.js";
import { WorkerRegistry } from "./services/worker.js";
/** DI services whose `init*` functions the root has called. */
export declare const ROOT_INITIALIZED_SERVICES: readonly ["circuit-registry", "halt-status", "anti-spam", "onboarding-funnel", "ttl", "ttl-checker", "sync", "bridge", "sbt-guard", "exclusion-proof", "job-scheduler"];
export type InitializedServiceName = (typeof ROOT_INITIALIZED_SERVICES)[number];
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
/**
 * Construct and wire every service. Must be called after `validateEnv()`.
 * This is the only place that reaches for the module singletons of the
 * foundational services (logger/stellar/db); consumer services get their
 * dependencies from here instead.
 */
export declare function buildAppServices(input?: StartupProfileInput | StartupProfile): AppServices;
//# sourceMappingURL=composition-root.d.ts.map