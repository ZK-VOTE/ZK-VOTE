DROP INDEX IF EXISTS idx_events_tenant;
DROP INDEX IF EXISTS idx_payment_jobs_tenant;
DROP INDEX IF EXISTS idx_transaction_log_tenant;
DROP INDEX IF EXISTS idx_audit_log_tenant;

-- Preserve payment job records on rollback just as the SQLite migration does.
DO $$
BEGIN
	IF to_regclass('payment_jobs') IS NOT NULL
		 AND to_regclass('payment_jobs_rollback_007') IS NULL THEN
		ALTER TABLE payment_jobs RENAME TO payment_jobs_rollback_007;
	END IF;
END $$;

ALTER TABLE audit_log DROP COLUMN IF EXISTS tenant_id;
ALTER TABLE transaction_log DROP COLUMN IF EXISTS tenant_id;
ALTER TABLE events DROP COLUMN IF EXISTS tenant_id;
