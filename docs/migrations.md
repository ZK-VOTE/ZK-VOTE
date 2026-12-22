# Migration layout and numbering (issue #1077)

## Why this exists

`backend/src/migrations/` (SQLite) and `backend/src/migrations/postgres/` (Postgres) are the two
dialect-specific migration sets loaded by `migrate.ts` / `migratePg.ts` via `loadMigrations()`.
Historically the sets drifted: duplicate numeric IDs existed in both folders and the Postgres set
omitted several tables present in SQLite. That makes fresh-DB ordering ambiguous and breaks
migration↔db-types parity.

## Rules (enforced)

1. **Unique numeric IDs per dialect folder.** `loadMigrations()` now fails closed if two migration
   files share the same numeric prefix (e.g. two `017_*.up.sql` files). Fresh-DB setup must be
   deterministic.
2. **Ordered, append-only numbering.** New migrations get the next unused numeric ID in that folder.
   Never reuse or renumber an ID that may have been applied to any environment.
3. **Up/down pair required.** Every `NNN_name.up.sql` must have a matching `NNN_name.down.sql`.
4. **Dialect parity is intentional, not accidental.** SQLite is the default embedded backend;
   Postgres is the shared/multi-relay backend (see `docs/spikes/305-pluggable-relay-db.md`).
   The Postgres set may legitimately lag or differ where a feature is SQLite-only, but any
   divergence must be documented here with a reason.

## Current intentional divergence (SQLite vs Postgres)

- **Postgres-only / named differently:** `004_relay_metadata_encryption` (Postgres) corresponds to
  SQLite `012_relay_metadata_encryption`; numbering differs because the Postgres set was created as
  a port. Do not "fix" by renaming applied migrations; reconcile via a future explicit port/mapping
  migration if a unified numbering is required.
- **Postgres includes:** `012_sep24_session_persistence` (shared session store; multi-replica).
- **SQLite includes (not yet ported to Postgres):** analytics/index/backup/privacy/ledger/token/
  bridge/treasury/onboarding/relayer-approval migrations (`004,008,009,013-027` in the SQLite set).
  These tables back features that currently target the embedded SQLite relay. Port to Postgres before
  enabling the corresponding feature on `DB_BACKEND=postgres`.
- **Spanner:** design-only / not wired end-to-end (`dbDialect.ts`); no migration set.

## Authoritative backend

- **Default / authoritative for single-relay operation:** SQLite (`DB_BACKEND=sqlite`).
- **Authoritative for shared/multi-relay operation:** Postgres (`DB_BACKEND=postgres`) once the
  required feature migrations are ported and parity-verified.

## Operator checklist

- Fresh DB: run `migrateUp` (SQLite) / `migrateUpPg` (Postgres) and confirm no duplicate-ID error.
- Upgrade: run migrations forward only; never reorder applied IDs. Take a backup before applying.
- Rollback: use the matching `.down.sql` for the last applied migration; rehearse on a staging copy.
- After schema changes: regenerate `backend/src/generated/db-types.ts` from a clean migrated DB and
  commit it with the migration (CI enforces migration↔db-types parity).

## Verification (no-build sanity)

- `loadMigrations()` throws on duplicate numeric IDs (unit-level guard in code).
- CI `backend` job runs migration/DB-type parity checks; keep generated types in sync.
