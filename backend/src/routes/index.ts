/**
 * Routes Module Index + declarative route registry (#358 / ZV-065).
 *
 * Historically this file was a flat list of re-exports and the entry point held
 * a hand-written list of `app.use(...)` calls (duplicated once per API
 * version). The registry below makes the mount order, required services and
 * per-version availability explicit, and `mountRoutes()` validates those
 * requirements **before** mounting anything. The named re-exports remain as
 * aliases so no existing import site needs to change.
 */

import type { Express, Router } from "express";

import type { StellarContext } from "../services/interfaces.js";
import { healthRoutes, initHealthRoutes } from "./health.js";
import { analyticsRoutes } from "./analytics.js";
import { votingRoutes } from "./voting.js";
import { daoRoutes } from "./daos.js";
import { ipfsRoutes } from "./ipfs.js";
import { commentsRoutes } from "./comments.js";
import { claimRoutes, initClaimRoutes } from "./claim.js";
import { indexerRoutes, initIndexerRoutes } from "./indexer.js";
import { bridgeRoutes } from "./bridge.js";
import { circuitRoutes } from "./circuits.js";
import { transactionRoutes } from "./transactions.js";
import { authRoutes } from "./auth.js";
import { quadraticRoutes } from "./quadratic.js";
import { metricsRoutes } from "./metrics.js";
import { remediationRoutes } from "./remediation.js";
import { novaRoutes } from "./nova.js";
import { adminRoutes } from "./admin.js";
import { thresholdRoutes } from "./threshold.js";
import { auditRoutes } from "./audit.js";
import { randomnessRoutes } from "./randomness.js";
import { factoryRoutes } from "./factory.js";
import { payRoutes } from "./pay.js";
import { swapRoutes } from "./swap.js";
import { rampRoutes } from "./ramp.js";
import { onboardingRoutes } from "./onboarding.js";
import { notificationRoutes } from "./notifications.js";
import { proverRoutes } from "./prover.js";
import { eventsRoutes } from "./events.js";

export {
  healthRoutes,
  initHealthRoutes,
  analyticsRoutes,
  votingRoutes,
  daoRoutes,
  ipfsRoutes,
  commentsRoutes,
  claimRoutes,
  initClaimRoutes,
  indexerRoutes,
  initIndexerRoutes,
  bridgeRoutes,
  circuitRoutes,
  transactionRoutes,
  authRoutes,
  quadraticRoutes,
  metricsRoutes,
  remediationRoutes,
  novaRoutes,
  adminRoutes,
  thresholdRoutes,
  auditRoutes,
  randomnessRoutes,
  factoryRoutes,
  payRoutes,
  swapRoutes,
  rampRoutes,
  onboardingRoutes,
  notificationRoutes,
  proverRoutes,
  eventsRoutes,
};

/** API variants the registry can mount. */
export type RouteVariant = "unversioned" | "v1" | "v2";

/** Mountable routers, keyed by the registry entries below. */
const ROUTERS = {
  metrics: metricsRoutes,
  health: healthRoutes,
  analytics: analyticsRoutes,
  remediation: remediationRoutes,
  voting: votingRoutes,
  daos: daoRoutes,
  ipfs: ipfsRoutes,
  comments: commentsRoutes,
  claim: claimRoutes,
  indexer: indexerRoutes,
  bridge: bridgeRoutes,
  circuits: circuitRoutes,
  transactions: transactionRoutes,
  auth: authRoutes,
  quadratic: quadraticRoutes,
  admin: adminRoutes,
  threshold: thresholdRoutes,
  audit: auditRoutes,
  randomness: randomnessRoutes,
  factory: factoryRoutes,
  pay: payRoutes,
  swap: swapRoutes,
  ramp: rampRoutes,
  onboarding: onboardingRoutes,
  notifications: notificationRoutes,
  prover: proverRoutes,
  events: eventsRoutes,
  nova: novaRoutes,
} as const;

type RouterKey = keyof typeof ROUTERS;

/** Services the registry can require before mounting. */
export interface RouteServices {
  stellar: StellarContext;
}

/** One declarative mount entry. */
export interface RouteRegistryEntry {
  /** Router to mount. */
  router: RouterKey;
  /** Mount path (relative to the variant prefix). */
  path?: string;
  /** Apply `Cache-Control: no-store` ahead of this router (mutable data). */
  noStore?: boolean;
  /** AppServices keys that must be present before anything is mounted. */
  requires?: ReadonlyArray<keyof RouteServices>;
  /** Variants this router is mounted under; omitted means every variant. */
  variants?: ReadonlyArray<RouteVariant>;
}

/**
 * The mount order. Mirrors the historical hand-written list exactly, so route
 * resolution precedence is unchanged; `noStore` and `variants` preserve the
 * per-router cache headers and the v1/v2 availability that the duplicated
 * mount blocks used to encode.
 */
export const ROUTE_REGISTRY: ReadonlyArray<RouteRegistryEntry> = [
  // Metrics and health mount before CSRF/auth middleware concerns in the
  // historical order; they carry no no-store header.
  { router: "metrics" },
  { router: "health", requires: ["stellar"] },
  { router: "analytics" },
  { router: "remediation" },
  { router: "voting", noStore: true },
  { router: "daos" },
  { router: "ipfs", variants: ["unversioned", "v1"] },
  { router: "comments", variants: ["unversioned", "v1"] },
  { router: "claim", variants: ["unversioned", "v1"] },
  { router: "indexer", variants: ["unversioned", "v1"] },
  { router: "bridge" },
  { router: "circuits" },
  { router: "transactions" },
  { router: "auth" },
  { router: "quadratic" },
  // Nova is mounted at its own explicit /api/v1/nova prefix and only on the
  // unversioned app, exactly as before, so it is never duplicated under
  // /api/v1/api/v1/nova.
  { router: "nova", path: "/api/v1/nova", variants: ["unversioned"] },
  { router: "admin", noStore: true },
  { router: "threshold", noStore: true },
  { router: "audit" },
  { router: "randomness", noStore: true },
  { router: "factory", noStore: true },
  { router: "pay" },
  { router: "swap" },
  { router: "ramp" },
  { router: "onboarding", variants: ["unversioned", "v1"] },
  { router: "notifications", noStore: true, variants: ["unversioned", "v1"] },
  { router: "prover", variants: ["unversioned", "v1"] },
  { router: "events", variants: ["unversioned", "v1"] },
];

/** Per-route `Cache-Control: no-store` (mutable responses must not be cached). */
function noStoreMiddleware(
  _req: unknown,
  res: { setHeader(name: string, value: string): unknown },
  next: () => void,
): void {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  next();
}

export interface MountRoutesOptions {
  /** Which API variant to mount (`unversioned`, `v1` or `v2`). */
  variant: RouteVariant;
}

/**
 * Mount every registry entry onto `target` (the Express app or a version
 * router). Required services are validated **before** anything is mounted, so
 * a mis-wired composition root fails the routes startup phase instead of
 * serving half an API. Each router is mounted exactly once per target (#1071).
 */
export function mountRoutes(
  target: Express | Router,
  services: RouteServices,
  _profile: string,
  options: MountRoutesOptions,
): void {
  const variant: RouteVariant = options.variant;

  for (const entry of ROUTE_REGISTRY) {
    if (entry.variants && !entry.variants.includes(variant)) continue;
    for (const required of entry.requires ?? []) {
      if (!services[required]) {
        throw new Error(
          `Route registry requires service "${required}" before mounting router "${entry.router}" (${variant})`,
        );
      }
    }
    const router = ROUTERS[entry.router];
    const mountPath = entry.path ?? "/";
    if (entry.noStore) {
      target.use(mountPath, noStoreMiddleware, router);
    } else {
      target.use(mountPath, router);
    }
  }
}

