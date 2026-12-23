CREATE TABLE IF NOT EXISTS analytics_aggregates (
  dao_id BIGINT PRIMARY KEY,
  joint_public_key TEXT NOT NULL,
  aggregate_c1 TEXT NOT NULL,
  aggregate_c2 TEXT NOT NULL,
  contribution_count BIGINT NOT NULL DEFAULT 0,
  threshold_t INTEGER NOT NULL DEFAULT 0,
  threshold_n INTEGER NOT NULL DEFAULT 0,
  decrypted INTEGER NOT NULL DEFAULT 0 CHECK(decrypted IN (0, 1)),
  last_decrypted_tally TEXT,
  decrypted_at TEXT,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
CREATE INDEX IF NOT EXISTS idx_analytics_aggregates_dao ON analytics_aggregates(dao_id);

CREATE TABLE IF NOT EXISTS privacy_budget (
  dao_id BIGINT PRIMARY KEY,
  epsilon_budget DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  epsilon_spent DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  epsilon_per_query DOUBLE PRECISION NOT NULL DEFAULT 0.1,
  min_cohort INTEGER NOT NULL DEFAULT 5,
  window_started_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  updated_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
);
CREATE INDEX IF NOT EXISTS idx_privacy_budget_dao ON privacy_budget(dao_id);