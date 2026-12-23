use soroban_sdk::{contracttype, BytesN, Env};

#[contracttype]
#[derive(Clone)]
pub enum DelegationKey {
    Active(BytesN<32>),
    Revoked(BytesN<32>),
    UsedNullifier(BytesN<32>),
}

pub fn register_delegation(env: &Env, commitment: &BytesN<32>) -> bool {
    if env.storage().persistent().has(&DelegationKey::Revoked(commitment.clone())) {
        return false;
    }
    env.storage().persistent().set(&DelegationKey::Active(commitment.clone()), &true);
    true
}

pub fn revoke_delegation(env: &Env, commitment: &BytesN<32>) -> bool {
    env.storage().persistent().remove(&DelegationKey::Active(commitment.clone()));
    env.storage().persistent().set(&DelegationKey::Revoked(commitment.clone()), &true);
    true
}

pub fn is_delegation_active(env: &Env, commitment: &BytesN<32>) -> bool {
    let active = env.storage().persistent().has(&DelegationKey::Active(commitment.clone()));
    let revoked = env.storage().persistent().has(&DelegationKey::Revoked(commitment.clone()));
    active && !revoked
}

pub fn consume_delegation_nullifier(env: &Env, nullifier: &BytesN<32>) -> bool {
    let key = DelegationKey::UsedNullifier(nullifier.clone());
    if env.storage().persistent().has(&key) {
        return false;
    }
    env.storage().persistent().set(&key, &true);
    true
}
