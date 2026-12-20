-- Migration 024 rollback: SQLite does not support DROP COLUMN directly on older versions.
-- This is a no-op placeholder; use a table-rebuild strategy if a rollback is needed.
SELECT 1;
