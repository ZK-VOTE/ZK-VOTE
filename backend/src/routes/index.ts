/**
 * Routes Module Index + declarative route registry.
 *
 * This file is the single source of truth for which routers are mounted. The
 * entry point consumes `routeRegistry` through `mountRoutes()` for all three
 * mounts (root, /api/v1 and /api/v2), so mount order, prerequisites and
 * per-route `Cache-Control: no-store` policy cannot drift between variants.
 *
 * The pure metadata lives in `registry.ts` so the OpenAPI parity test can
 * inspect the registry without importing every route implementation.
 */

import type { NextFunction, Request, RequestHandler, Response, Router } from "express";
import type { AppServices } from "../composition-root.js";
import type { ResolvedStartupProfile, StartupProfile } from "../config.js";

import healthRoutes, { initHealthRoutes } from "./health.js";
import analyticsRoutes from "./analytics.js";
import votingRoutes from "./voting.js";
import daoRoutes from "./daos.js";
import ipfsRoutes from "./ipfs.js";
import commentsRoutes from "./comments.js";
import claimRoutes, { initClaimRoutes } from "./claim.js";
import indexerRoutes, { initIndexerRoutes } from "./indexer.js";
import bridgeRoutes from "./bridge.js";
import circuitRoutes from "./circuits.js";
import transactionRoutes from "./transactions.js";
import authRoutes from "./auth.js";
import quadraticRoutes from "./quadratic.js";
import metricsRoutes from "./metrics.js";
import remediationRoutes from "./remediation.js";
import disputeRoutes from "./disputes.js";
import novaRoutes from "./nova.js";
import adminRoutes from "./admin.js";
import thresholdRoutes from "./threshold.js";
import auditRoutes from "./audit.js";
import randomnessRoutes from "./randomness.js";
import factoryRoutes from "./factory.js";
import payRoutes from "./pay.js";
import swapRoutes from "./swap.js";
import rampRoutes from "./ramp.js";
import onboardingRoutes from "./onboarding.js";
import notificationRoutes from "./notifications.js";
import { proverRoutes } from "./prover.js";
import { eventsRoutes } from "./events.js";
import {
  findMissingRoutes,
  matchesRouteProfile,
  profileName,
  registeredPaths,
  routeDefinitions,
  RouteValidationError,
  validateRouteRequirements,
  type RouteDefinition as RouteMetadata,
  type RouteVariant,
} from "./registry.js";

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
  disputeRoutes,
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
  findMissingRoutes,
  matchesRouteProfile,
  profileName,
  registeredPaths,
  RouteValidationError,
  validateRouteRequirements,
};

export type {
  RouteVariant,
  RouteDefinition as RouteMetadataDefinition,
} from "./registry.js";

/** A registry entry with its mounted Express handler attached. */
export interface RouteDefinition extends RouteMetadata {
  router: Router | RequestHandler;
}

const ROUTERS: Readonly<Record<string, Router | RequestHandler>> = {
  metrics: metricsRoutes,
  health: healthRoutes,
  analytics: analyticsRoutes,
  remediation: remediationRoutes,
  disputes: disputeRoutes,
  admin: adminRoutes,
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
  nova: novaRoutes,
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
};

/** Ordered route registry — mirrored by all three API mounts. */
export const routeRegistry: ReadonlyArray<RouteDefinition> = routeDefinitions.map(
  (definition) => {
    const router = ROUTERS[definition.routerKey];
    if (!router) throw new Error(`No router registered for key "${definition.routerKey}"`);
    return { ...definition, router };
  },
);

function noStoreMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("Cache-Control", "no-store");
  next();
}

export interface MountRoutesOptions {
  variant?: RouteVariant;
}

/** The subset of Express/Router used for mounting. */
export interface RouteMountTarget {
  use(...handlers: RequestHandler[]): unknown;
  use(path: string, ...handlers: RequestHandler[]): unknown;
}

/**
 * Validate every selected route first (all-or-nothing), then mount them in
 * registry order. `target` may be the main Express app or a versioned Router.
 */
export function mountRoutes(
  target: RouteMountTarget,
  services: AppServices,
  profile: StartupProfile | ResolvedStartupProfile,
  options: MountRoutesOptions = {},
): ReadonlyArray<RouteDefinition> {
  const variant = options.variant ?? "unversioned";
  const selected = routeRegistry.filter(
    (definition) =>
      matchesRouteProfile(definition, profile) &&
      (definition.variants === undefined || definition.variants.includes(variant)),
  );

  for (const definition of selected) validateRouteRequirements(definition, services);

  for (const definition of selected) {
    const router = definition.router as RequestHandler;
    if (definition.mountPath) {
      if (definition.noStore) target.use(definition.mountPath, noStoreMiddleware, router);
      else target.use(definition.mountPath, router);
    } else if (definition.noStore) {
      target.use(noStoreMiddleware, router);
    } else {
      target.use(router);
    }
  }

  return selected;
}
