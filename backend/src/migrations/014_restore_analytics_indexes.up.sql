-- Re-apply idempotently for databases whose historical PostgreSQL 004 was
-- consumed by relay metadata encryption rather than analytics indexes.
CREATE INDEX IF NOT EXISTS idx_events_type_timestamp ON events(type, timestamp);
CREATE INDEX IF NOT EXISTS idx_events_verified_type ON events(verified, type);
CREATE INDEX IF NOT EXISTS idx_daos_member_count ON daos(member_count);
CREATE INDEX IF NOT EXISTS idx_vote_receipts_dao_proposal ON vote_receipts(dao_id, proposal_id);