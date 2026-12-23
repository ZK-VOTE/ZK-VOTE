/**
 * ZKVote Backend - Main Entry Point
 *
 * TypeScript backend relayer for anonymous voting on Stellar/Soroban.
 * Provides vote submission, IPFS integration, event indexing, and DAO caching.
 * Supports backend process clustering for multi-core utilization.
 *
 * Boot order is the startup-phase sequence (#358 follow-up):
 *   config -> infrastructure -> services -> routes -> workers -> ready
 * Every service dependency is constructed by the composition root
 * (`composition-root.ts`); this module wires the Express app, mounts the
 * declarative route registry for the unversioned + v1 + v2 surfaces exactly
 * once each (#1071), and owns process lifecycle (cluster, workers, shutdown).
 */
import { type Express } from "express";
declare const startupPhases: import("./startup-phases.js").StartupPhases;
declare const app: Express;
declare const services: import("./composition-root.js").AppServices;
/**
 * Drain in-flight work and exit cleanly (zero-downtime deploys, see #190).
 * A vote submission holds a sequence lock across build+simulate+send+confirm,
 * which can outlive its HTTP response — wait for that lock to go idle so a
 * proof is not accepted but never submitted on-chain.
 */
declare function gracefulShutdown(reason: string): Promise<void>;
declare function startBackgroundServices(): Promise<void>;
/**
 * Stop every background loop.
 *
 * Awaits the worker registry drain specifically: the indexer scheduler cancels
 * an in-flight poll cycle and closes the database only once that cycle has
 * unwound (#323), so a shutdown that did not drain it could close the HTTP
 * server while a poll was still writing.
 */
declare function stopBackgroundServices(): Promise<void>;
export { app, services, startupPhases, startBackgroundServices, stopBackgroundServices, gracefulShutdown, };
//# sourceMappingURL=index.d.ts.map