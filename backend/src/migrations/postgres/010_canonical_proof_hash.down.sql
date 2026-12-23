DROP INDEX IF EXISTS idx_proof_commitments_canonical;
ALTER TABLE proof_commitments DROP COLUMN IF EXISTS canonical_proof_hash;