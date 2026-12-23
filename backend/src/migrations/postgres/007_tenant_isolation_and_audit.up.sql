-- ============================================
-- Migration 007: Multi-tenant resource isolation & audit trail backfill (Postgres)
-- ============================================
--
-- See 007_tenant_isolation_and_audit.up.sql (sqlite) for the full note:
-- tenant_id scopes each API client's own private resources, derived from
-- req.authClientId; 'default' is just the backfill value for pre-existing
-- rows. Public on-chain data (DAOs, proposals, votes) is not tenant-scoped.

-- The runtime SQLite bootstrap creates these tables outside the migration
-- chain. PostgreSQL must create their equivalents before adding tenant keys.
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  timestamp TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  action TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  auth_token_id TEXT,
  ip_hash TEXT,
  request_id TEXT,
  params TEXT,
  status_code INTEGER,
  prev_hash TEXT,
  hash TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_log_timestamp ON audit_log(timestamp);
CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);
CREATE INDEX IF NOT EXISTS idx_audit_log_archived ON audit_log(archived_at);

CREATE TABLE IF NOT EXISTS transaction_log (
  nullifier_hash TEXT PRIMARY KEY,
  tx_hash TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  updated_at TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);

-- 1. Add tenant_id to audit_log and backfill NULL audit entries
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default';
UPDATE audit_log SET tenant_id = 'default' WHERE tenant_id IS NULL;
UPDATE audit_log SET prev_hash = '0000000000000000000000000000000000000000000000000000000000000000' WHERE prev_hash IS NULL;
CREATE INDEX IF NOT EXISTS idx_audit_log_tenant ON audit_log(tenant_id);

-- 2. Add tenant_id to transaction_log
ALTER TABLE transaction_log ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default';
CREATE INDEX IF NOT EXISTS idx_transaction_log_tenant ON transaction_log(tenant_id);

-- 3. Create payment_jobs with hash PK and amount BigInt
CREATE TABLE IF NOT EXISTS payment_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'default',
  amount BIGINT NOT NULL DEFAULT 0,
  ops TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
CREATE INDEX IF NOT EXISTS idx_payment_jobs_tenant ON payment_jobs(tenant_id);

-- 4. Add tenant_id to events
ALTER TABLE events ADD COLUMN IF NOT EXISTS tenant_id TEXT DEFAULT 'default';
CREATE INDEX IF NOT EXISTS idx_events_tenant ON events(tenant_id);
