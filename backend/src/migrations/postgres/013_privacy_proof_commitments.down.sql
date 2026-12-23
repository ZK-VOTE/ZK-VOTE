DROP INDEX IF EXISTS idx_commitments_nullifier_hash;
-- Scrubbed historical wallet/nullifier values cannot be restored.
CREATE INDEX IF NOT EXISTS idx_commitments_nullifier ON proof_commitments(nullifier);
CREATE INDEX IF NOT EXISTS idx_commitments_wallet ON proof_commitments(wallet_address);