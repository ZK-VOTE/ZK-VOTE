/**
 * Error reporting adapter (#1091).
 *
 * Sends scrubbed exception events to an OTLP/HTTP logs endpoint (`POST
 * {endpoint}/v1/logs`, JSON encoding). No vendor SDK is required, and the
 * transport is injectable so tests run against a mock.
 *
 * Time and space:
 * - capture: O(s) to scrub the event, O(1) to rate-limit and sample.
 * - rate limiter: fixed one-minute window, O(1) time and space.
 * - no endpoint configured: capture returns immediately; nothing is allocated.
 *
 * Never sent: vote choices, nullifiers, proof bytes, secrets, wallet addresses
 * (reduced by the scrubber), and the URL query and hash.
 */

import { scrubString, scrubValue } from "./scrub";

export type Transport = (url: string, body: string) => Promise<unknown>;

export interface ReporterConfig {
  endpoint?: string;
  release: string;
  environment: string;
  /** Fraction of events sent, in [0, 1]. */
  sampleRate: number;
  maxPerMinute: number;
  transport?: Transport;
  random?: () => number;
  now?: () => number;
}

export interface CaptureContext {
  mechanism:
    | "react-boundary"
    | "window-error"
    | "unhandled-rejection"
    | "api"
    | "manual";
  componentStack?: string;
}

export interface ErrorReporter {
  captureException(error: unknown, context: CaptureContext): void;
}

const NOOP: ErrorReporter = { captureException: () => {} };

const defaultTransport: Transport = (url, body) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  });

/** Request ID from a structured API error, when present (api.ts StructuredError). */
function requestIdOf(error: unknown): string | undefined {
  const id = (error as { requestId?: unknown } | null)?.requestId;
  return typeof id === "string" && id.length <= 128 ? id : undefined;
}

/**
 * Route or API path with identifiers generalised: DAO and proposal slugs carry
 * user-chosen names, so they never leave the browser. Query and hash are dropped.
 */
export function routeTemplate(path: string): string {
  return scrubString(path.split(/[?#]/)[0]!)
    .replace(/\/daos\/[^/]+/, "/daos/:daoSlug")
    .replace(/\/proposals\/[^/]+/, "/proposals/:proposalSlug")
    .replace(/\/\d+(?=\/|$)/g, "/:id");
}

/** DAO id (public, numeric) from a `/daos/<id>-<name>` route. */
export function daoIdOf(pathname: string): string | undefined {
  return /^\/daos\/(\d+)/.exec(pathname)?.[1];
}

const MAX_BREADCRUMBS = 20;
const breadcrumbs: string[] = [];

/** Keep the last {@link MAX_BREADCRUMBS} navigation and API steps. O(1) space. */
export function addBreadcrumb(
  category: "navigation" | "api",
  message: string,
  at = Date.now(),
): void {
  breadcrumbs.push(
    `${new Date(at).toISOString()} ${category} ${scrubString(message)}`,
  );
  if (breadcrumbs.length > MAX_BREADCRUMBS) breadcrumbs.shift();
}

export function clearBreadcrumbs(): void {
  breadcrumbs.length = 0;
}

function toOtlp(
  cfg: ReporterConfig,
  error: unknown,
  context: CaptureContext,
  pathname: string,
  now: number,
) {
  const err = error instanceof Error ? error : new Error(String(error));
  const attr = (key: string, value: string | undefined) =>
    value === undefined
      ? null
      : { key, value: { stringValue: scrubString(value) } };
  const attributes = [
    attr("exception.type", err.name),
    attr("exception.stacktrace", err.stack?.slice(0, 4000)),
    attr("exception.component_stack", context.componentStack?.slice(0, 2000)),
    attr("request.id", requestIdOf(error)),
    attr("http.route", routeTemplate(pathname)),
    attr("dao.id", daoIdOf(pathname)),
    attr("breadcrumbs", breadcrumbs.join("\n") || undefined),
    attr("error.mechanism", context.mechanism),
    attr("service.version", cfg.release),
    attr("deployment.environment", cfg.environment),
  ].filter((a) => a !== null);
  return {
    resourceLogs: [
      {
        scopeLogs: [
          {
            logRecords: [
              {
                timeUnixNano: String(now * 1_000_000),
                severityText: "ERROR",
                body: { stringValue: scrubString(err.message).slice(0, 1000) },
                attributes: scrubValue(attributes),
              },
            ],
          },
        ],
      },
    ],
  };
}

export function createErrorReporter(cfg: ReporterConfig): ErrorReporter {
  if (!cfg.endpoint) return NOOP;
  const transport = cfg.transport ?? defaultTransport;
  const random = cfg.random ?? Math.random;
  const now = cfg.now ?? Date.now;
  const url = `${cfg.endpoint.replace(/\/$/, "")}/v1/logs`;
  let windowStart = 0;
  let sentInWindow = 0;

  const withinRateLimit = (t: number): boolean => {
    if (t - windowStart >= 60_000) {
      windowStart = t;
      sentInWindow = 0;
    }
    if (sentInWindow >= cfg.maxPerMinute) return false;
    sentInWindow += 1;
    return true;
  };

  return {
    captureException(error, context) {
      const t = now();
      if (random() >= cfg.sampleRate || !withinRateLimit(t)) return;
      const pathname =
        typeof window !== "undefined" ? window.location.pathname : "";
      const body = JSON.stringify(toOtlp(cfg, error, context, pathname, t));
      // Reporting must never throw into the app or re-enter the error path.
      Promise.resolve()
        .then(() => transport(url, body))
        .catch(() => {});
    },
  };
}

let active: ErrorReporter = NOOP;

/** Initialise the app-wide reporter. Call once, before rendering. */
export function initErrorReporting(cfg: ReporterConfig): void {
  active = createErrorReporter(cfg);
}

export function reportError(error: unknown, context: CaptureContext): void {
  active.captureException(error, context);
}

/** Route window errors and unhandled rejections to the reporter. */
export function installGlobalErrorHooks(target: Window = window): () => void {
  const onError = (event: ErrorEvent) =>
    reportError(event.error ?? new Error(event.message), {
      mechanism: "window-error",
    });
  const onRejection = (event: PromiseRejectionEvent) =>
    reportError(event.reason, { mechanism: "unhandled-rejection" });
  target.addEventListener("error", onError);
  target.addEventListener("unhandledrejection", onRejection);
  return () => {
    target.removeEventListener("error", onError);
    target.removeEventListener("unhandledrejection", onRejection);
  };
}

/**
 * Build the reporter configuration from Vite env values. Invalid numbers fall
 * back to defaults; the sample rate is clamped to [0, 1].
 */
export function reporterConfigFromEnv(
  env: Record<string, string | undefined>,
): ReporterConfig {
  const rate = Number(env.VITE_ERROR_SAMPLE_RATE ?? "1");
  const perMinute = Number.parseInt(env.VITE_ERROR_MAX_PER_MINUTE ?? "30", 10);
  return {
    endpoint: env.VITE_ERROR_REPORTING_ENDPOINT || undefined,
    release: env.VITE_RELEASE || "unknown",
    environment: env.MODE || "production",
    sampleRate: Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1,
    maxPerMinute: Number.isFinite(perMinute) && perMinute > 0 ? perMinute : 30,
  };
}
