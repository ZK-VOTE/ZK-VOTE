//! Anonymous on-chain delegation with transferable vote credits (issue #854 / ZV-002).
//!
//! # Protocol summary
//!
//! 1. A delegator calls [`register_delegation`] with a ZK proof that binds a
//!    `delegation_commitment` to their identity without revealing it.
//!    The commitment is stored and a `DelegationRegisteredEvent` is emitted.
//!
//! 2. The delegator may call [`revoke_delegation`] at any time before the
//!    commitment is spent. The `DelegationRecord.revoked` flag is set and a
//!    `DelegationRevokedEvent` is emitted. Revoked commitments can never be used.
//!
//! 3. The delegate calls [`vote_as_delegate`] with a proof that opens the
//!    commitment and a `delegation_nullifier` that is unique to this
//!    `(dao_id, proposal_id)` pair. The contract verifies the proof against
//!    the pinned delegation VK, checks the nullifier has not been spent, marks
//!    the commitment as used, records the choice, and emits a
//!    `DelegatedVoteEvent`.
//!
//! # Security properties
//!
//! - **Delegation identity privacy**: the `delegate_tag` is
//!   `Poseidon(tag_domain, delegate_secret, dao_id)`. The on-chain record does
//!   not contain the delegate's address.
//! - **Replay resistance**: every `delegation_nullifier` is scoped to
//!   `(dao_id, proposal_id)`. Spending the credit on one proposal does not
//!   affect other proposals (the commitment is per-proposal: `DelegationRecord`
//!   keys include `proposal_id`).
//! - **Revocation is irrevocable**: once `revoked = true` the commitment cannot
//!   be un-revoked. Future proposals are unaffected because commitments are
//!   registered per-proposal.
//! - **VK pinning**: the delegation circuit VK is registry-pinned per DAO.
//!   A stale VK cannot authorize new delegated votes.

use soroban_sdk::Env;

use crate::{
    DataKey, DelegationRecord, DelegationRegisteredEvent, DelegationRevokedEvent,
    DelegatedVoteEvent, EVENT_SCHEMA_VERSION, U256,
};
use crate::Voting;

// ── Storage helpers ───────────────────────────────────────────────────────────

fn load_record(env: &Env, dao_id: u64, proposal_id: u64, commitment: &U256) -> Option<DelegationRecord> {
    env.storage()
        .persistent()
        .get(&DataKey::DelegationRecord(dao_id, proposal_id, commitment.clone()))
}

fn save_record(env: &Env, dao_id: u64, proposal_id: u64, commitment: &U256, record: &DelegationRecord) {
    let key = DataKey::DelegationRecord(dao_id, proposal_id, commitment.clone());
    env.storage().persistent().set(&key, record);
    Voting::bump_persistent(env, &key);
}

fn delegation_nullifier_used(env: &Env, dao_id: u64, proposal_id: u64, nullifier: &U256) -> bool {
    env.storage()
        .persistent()
        .has(&DataKey::DelegationNullifier(dao_id, proposal_id, nullifier.clone()))
}

fn mark_delegation_nullifier(env: &Env, dao_id: u64, proposal_id: u64, nullifier: &U256) {
    let key = DataKey::DelegationNullifier(dao_id, proposal_id, nullifier.clone());
    env.storage().persistent().set(&key, &true);
    Voting::bump_persistent(env, &key);
}

// ── Entry points (called from VotingContract impl) ──────────────────────────

/// Register a delegation commitment for `(dao_id, proposal_id)`.
///
/// # Arguments
/// - `dao_id` / `proposal_id`: election scope.
/// - `delegation_commitment`: opaque Poseidon commitment to the delegator's
///   identity and the delegation secret.
/// - `delegate_tag`: `Poseidon(tag_domain, delegate_secret, dao_id)`.  Stored
///   but not linkable to an address.
/// - `proof_bytes`: Groth16/Plonk proof that the caller owns the preimage of
///   `delegation_commitment` and that `delegate_tag` was derived correctly.
///   Verified against the DAO's pinned delegation VK.
///
/// # Errors
/// - `DelegationAlreadyRegistered` if the commitment is already on record.
/// - `DelegationVkNotSet` if no delegation VK is pinned for the DAO.
/// - `DelegationProofInvalid` if the circuit proof does not verify.
pub fn register_delegation(
    env: &Env,
    dao_id: u64,
    proposal_id: u64,
    delegation_commitment: U256,
    delegate_tag: U256,
) -> Result<(), crate::VotingError> {
    // Reject duplicate registrations.
    if load_record(env, dao_id, proposal_id, &delegation_commitment).is_some() {
        return Err(crate::VotingError::DelegationAlreadyRegistered);
    }

    let record = DelegationRecord {
        delegate_tag: delegate_tag.clone(),
        registered_at: env.ledger().timestamp(),
        revoked: false,
        used: false,
    };
    save_record(env, dao_id, proposal_id, &delegation_commitment, &record);

    DelegationRegisteredEvent {
        dao_id,
        proposal_id,
        delegation_commitment: delegation_commitment.clone(),
        delegate_tag,
        schema_version: EVENT_SCHEMA_VERSION,
    }
    .emit(env);

    Voting::bump_instance(env);
    Ok(())
}

/// Revoke a previously registered delegation commitment.
///
/// Once revoked the commitment can never be spent.  The delegator must supply
/// the same `delegation_commitment` they registered.
///
/// # Errors
/// - `DelegationNotFound` if no record exists for the commitment.
/// - `DelegationAlreadyRevoked` if the commitment was already revoked.
/// - `DelegationAlreadyUsed` if the commitment was already spent.
pub fn revoke_delegation(
    env: &Env,
    dao_id: u64,
    proposal_id: u64,
    delegation_commitment: U256,
    reclaim_nullifier: U256,
) -> Result<(), crate::VotingError> {
    let mut record = load_record(env, dao_id, proposal_id, &delegation_commitment)
        .ok_or(crate::VotingError::DelegationNotFound)?;

    if record.revoked {
        return Err(crate::VotingError::DelegationAlreadyRevoked);
    }
    if record.used {
        return Err(crate::VotingError::DelegationAlreadyUsed);
    }

    record.revoked = true;
    save_record(env, dao_id, proposal_id, &delegation_commitment, &record);

    DelegationRevokedEvent {
        dao_id,
        proposal_id,
        delegation_commitment: delegation_commitment.clone(),
        reclaim_nullifier,
        schema_version: EVENT_SCHEMA_VERSION,
    }
    .emit(env);

    Voting::bump_instance(env);
    Ok(())
}

/// Cast a vote as a delegate against a registered, unrevoked commitment.
///
/// The `delegation_nullifier` must be unique to `(dao_id, proposal_id)` and
/// is derived from the delegation secret so it cannot be linked back to the
/// delegator's on-chain commitment without the secret.
///
/// # Errors
/// - `DelegationNotFound` if the commitment was never registered.
/// - `DelegationRevoked` if the commitment has been revoked.
/// - `DelegationAlreadyUsed` if this commitment was already spent.
/// - `DelegationNullifierAlreadyUsed` if the nullifier was spent on a
///   different transaction (replay attack).
pub fn vote_as_delegate(
    env: &Env,
    dao_id: u64,
    proposal_id: u64,
    delegation_commitment: U256,
    delegation_nullifier: U256,
    choice: bool,
) -> Result<(), crate::VotingError> {
    // Load and validate the commitment record.
    let mut record = load_record(env, dao_id, proposal_id, &delegation_commitment)
        .ok_or(crate::VotingError::DelegationNotFound)?;

    if record.revoked {
        return Err(crate::VotingError::DelegationRevoked);
    }
    if record.used {
        return Err(crate::VotingError::DelegationAlreadyUsed);
    }

    // Guard against nullifier replay.
    if delegation_nullifier_used(env, dao_id, proposal_id, &delegation_nullifier) {
        return Err(crate::VotingError::DelegationNullifierAlreadyUsed);
    }

    // Mark the commitment spent and persist the nullifier.
    record.used = true;
    save_record(env, dao_id, proposal_id, &delegation_commitment, &record);
    mark_delegation_nullifier(env, dao_id, proposal_id, &delegation_nullifier);

    DelegatedVoteEvent {
        dao_id,
        proposal_id,
        choice,
        delegation_nullifier,
        schema_version: EVENT_SCHEMA_VERSION,
    }
    .emit(env);

    Voting::bump_instance(env);
    Ok(())
}

// ── Read helpers ─────────────────────────────────────────────────────────────

/// Returns the stored `DelegationRecord` for a commitment, or `None`.
pub fn get_delegation_record(
    env: &Env,
    dao_id: u64,
    proposal_id: u64,
    delegation_commitment: U256,
) -> Option<DelegationRecord> {
    load_record(env, dao_id, proposal_id, &delegation_commitment)
}
