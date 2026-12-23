CREATE TABLE IF NOT EXISTS backup_keys (
  key_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  source TEXT NOT NULL,
  current INTEGER NOT NULL DEFAULT 1,
  rotated_from TEXT,
  event_type TEXT NOT NULL DEFAULT 'created'
);
CREATE INDEX IF NOT EXISTS idx_backup_keys_created ON backup_keys(created_at);
CREATE INDEX IF NOT EXISTS idx_backup_keys_rotated_from ON backup_keys(rotated_from);