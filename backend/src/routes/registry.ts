/**
 * Pure declarative route metadata.
 *
 * This module deliberately imports no routers: the OpenAPI parity test and
 * startup validation can inspect the registry without loading every route
 * implementation. `routes/index.ts` attaches the actual Express handlers by
 * `routerKey` and performs the mounts.
 */

import type { AppServices, InitializedServiceName } from "../composition-root.js";
import type { ResolvedStartupProfile, StartupProfile } from "../config.js";

/** Express mount variants used by the entry point. */
export type RouteVariant = "unversioned" | "v1" | "v2";

/** Declarative description of one mounted router. */
export interface RouteDefinition {
  /** Logical identifier (also used by the OpenAPI parity test). */
  path: string;
  /** Key into the router table in `routes/index.ts`. */
  routerKey: string;
  /** Keys of `AppServices` that must be present before mounting. */
  requires: ReadonlyArray<keyof AppServices>;
  /** DI services whose `init*` functions must have run in the root. */
  requiresServices?: ReadonlyArray<InitializedServiceName>;
  /** Profiles that include this route; `all` matches every profile. */
  profile: StartupProfile | ReadonlyArray<StartupProfile>;
  /** Mount variants that include this route (default: all). */
  variants?: ReadonlyArray<RouteVariant>;
  /** Optional express mount path (defaults to the router's own paths). */
  mountPath?: string;
  /** Apply the per-route `Cache-Control: no-store` policy. */
  noStore?: boolean;
}

const API: StartupProfile[] = ["api"];
const ALL_PROFILES: StartupProfile[] = ["all"];

/** Ordered route registry — mirrored by all three API mounts. */
export const routeDefinitions: ReadonlyArray<RouteDefinition> = [
  { path: "/metrics", routerKey: "metrics", requires: ["stellar"], profile: ALL_PROFILES },
  { path: "/health", routerKey: "health", requires: ["stellar"], profile: ALL_PROFILES },
  { path: "/analytics", routerKey: "analytics", requires: ["stellar"], profile: API },
  { path: "/remediation", routerKey: "remediation", requires: ["stellar"], profile: API },
  {
    path: "/admin",
    routerKey: "admin",
    requires: ["stellar", "scheduler"],
    requiresServices: ["sbt-guard", "job-scheduler"],
    profile: API,
    noStore: true,
  },
  {
    path: "/vote",
    routerKey: "voting",
    requires: ["stellar"],
    requiresServices: ["anti-spam", "circuit-registry"],
    profile: API,
    noStore: true,
  },
  {
    path: "/daos",
    routerKey: "daos",
    requires: ["stellar"],
    requiresServices: ["sync"],
    profile: API,
  },
  { path: "/ipfs", routerKey: "ipfs", requires: ["stellar"], profile: API },
  {
    path: "/comments",
    routerKey: "comments",
    requires: ["stellar"],
    requiresServices: ["anti-spam"],
    profile: API,
  },
  {
    path: "/claim",
    routerKey: "claim",
    requires: ["stellar"],
    requiresServices: ["bridge"],
    profile: API,
  },
  {
    path: "/indexer",
    routerKey: "indexer",
    requires: ["stellar"],
    requiresServices: ["sync"],
    profile: API,
  },
  {
    path: "/bridge",
    routerKey: "bridge",
    requires: ["stellar"],
    requiresServices: ["bridge"],
    profile: API,
  },
  {
    path: "/circuits",
    routerKey: "circuits",
    requires: ["stellar"],
    requiresServices: ["circuit-registry"],
    profile: API,
  },
  { path: "/tx", routerKey: "transactions", requires: ["stellar"], profile: API },
  { path: "/auth", routerKey: "auth", requires: ["stellar"], profile: API },
  {
    path: "/qv",
    routerKey: "quadratic",
    requires: ["stellar"],
    requiresServices: ["anti-spam"],
    profile: API,
  },
  {
    path: "/api/v1/nova",
    routerKey: "nova",
    requires: ["stellar"],
    profile: API,
    variants: ["unversioned"],
    mountPath: "/api/v1/nova",
  },
  {
    path: "/threshold",
    routerKey: "threshold",
    requires: ["stellar"],
    profile: API,
    noStore: true,
  },
  { path: "/audit", routerKey: "audit", requires: ["stellar"], profile: API },
  { path: "/randomness", routerKey: "randomness", requires: ["stellar"], profile: API, noStore: true },
  { path: "/factory", routerKey: "factory", requires: ["stellar"], profile: API, noStore: true },
  { path: "/pay", routerKey: "pay", requires: ["stellar"], profile: API },
  { path: "/swap", routerKey: "swap", requires: ["stellar"], profile: API },
  { path: "/ramp", routerKey: "ramp", requires: ["stellar"], profile: API },
  { path: "/onboarding", routerKey: "onboarding", requires: ["stellar"], profile: API },
  { path: "/notifications", routerKey: "notifications", requires: ["stellar"], profile: API, noStore: true },
  { path: "/prover", routerKey: "prover", requires: ["stellar"], profile: API },
  { path: "/events", routerKey: "events", requires: ["stellar"], profile: API },
];

/** Thrown when a route's declared prerequisites are not satisfied. */
export class RouteValidationError extends Error {
  constructor(
    readonly route: string,
    readonly missing: readonly string[],
  ) {
    super(`Route "${route}" cannot be mounted: missing ${missing.join(", ")}`);
    this.name = "RouteValidationError";
  }
}

export function profileName(
  profile: StartupProfile | ResolvedStartupProfile,
): StartupProfile {
  return typeof profile === "string" ? profile : profile.profile;
}

export function matchesRouteProfile(
  definition: RouteDefinition,
  profile: StartupProfile | ResolvedStartupProfile,
): boolean {
  const active = profileName(profile);
  if (active === "all") return true;
  const allowed = Array.isArray(definition.profile)
    ? definition.profile
    : [definition.profile];
  return allowed.includes("all") || allowed.includes(active);
}

export function validateRouteRequirements(
  definition: RouteDefinition,
  services: AppServices,
): void {
  const missing: string[] = [];
  for (const key of definition.requires) {
    if (services == null || services[key] == null) missing.push(`AppServices.${key}`);
  }
  for (const name of definition.requiresServices ?? []) {
    if (!services?.initializedServices?.includes(name)) {
      missing.push(`initialized service "${name}"`);
    }
  }
  if (missing.length > 0) throw new RouteValidationError(definition.path, missing);
}

/** Route paths visible at a given mount variant (used by the parity test). */
export function registeredPaths(variant: RouteVariant = "unversioned"): string[] {
  return routeDefinitions
    .filter(
      (definition) =>
        definition.variants === undefined || definition.variants.includes(variant),
    )
    .map((definition) => definition.mountPath ?? definition.path);
}

/** A route is covered when the spec declares it or one of its sub-paths. */
export function findMissingRoutes(
  variants: ReadonlyArray<RouteVariant>,
  specPaths: ReadonlyArray<string>,
): Array<{ variant: RouteVariant; path: string }> {
  const missing: Array<{ variant: RouteVariant; path: string }> = [];
  for (const variant of variants) {
    for (const path of registeredPaths(variant)) {
      const covered = specPaths.some(
        (specPath) => specPath === path || specPath.startsWith(`${path}/`),
      );
      if (!covered) missing.push({ variant, path });
    }
  }
  return missing;
}
