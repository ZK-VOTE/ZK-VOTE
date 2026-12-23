CREATE TABLE IF NOT EXISTS proposal_lifecycle_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  dao_id BIGINT NOT NULL,
  wallet_address_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  UNIQUE(dao_id, wallet_address_hash)
);
CREATE INDEX IF NOT EXISTS idx_proposal_lifecycle_subscriptions_dao
  ON proposal_lifecycle_subscriptions(dao_id);
CREATE INDEX IF NOT EXISTS idx_proposal_lifecycle_subscriptions_active
  ON proposal_lifecycle_subscriptions(dao_id, active);
CREATE INDEX IF NOT EXISTS idx_proposal_lifecycle_subscriptions_unique
  ON proposal_lifecycle_subscriptions(dao_id, wallet_address_hash);

CREATE TABLE IF NOT EXISTS proposal_lifecycle_notifications (
  id BIGSERIAL PRIMARY KEY,
  dao_id BIGINT NOT NULL,
  proposal_id BIGINT NOT NULL,
  event_type TEXT NOT NULL,
  wallet_address_hash TEXT NOT NULL,
  delivered INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  UNIQUE(dao_id, proposal_id, event_type, wallet_address_hash)
);
CREATE INDEX IF NOT EXISTS idx_proposal_lifecycle_notifications_dao
  ON proposal_lifecycle_notifications(dao_id);
CREATE INDEX IF NOT EXISTS idx_proposal_lifecycle_notifications_event
  ON proposal_lifecycle_notifications(dao_id, event_type);
CREATE INDEX IF NOT EXISTS idx_proposal_lifecycle_notifications_unique
  ON proposal_lifecycle_notifications(dao_id, proposal_id, event_type, wallet_address_hash);