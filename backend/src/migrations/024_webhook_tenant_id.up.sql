-- Migration 024: Add tenant_id to webhook_subscriptions for tenant-scoped management.
-- Existing rows without a tenant are assigned an empty string; operators should
-- migrate those rows to real tenant IDs before enforcing the NOT NULL constraint.

ALTER TABLE webhook_subscriptions ADD COLUMN tenant_id TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_webhook_subscriptions_tenant_id
  ON webhook_subscriptions (tenant_id);
