# Backend singletons & import-cycle policy (#1072)

`backend/src` is mid-migration to explicit dependency injection (#358). The
composition root (`src/composition-root.ts`) constructs services and injects
their dependencies; module-level mutable singletons are allowed only when they
are process-global by nature. This file is the allowlist plus the enforcement
policy for import cycles.

## Import-cycle enforcement

`npm run cycles:check` (`scripts/check-import-cycles.mjs`) scans every
`backend/src` module, resolves relative `.js` specifiers to their `.ts`
siblings, builds the module graph and fails on any cycle. CI runs it on every
backend job.

Historical cycle, now broken:

- `services/db.ts` ↔ `services/kysely.ts` — `kysely.ts` used to import
  `getDb()` from `db.ts` while `db.ts` imported the shared `kysely` handle.
  `kysely.ts` now takes the SQLite handle through an injected provider
  (`setSqliteDatabaseProvider()`), which `db.ts` wires during boot. The edge
  `db.ts → kysely.ts` remains (one direction only), so the graph is acyclic
  and the cycle detector reports none.

If a cycle is genuinely unavoidable, invert it first (inject a port or a
provider, as above). Only then: record the pair in the allowlist inside
`scripts/check-import-cycles.mjs` with a justification here. The allowlist is
expected to shrink, never grow.

## Singleton allowlist

| Module-level state | Why it stays process-global |
| --- | --- |
| `services/logger.ts` (`log`, `logger`) | Structured logging is process-wide by design; every service also receives the logger through DI where it matters. |
| `services/metrics.ts` + `prom-client` registry | Prometheus registries are process-global; duplicate registration would throw. Metrics remain module-scoped counters/gauges by design (documented exception in #358). |
| `services/stellar.ts` (`server`, `relayerKeypair`, `relayerRotation`, `sequenceManager`) | RPC pool + keypair construction is expensive and process-wide. Consumers receive a `StellarContext` (`services/interfaces.ts`) injected from the composition root instead of importing these names; the composition root is the only module allowed to reach for them (claim route migrated in #1071). |
| `services/db.ts` (`getDb`, `getWriteDb`, `getReadDb`, `closeDb`) | One write + one readonly better-sqlite3 connection per process. Consumers migrate to the injected `DbPort` (`dbPort`, exported from `db.ts` against `services/interfaces.ts`); `createEventDb()` is the single construction path for both handles. |
| `services/kysely.ts` (`kysely`) | One Kysely handle over the shared write connection; lazily connected and provider-backed so importing it has no side effects. |
| `services/job-scheduler.ts` (`defaultJobScheduler`) | Named process-wide scheduler; services receive a `JobScheduler` through the composition root. |
| `services/sync.ts` cache proxies | Read-mostly DAO membership caches keyed by DAO id; invalidation is broadcast cluster-wide. |

Removed in this change:

- `services/dbWorkerPool.ts` and `services/dbWorker.ts` — dead worker-pool
  state holders referenced only by their own test; deleted alongside that test
  (no production module imported them).

Still to sweep (M5 follow-up, not in this change): timer/scheduler handles
owned inside individual service modules (`authScheduler`, `memory-monitor`,
`endpoint-pool`, `confirmation-queue`, `ipfs-monitor`) — each exposes start/stop
pairs and is registered with the supervisor or worker registry at boot.
