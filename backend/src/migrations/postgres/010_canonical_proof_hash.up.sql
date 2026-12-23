CREATE TABLE IF NOT EXISTS proof_commitments (
  commitment_hash TEXT PRIMARY KEY,
  nullifier TEXT NOT NULL DEFAULT '',
  dao_id BIGINT NOT NULL,
  proposal_id BIGINT NOT NULL,
  wallet_address TEXT,
  timestamp BIGINT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  canonical_proof_hash TEXT
);
ALTER TABLE proof_commitments ADD COLUMN IF NOT EXISTS canonical_proof_hash TEXT;
CREATE INDEX IF NOT EXISTS idx_commitments_nullifier ON proof_commitments(nullifier);
CREATE INDEX IF NOT EXISTS idx_commitments_wallet ON proof_commitments(wallet_address);
CREATE INDEX IF NOT EXISTS idx_proof_commitments_canonical
  ON proof_commitments(canonical_proof_hash);