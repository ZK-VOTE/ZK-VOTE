ALTER TABLE proof_commitments ADD COLUMN IF NOT EXISTS nullifier_hash TEXT;
UPDATE proof_commitments SET wallet_address = NULL;
UPDATE proof_commitments SET nullifier = '';
DROP INDEX IF EXISTS idx_commitments_wallet;
DROP INDEX IF EXISTS idx_commitments_nullifier;
CREATE INDEX IF NOT EXISTS idx_commitments_nullifier_hash
  ON proof_commitments(nullifier_hash);