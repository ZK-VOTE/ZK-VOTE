#![no_std]
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, symbol_short, Address,
    Bytes, BytesN, Env, IntoVal, Symbol, Vec, U256,
};

mod poseidon_params;
mod poseidon_params_bls12_381;

const SBT_CONTRACT: Symbol = symbol_short!("sbt");
const REGISTRY: Symbol = symbol_short!("registry");
const STORAGE_CATEGORY_MEMBERSHIP: u32 = 2;
const LEAF_BYTES: u64 = 64;
const VOTING_CONTRACT_KEY: Symbol = symbol_short!("voting");
const DEFAULT_MAX_ROOTS: u32 = 30;
const MIN_MAX_ROOTS: u32 = 10;
const MAX_MAX_ROOTS: u32 = 100;
// Circuit depth must match vote.circom. Supports ~262K members (2^18 = 262,144)
const MAX_TREE_DEPTH: u32 = 18;
// #541 rent economics: Persistent ~10x Temporary. Roots + config are the only
// Persistent/Instance keys (long-lived, TTL-extended via extend_ttl); leaves
// (LeafValue/FilledSubtrees bulk) belong in Temporary. See backend stellar.ts
// rentTierFor()/shouldExtendTtl() and formal-model rent budget.
const RENT_ROOT_PERSISTENT: bool = true;
const RENT_LEAF_TEMPORARY: bool = true;
// Per-member registration cooldown: minimum seconds a member must wait before
// registering another commitment in the tree. Prevents tree spam from members
// churning commitments (e.g. re-registering after reinstate) (#371).
const MIN_REGISTRATION_INTERVAL_SECS: u64 = 3600;
const ZEROS_CACHE: Symbol = symbol_short!("zeros");
const ZEROS_CACHE_BLS: Symbol = symbol_short!("z_bls");
const VERSION: u32 = 2;
const VERSION_KEY: Symbol = symbol_short!("ver");

// TTL management: bump on every interaction to keep contract alive
//
// SECURITY (#audit-H1): the previous persistent window was 535_680 ledgers
// (~31 days), refreshed only on the individual record being read or written.
// `MemberLeafIndex(dao, member)` is the guard that makes one address map to at
// most one Merkle leaf, so a member inactive for a full window came back able
// to pass the duplicate check in `register_with_caller` / `self_register` and
// insert a *second* commitment into the tree. The original leaf is never zeroed
// on that path, so both leaves stayed provable — two nullifiers, and therefore
// two ballots, from one identity. `LastRegistrationAt` lapsing in the same
// window silently reset the 1h registration cooldown that exists to slow the
// same thing down.
//
// Soroban has no non-expiring storage, so the cure is the full window the
// protocol allows plus an explicit keepalive: `maxEntryTTL` is 6_312_000
// ledgers (~365 days at 5s/ledger), which is what we now extend to, and
// `sweep_dao` tops up members who are not otherwise active.
const INSTANCE_TTL_THRESHOLD: u32 = 120_960; // ~7 days
const INSTANCE_TTL_EXTEND: u32 = 6_312_000; // ~365 days — protocol maxEntryTTL
const PERSISTENT_TTL_THRESHOLD: u32 = 120_960;
const PERSISTENT_TTL_EXTEND: u32 = 6_312_000; // ~365 days — protocol maxEntryTTL
/// Upper bound on how many leaf/member records one `sweep_dao` call refreshes,
/// so a large DAO cannot push the call past the transaction budget. Callers
/// paginate by advancing `start`.
pub const SWEEP_MAX_RECORDS: u32 = 50;

// Poseidon params cache keys (BN254 — stored in persistent storage)
const POSEIDON_MDS: Symbol = symbol_short!("pos_mds");
const POSEIDON_RC: Symbol = symbol_short!("pos_rc");
// Poseidon params cache keys (BLS12-381)
const POSEIDON_MDS_BLS: Symbol = symbol_short!("mds_bl");
const POSEIDON_RC_BLS: Symbol = symbol_short!("rc_bls");

#[contracterror]
#[derive(Copy, Clone, Eq, PartialEq, Debug)]
pub enum TreeError {
    NotAdmin = 1,
    InvalidDepth = 2,
    TreeInitialized = 3,
    TreeNotInitialized = 4,
    CommitmentExists = 5,
    MemberExists = 6,
    TreeFull = 7,
    NoSbt = 8,
    NotOpenMembership = 9,
    LeafOutOfBounds = 10,
    MemberRemoved = 11,
    MemberNotInTree = 12,
    RootNotFound = 13,
    AlreadyInitialized = 14,
    MemberNotRevoked = 15, // Member hasn't been revoked (for reinstatement)
    CommitmentAlreadyUsed = 16,
    RateLimited = 17,
    MaxRootsOutOfRange = 18,
    RootPinnedByProposal = 19,
    /// Post-quantum tree not initialized for DAO
    Sha3TreeNotInitialized = 20,
    /// C_PQ commitment already stored
    PqCommitmentExists = 21,
    /// Poseidon field symbol is not a supported field
    InvalidField = 22,
    /// Registration is already pending commit-reveal for this member
    CommitmentPending = 23,
    /// No pending commit-reveal registration for this member
    CommitmentNotPending = 24,
    /// Reveal attempted before the one-ledger commit delay elapsed
    CommitmentRevealTooEarly = 25,
    /// Revealed commitment/salt does not match the committed hash
    CommitmentHashMismatch = 26,
    /// Epoch is in the future or was never checkpointed
    UnknownEpoch = 27,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    TreeDepth(u64),                // dao_id -> depth
    NextLeafIndex(u64),            // dao_id -> next index
    FilledSubtrees(u64),           // dao_id -> Vec<U256>
    Roots(u64),                    // dao_id -> Vec<U256> (history)
    LeafIndex(u64, U256),          // (dao_id, commitment) -> index
    MemberLeafIndex(u64, Address), // (dao_id, member) -> index
    LeafValue(u64, u32),           // (dao_id, index) -> commitment (or 0 if removed)
    NextRootIndex(u64),            // dao_id -> next root index counter
    RootIndex(u64, U256),          // (dao_id, root) -> root index
    RevokedAt(u64, U256),          // (dao_id, commitment) -> timestamp when revoked
    ReinstatedAt(u64, U256),       // (dao_id, commitment) -> timestamp when reinstated
    NodeHash(u64, u32, u32),       // (dao_id, level, node_index) -> hash value at that position
    MinValidRootIdx(u64),          // dao_id -> minimum valid root index (after member removals)
    PoseidonField(u64),            // dao_id -> Symbol("BN254") or Symbol("BLS12_381")
    CommitmentUsed(u64, U256),     // (dao_id, commitment) -> true
    MaxRoots(u64),
    LastRegistrationAt(u64, Address),

    // --- Post-Quantum SHA3-256 dual-tree (issue #295) ---
    Sha3Roots(u64),           // dao_id -> Vec<U256> (PQ root history)
    Sha3NextRootIdx(u64),     // dao_id -> next PQ root index counter
    Sha3RootIndex(u64, U256), // (dao_id, pq_root) -> root index
    PqCommitment(U256),       // C_PQ -> (dao_id, proposal_id, member)

    // --- Commit-reveal membership registration (anti-front-running) ---
    PendingRegistration(u64, Address), // (dao_id, member) -> PendingRegistration
    CommitmentSaltHash(u64, BytesN<32>), // (dao_id, hash) -> true (replay guard)

    // --- Epoch checkpointing (revocation-epoch pinning) ---
    Epoch(u64),                // dao_id -> current epoch (u32)
    EpochRoot(u64, u32),       // (dao_id, epoch) -> U256 root
    EpochAdvancedAt(u64, u32), // (dao_id, epoch) -> ledger timestamp
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct PendingRegistration {
    pub commitment_hash: BytesN<32>,
    pub committed_at_ledger: u32,
    pub committed_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct EpochInfo {
    pub epoch: u32,
    pub root: U256,
    pub advanced_at: u64,
}

// Typed Events
#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct TreeInitEvent {
    #[topic]
    pub dao_id: u64,
    pub depth: u32,
    pub empty_root: U256,
    pub root_index: u32,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct CommitEvent {
    #[topic]
    pub dao_id: u64,
    pub commitment: U256,
    pub index: u32,
    pub new_root: U256,
    pub root_index: u32,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct RemovalEvent {
    #[topic]
    pub dao_id: u64,
    #[topic]
    pub member: Address,
    pub index: u32,
    pub new_root: U256,
    pub root_index: u32,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct ReinstatementEvent {
    #[topic]
    pub dao_id: u64,
    #[topic]
    pub member: Address,
    pub reinstated_at: u64,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct ExclusionProofVerified {
    #[topic]
    pub dao_id: u64,
    pub commitment: U256,
    pub is_revoked: bool,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct ContractUpgraded {
    pub from: u32,
    pub to: u32,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct PqCommitmentStored {
    #[topic]
    pub dao_id: u64,
    pub proposal_id: u64,
    pub member: Address,
    pub pq_commitment: U256,
    pub classical_root: U256,
    pub pq_root: U256,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct RootEvictedEvent {
    #[topic]
    pub dao_id: u64,
    pub evicted_root: U256,
    pub roots_len_after: u32,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct CommitmentCommittedEvent {
    #[topic]
    pub dao_id: u64,
    #[topic]
    pub member: Address,
    pub commitment_hash: BytesN<32>,
    pub committed_at_ledger: u32,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct CommitmentRevealedEvent {
    #[topic]
    pub dao_id: u64,
    #[topic]
    pub member: Address,
    pub commitment: U256,
    pub index: u32,
}

#[soroban_sdk::contractevent]
#[derive(Clone, Debug, PartialEq)]
pub struct EpochAdvancedEvent {
    #[topic]
    pub dao_id: u64,
    pub epoch: u32,
    pub root: U256,
    pub advanced_at: u64,
}

#[contract]
pub struct MembershipTree;

#[contractimpl]
impl MembershipTree {
    fn bump_instance(env: &Env) {
        env.storage()
            .instance()
            .extend_ttl(INSTANCE_TTL_THRESHOLD, INSTANCE_TTL_EXTEND);
    }

    fn bump_persistent<K: soroban_sdk::IntoVal<Env, soroban_sdk::Val>>(env: &Env, key: &K) {
        env.storage()
            .persistent()
            .extend_ttl(key, PERSISTENT_TTL_THRESHOLD, PERSISTENT_TTL_EXTEND);
    }

    fn get_max_roots(env: &Env, dao_id: u64) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::MaxRoots(dao_id))
            .unwrap_or(DEFAULT_MAX_ROOTS)
    }

    fn voting_contract(env: &Env) -> Option<Address> {
        env.storage().instance().get(&VOTING_CONTRACT_KEY)
    }

    /// Set the voting contract address for cross-contract root pinning checks.
    /// Must be called by registry (deployer) after deployment.
    pub fn set_voting_contract(env: Env, voting_contract: Address, registry: Address) {
        Self::bump_instance(&env);
        registry.require_auth();
        let expected: Address = env
            .storage()
            .instance()
            .get(&REGISTRY)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        if registry != expected {
            panic_with_error!(&env, TreeError::NotAdmin);
        }
        env.storage()
            .instance()
            .set(&VOTING_CONTRACT_KEY, &voting_contract);
    }

    /// Configure MAX_ROOTS per DAO (range 10–100). Only DAO admin.
    pub fn set_max_roots(env: Env, dao_id: u64, new_max: u32, admin: Address) {
        Self::bump_instance(&env);
        admin.require_auth();
        let sbt_contract = Self::sbt_contract(&env);
        let registry: Address = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("registry"),
            soroban_sdk::vec![&env],
        );
        let dao_admin: Address = env.invoke_contract(
            &registry,
            &symbol_short!("get_admin"),
            soroban_sdk::vec![&env, dao_id.into_val(&env)],
        );
        if dao_admin != admin {
            panic_with_error!(&env, TreeError::NotAdmin);
        }
        if new_max < MIN_MAX_ROOTS || new_max > MAX_MAX_ROOTS {
            panic_with_error!(&env, TreeError::MaxRootsOutOfRange);
        }
        let key = DataKey::MaxRoots(dao_id);
        env.storage().persistent().set(&key, &new_max);
        Self::bump_persistent(&env, &key);
    }

    /// Get configured MAX_ROOTS for a DAO.
    pub fn max_roots(env: Env, dao_id: u64) -> u32 {
        Self::bump_instance(&env);
        Self::get_max_roots(&env, dao_id)
    }

    /// Get current roots vector length for a DAO (used by frontend to compute
    /// distance from FIFO eviction boundary for warning UX).
    pub fn roots_len(env: Env, dao_id: u64) -> u32 {
        Self::bump_instance(&env);
        let roots_key = DataKey::Roots(dao_id);
        let roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        roots.len()
    }

    /// Cross-contract safety check invoked before evicting a root.
    /// - Fixed-mode active proposals whose eligible_root matches: BLOCK eviction
    /// - Trailing-mode with at-risk root: emit AtRiskVoterAlert via voting contract
    fn check_root_eviction_safety(env: &Env, dao_id: u64, candidate_root: &U256) {
        let Some(voting_addr) = Self::voting_contract(env) else {
            return;
        };
        // root_pin(root) returns true if any Active Fixed-mode proposal matches
        let is_pinned: bool = env.invoke_contract(
            &voting_addr,
            &symbol_short!("root_pin"),
            soroban_sdk::vec![
                env,
                dao_id.into_val(env),
                candidate_root.clone().into_val(env),
            ],
        );
        if is_pinned {
            panic_with_error!(env, TreeError::RootPinnedByProposal);
        }
        // Ask voting contract to emit AtRiskVoterAlert for any Trailing-mode
        // proposals whose eligible_root/earliest_idx touches this evicted root.
        let _: () = env.invoke_contract(
            &voting_addr,
            &symbol_short!("chk_risk"),
            soroban_sdk::vec![
                env,
                dao_id.into_val(env),
                candidate_root.clone().into_val(env),
            ],
        );
    }

    /// Internal helper: perform the actual FIFO eviction and emit RootEvictedEvent.
    /// Assumes caller already validated safety (check_root_eviction_safety).
    fn evict_oldest_root(env: &Env, dao_id: u64, roots: &mut Vec<U256>) {
        if let Some(evicted_root) = roots.get(0) {
            let evicted_key = DataKey::RootIndex(dao_id, evicted_root.clone());
            env.storage().persistent().remove(&evicted_key);
            let mut new_roots = Vec::new(env);
            for i in 1..roots.len() {
                if let Some(r) = roots.get(i) {
                    new_roots.push_back(r);
                }
            }
            *roots = new_roots;
            RootEvictedEvent {
                dao_id,
                evicted_root,
                roots_len_after: roots.len(),
            }
            .publish(env);
        }
    }

    /// Constructor: Initialize contract with SBT contract address
    /// Also pre-computes zeros cache to avoid expensive initialization during first DAO creation
    pub fn __constructor(env: Env, sbt_contract: Address, registry: Address) {
        if env.storage().instance().has(&VERSION_KEY) {
            panic_with_error!(&env, TreeError::AlreadyInitialized);
        }
        env.storage().instance().set(&VERSION_KEY, &VERSION);
        ContractUpgraded {
            from: 0,
            to: VERSION,
        }
        .publish(&env);

        env.storage().instance().set(&SBT_CONTRACT, &sbt_contract);
        env.storage().instance().set(&REGISTRY, &registry);

        // Pre-initialize zeros cache during deployment to spread the cost
        // This avoids hitting budget limits during first DAO creation
        Self::ensure_zeros_cache(&env);
    }

    /// Charge new persistent state to the DAO's quota in the registry (#1103).
    /// One cross-contract call; reverts the transaction if the quota is full.
    fn record_storage(env: &Env, dao_id: u64, entries: u32, bytes: u64) {
        let registry: Address = env.storage().instance().get(&REGISTRY).unwrap();
        env.invoke_contract::<()>(
            &registry,
            &Symbol::new(env, "record_storage_footprint"),
            soroban_sdk::vec![
                env,
                dao_id.into_val(env),
                STORAGE_CATEGORY_MEMBERSHIP.into_val(env),
                entries.into_val(env),
                bytes.into_val(env),
                env.current_contract_address().into_val(env),
            ],
        );
    }

    fn release_storage(env: &Env, dao_id: u64, bytes: u64) {
        let registry: Address = env.storage().instance().get(&REGISTRY).unwrap();
        env.invoke_contract::<()>(
            &registry,
            &Symbol::new(env, "release_storage_footprint"),
            soroban_sdk::vec![
                env,
                dao_id.into_val(env),
                STORAGE_CATEGORY_MEMBERSHIP.into_val(env),
                bytes.into_val(env),
                env.current_contract_address().into_val(env),
            ],
        );
    }

    fn sbt_contract(env: &Env) -> Address {
        env.storage()
            .instance()
            .get(&SBT_CONTRACT)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized))
    }

    /// Initialize a tree for a specific DAO
    /// Only DAO admin can initialize (via SBT contract which checks registry)
    /// `field` is `"BN254"` or `"BLS12_381"`
    pub fn init_tree(env: Env, dao_id: u64, depth: u32, field: Symbol, admin: Address) {
        Self::bump_instance(&env);
        admin.require_auth();

        // Verify admin owns the DAO via SBT -> Registry chain
        let sbt_contract: Address = Self::sbt_contract(&env);
        let registry: Address = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("registry"),
            soroban_sdk::vec![&env],
        );
        let dao_admin: Address = env.invoke_contract(
            &registry,
            &symbol_short!("get_admin"),
            soroban_sdk::vec![&env, dao_id.into_val(&env)],
        );
        if dao_admin != admin {
            panic_with_error!(&env, TreeError::NotAdmin);
        }

        if depth == 0 || depth > MAX_TREE_DEPTH {
            panic_with_error!(&env, TreeError::InvalidDepth);
        }

        // SECURITY: reject anything that is not an exact supported field symbol.
        // An unrecognised symbol would silently fall through to the BN254
        // parameter table in hash_pair/zero_at_level_for_field, producing a DAO
        // that hashes differently from its circuits — permanently and invisibly.
        Self::assert_valid_field(&env, &field);

        let depth_key = DataKey::TreeDepth(dao_id);
        if env.storage().persistent().has(&depth_key) {
            panic_with_error!(&env, TreeError::TreeInitialized);
        }

        // Store tree parameters
        env.storage().persistent().set(&depth_key, &depth);
        Self::bump_persistent(&env, &depth_key);
        let next_leaf_key = DataKey::NextLeafIndex(dao_id);
        env.storage().persistent().set(&next_leaf_key, &0u32);
        Self::bump_persistent(&env, &next_leaf_key);

        // Store Poseidon field
        let field_key = DataKey::PoseidonField(dao_id);
        env.storage().persistent().set(&field_key, &field);
        Self::bump_persistent(&env, &field_key);

        // Initialize root index counter
        let next_root_key = DataKey::NextRootIndex(dao_id);
        env.storage().persistent().set(&next_root_key, &0u32);
        Self::bump_persistent(&env, &next_root_key);

        // Initialize filled subtrees with zeros (use cached zeros for O(1) lookup)
        let mut filled = Vec::new(&env);
        for level in 0..depth {
            filled.push_back(Self::zero_at_level_for_field(&env, level, &field));
        }
        let filled_key = DataKey::FilledSubtrees(dao_id);
        env.storage().persistent().set(&filled_key, &filled);
        Self::bump_persistent(&env, &filled_key);

        // Initialize root history with empty tree root (cached zero at depth level)
        let empty_root = Self::zero_at_level_for_field(&env, depth, &field);
        let mut roots = Vec::new(&env);
        roots.push_back(empty_root.clone());
        let roots_key = DataKey::Roots(dao_id);
        env.storage().persistent().set(&roots_key, &roots);
        Self::bump_persistent(&env, &roots_key);

        // Store root index for empty root
        let root_idx_key = DataKey::RootIndex(dao_id, empty_root.clone());
        env.storage().persistent().set(&root_idx_key, &0u32);
        Self::bump_persistent(&env, &root_idx_key);

        // Epoch 0 is the empty-tree checkpoint. Voting contracts pin proofs to
        // an epoch root, so the genesis epoch must be a real entry.
        Self::init_epoch_zero(&env, dao_id, empty_root.clone());

        TreeInitEvent {
            dao_id,
            depth,
            empty_root,
            root_index: 0,
        }
        .publish(&env);
    }

    /// Initialize tree from registry during DAO initialization
    /// This function is called by the registry contract during create_and_init_dao
    /// to avoid re-entrancy issues. The registry is a trusted system contract.
    /// `field` is `"BN254"` or `"BLS12_381"`
    pub fn init_tree_from_registry(env: Env, dao_id: u64, depth: u32, field: Symbol) {
        Self::bump_instance(&env);
        // Verify caller is the registry contract
        let registry: Address = env
            .storage()
            .instance()
            .get(&REGISTRY)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::NotAdmin));
        registry.require_auth();

        if depth == 0 || depth > MAX_TREE_DEPTH {
            panic_with_error!(&env, TreeError::InvalidDepth);
        }

        // SECURITY: same field validation as init_tree — a typo here would
        // permanently pin the DAO to the wrong parameter table.
        Self::assert_valid_field(&env, &field);

        let depth_key = DataKey::TreeDepth(dao_id);
        if env.storage().persistent().has(&depth_key) {
            panic_with_error!(&env, TreeError::TreeInitialized);
        }

        // Store tree parameters
        env.storage().persistent().set(&depth_key, &depth);
        Self::bump_persistent(&env, &depth_key);
        let next_leaf_key = DataKey::NextLeafIndex(dao_id);
        env.storage().persistent().set(&next_leaf_key, &0u32);
        Self::bump_persistent(&env, &next_leaf_key);

        // Store Poseidon field
        let field_key = DataKey::PoseidonField(dao_id);
        env.storage().persistent().set(&field_key, &field);
        Self::bump_persistent(&env, &field_key);

        // Initialize root index counter
        let next_root_key = DataKey::NextRootIndex(dao_id);
        env.storage().persistent().set(&next_root_key, &0u32);
        Self::bump_persistent(&env, &next_root_key);

        // Initialize filled subtrees with zeros (use cached zeros for O(1) lookup)
        let mut filled = Vec::new(&env);
        for level in 0..depth {
            filled.push_back(Self::zero_at_level_for_field(&env, level, &field));
        }
        let filled_key = DataKey::FilledSubtrees(dao_id);
        env.storage().persistent().set(&filled_key, &filled);
        Self::bump_persistent(&env, &filled_key);

        // Initialize root history with empty tree root (cached zero at depth level)
        let empty_root = Self::zero_at_level_for_field(&env, depth, &field);
        let mut roots = Vec::new(&env);
        roots.push_back(empty_root.clone());
        let roots_key = DataKey::Roots(dao_id);
        env.storage().persistent().set(&roots_key, &roots);
        Self::bump_persistent(&env, &roots_key);

        // Store root index for empty root
        let root_idx_key = DataKey::RootIndex(dao_id, empty_root.clone());
        env.storage().persistent().set(&root_idx_key, &0u32);
        Self::bump_persistent(&env, &root_idx_key);

        // Epoch 0 is the empty-tree checkpoint. Voting contracts pin proofs to
        // an epoch root, so the genesis epoch must be a real entry.
        Self::init_epoch_zero(&env, dao_id, empty_root.clone());

        TreeInitEvent {
            dao_id,
            depth,
            empty_root,
            root_index: 0,
        }
        .publish(&env);
    }

    /// A tree starts at epoch 0 with its empty root checkpointed. The first
    /// `advance_epoch` moves to epoch 1; consumers can therefore treat epoch 0
    /// as a real, pinned root rather than an "unset" sentinel.
    fn init_epoch_zero(env: &Env, dao_id: u64, root: U256) {
        let epoch_key = DataKey::Epoch(dao_id);
        env.storage().persistent().set(&epoch_key, &0u32);
        Self::bump_persistent(env, &epoch_key);

        let root_key = DataKey::EpochRoot(dao_id, 0u32);
        env.storage().persistent().set(&root_key, &root);
        Self::bump_persistent(env, &root_key);

        let at_key = DataKey::EpochAdvancedAt(dao_id, 0u32);
        env.storage()
            .persistent()
            .set(&at_key, &env.ledger().timestamp());
        Self::bump_persistent(env, &at_key);
    }

    fn reserve_commitment(env: &Env, dao_id: u64, commitment: &U256) {
        let used_key = DataKey::CommitmentUsed(dao_id, commitment.clone());
        let legacy_key = DataKey::LeafIndex(dao_id, commitment.clone());
        if env.storage().persistent().has(&used_key) || env.storage().persistent().has(&legacy_key)
        {
            panic_with_error!(env, TreeError::CommitmentAlreadyUsed);
        }
        env.storage().persistent().set(&used_key, &true);
        Self::bump_persistent(env, &used_key);
    }

    /// Enforce the per-member registration cooldown (#371): a member may not
    /// register another commitment until MIN_REGISTRATION_INTERVAL_SECS have
    /// elapsed since their previous registration in this DAO.
    fn enforce_registration_cooldown(env: &Env, dao_id: u64, member: &Address) {
        let key = DataKey::LastRegistrationAt(dao_id, member.clone());
        // Read through a bumping helper: a cooldown check that silently failed to
        // refresh the record it consults let the record lapse, at which point
        // `if let Some(..)` fell through and the cooldown silently reset (#audit-H1).
        let last: Option<u64> = env.storage().persistent().get(&key);
        if last.is_some() {
            Self::bump_persistent(env, &key);
        }
        if let Some(last) = last {
            if env.ledger().timestamp() < last.saturating_add(MIN_REGISTRATION_INTERVAL_SECS) {
                panic_with_error!(env, TreeError::RateLimited);
            }
        }
    }

    /// Record the ledger timestamp of a member's successful registration (#371).
    fn record_registration(env: &Env, dao_id: u64, member: &Address) {
        let key = DataKey::LastRegistrationAt(dao_id, member.clone());
        env.storage()
            .persistent()
            .set(&key, &env.ledger().timestamp());
        Self::bump_persistent(env, &key);
    }

    /// Register a commitment from registry during DAO initialization
    /// This function is called by the registry contract during create_and_init_dao
    /// to automatically register the creator's commitment.
    /// The registry is trusted to have already verified SBT ownership.
    pub fn register_from_registry(env: Env, dao_id: u64, commitment: U256, member: Address) {
        Self::bump_instance(&env);
        // Verify caller is the registry contract
        let registry: Address = env
            .storage()
            .instance()
            .get(&REGISTRY)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::NotAdmin));
        registry.require_auth();

        // Check tree is initialized
        let depth_key = DataKey::TreeDepth(dao_id);
        if !env.storage().persistent().has(&depth_key) {
            panic_with_error!(&env, TreeError::TreeNotInitialized);
        }

        Self::enforce_registration_cooldown(&env, dao_id, &member);
        Self::reserve_commitment(&env, dao_id, &commitment);

        let leaf_key = DataKey::LeafIndex(dao_id, commitment.clone());

        // Check member hasn't already registered
        let member_key = DataKey::MemberLeafIndex(dao_id, member.clone());
        if env.storage().persistent().has(&member_key) {
            panic_with_error!(&env, TreeError::MemberExists);
        }

        // Get tree parameters
        let depth: u32 = env
            .storage()
            .persistent()
            .get(&depth_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        let next_index: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::NextLeafIndex(dao_id))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));

        if next_index >= (1u32 << depth) {
            panic_with_error!(&env, TreeError::TreeFull);
        }

        // Insert leaf into tree
        let (new_root, root_index) =
            Self::insert_leaf(&env, dao_id, commitment.clone(), next_index, depth);

        // Update next index
        let next_leaf_index = next_index
            .checked_add(1)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeFull));
        env.storage()
            .persistent()
            .set(&DataKey::NextLeafIndex(dao_id), &next_leaf_index);
        Self::bump_persistent(&env, &DataKey::NextLeafIndex(dao_id));

        // Store leaf index for this commitment
        env.storage().persistent().set(&leaf_key, &next_index);
        Self::bump_persistent(&env, &leaf_key);

        // Store member -> index mapping
        env.storage().persistent().set(&member_key, &next_index);
        Self::bump_persistent(&env, &member_key);

        // Store leaf value
        let leaf_value_key = DataKey::LeafValue(dao_id, next_index);
        env.storage().persistent().set(&leaf_value_key, &commitment);
        Self::bump_persistent(&env, &leaf_value_key);

        CommitEvent {
            dao_id,
            commitment,
            index: next_index,
            new_root,
            root_index,
        }
        .publish(&env);

        Self::record_registration(&env, dao_id, &member);
    }

    /// Register a commitment with explicit caller (requires SBT membership)
    pub fn register_with_caller(env: Env, dao_id: u64, commitment: U256, caller: Address) {
        Self::register_with_caller_internal(env, dao_id, commitment, caller, true);
    }

    /// Shared registration body. `require_auth = false` is used by
    /// `reveal_registration`, which has already authorized the caller in the
    /// outer frame (re-requiring auth in the same frame traps with
    /// Error(Auth, ExistingValue) on Soroban).
    fn register_with_caller_internal(
        env: Env,
        dao_id: u64,
        commitment: U256,
        caller: Address,
        require_auth: bool,
    ) {
        Self::bump_instance(&env);
        if require_auth {
            caller.require_auth();
        }

        // Verify caller has SBT for this DAO
        let sbt_contract: Address = Self::sbt_contract(&env);
        let has_sbt: bool = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("has"),
            soroban_sdk::vec![&env, dao_id.into_val(&env), caller.clone().into_val(&env)],
        );

        if !has_sbt {
            panic_with_error!(&env, TreeError::NoSbt);
        }

        Self::enforce_registration_cooldown(&env, dao_id, &caller);

        // Check tree is initialized
        let depth_key = DataKey::TreeDepth(dao_id);
        if !env.storage().persistent().has(&depth_key) {
            panic_with_error!(&env, TreeError::TreeNotInitialized);
        }

        Self::reserve_commitment(&env, dao_id, &commitment);

        let leaf_key = DataKey::LeafIndex(dao_id, commitment.clone());

        // Check member hasn't already registered
        let member_key = DataKey::MemberLeafIndex(dao_id, caller.clone());
        if env.storage().persistent().has(&member_key) {
            panic_with_error!(&env, TreeError::MemberExists);
        }

        // Get tree parameters
        let depth: u32 = env
            .storage()
            .persistent()
            .get(&depth_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        let next_index: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::NextLeafIndex(dao_id))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));

        if next_index >= (1u32 << depth) {
            panic_with_error!(&env, TreeError::TreeFull);
        }

        // Insert leaf into tree
        Self::record_storage(&env, dao_id, 1, LEAF_BYTES);
        let (new_root, root_index) =
            Self::insert_leaf(&env, dao_id, commitment.clone(), next_index, depth);

        // Update next index
        let next_leaf_index = next_index
            .checked_add(1)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeFull));
        env.storage()
            .persistent()
            .set(&DataKey::NextLeafIndex(dao_id), &next_leaf_index);
        Self::bump_persistent(&env, &DataKey::NextLeafIndex(dao_id));

        // Store leaf index for this commitment
        env.storage().persistent().set(&leaf_key, &next_index);
        Self::bump_persistent(&env, &leaf_key);

        // Store member -> index mapping
        env.storage().persistent().set(&member_key, &next_index);
        Self::bump_persistent(&env, &member_key);

        // Store leaf value
        let leaf_value_key = DataKey::LeafValue(dao_id, next_index);
        env.storage().persistent().set(&leaf_value_key, &commitment);
        Self::bump_persistent(&env, &leaf_value_key);

        CommitEvent {
            dao_id,
            commitment,
            index: next_index,
            new_root,
            root_index,
        }
        .publish(&env);

        Self::record_registration(&env, dao_id, &caller);
    }

    /// Self-register a commitment in a public DAO (requires SBT membership)
    /// For public DAOs, anyone with an SBT can register their commitment
    pub fn self_register(env: Env, dao_id: u64, commitment: U256, member: Address) {
        Self::bump_instance(&env);
        member.require_auth();

        // Get SBT contract and verify membership
        let sbt_contract: Address = Self::sbt_contract(&env);
        let has_sbt: bool = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("has"),
            soroban_sdk::vec![&env, dao_id.into_val(&env), member.clone().into_val(&env)],
        );

        if !has_sbt {
            panic_with_error!(&env, TreeError::NoSbt);
        }

        // Get registry from SBT contract
        let registry: Address = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("registry"),
            soroban_sdk::vec![&env],
        );

        // Check if DAO has open membership
        let membership_open: bool = env.invoke_contract(
            &registry,
            &Symbol::new(&env, "is_membership_open"),
            soroban_sdk::vec![&env, dao_id.into_val(&env)],
        );

        if !membership_open {
            panic_with_error!(&env, TreeError::NotOpenMembership);
        }

        Self::enforce_registration_cooldown(&env, dao_id, &member);

        // Check tree is initialized
        let depth_key = DataKey::TreeDepth(dao_id);
        if !env.storage().persistent().has(&depth_key) {
            panic_with_error!(&env, TreeError::TreeNotInitialized);
        }

        Self::reserve_commitment(&env, dao_id, &commitment);

        let leaf_key = DataKey::LeafIndex(dao_id, commitment.clone());

        // Check member hasn't already registered
        let member_key = DataKey::MemberLeafIndex(dao_id, member.clone());
        if env.storage().persistent().has(&member_key) {
            panic_with_error!(&env, TreeError::MemberExists);
        }

        // Get tree parameters
        let depth: u32 = env
            .storage()
            .persistent()
            .get(&depth_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        let next_index: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::NextLeafIndex(dao_id))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));

        if next_index >= (1u32 << depth) {
            panic_with_error!(&env, TreeError::TreeFull);
        }

        // Insert leaf into tree
        Self::record_storage(&env, dao_id, 1, LEAF_BYTES);
        let (new_root, root_index) =
            Self::insert_leaf(&env, dao_id, commitment.clone(), next_index, depth);

        // Update next index
        let next_leaf_index = next_index
            .checked_add(1)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeFull));
        env.storage()
            .persistent()
            .set(&DataKey::NextLeafIndex(dao_id), &next_leaf_index);
        Self::bump_persistent(&env, &DataKey::NextLeafIndex(dao_id));

        // Store leaf index for this commitment
        env.storage().persistent().set(&leaf_key, &next_index);
        Self::bump_persistent(&env, &leaf_key);

        // Store member -> index mapping
        env.storage().persistent().set(&member_key, &next_index);
        Self::bump_persistent(&env, &member_key);

        // Store leaf value
        let leaf_value_key = DataKey::LeafValue(dao_id, next_index);
        env.storage().persistent().set(&leaf_value_key, &commitment);
        Self::bump_persistent(&env, &leaf_value_key);

        CommitEvent {
            dao_id,
            commitment,
            index: next_index,
            new_root,
            root_index,
        }
        .publish(&env);

        Self::record_registration(&env, dao_id, &member);
    }

    // ============================================
    // COMMIT-REVEAL REGISTRATION (anti-front-running)
    // ============================================

    /// Hash a commitment for the commit phase: SHA256(commitment || salt).
    ///
    /// The commitment itself is Poseidon(secret, salt), which is not hiding
    /// enough on its own when the salt is low-entropy or reused. Committing to
    /// the *salted hash* means a mempool observer cannot front-run the
    /// commitment before the reveal ledger.
    pub fn hash_registration(env: Env, commitment: U256, salt: BytesN<32>) -> BytesN<32> {
        Self::bump_instance(&env);
        let mut input = Bytes::new(&env);
        input.append(&commitment.to_be_bytes());
        input.append(&Bytes::from_array(&env, &salt.to_array()));
        env.crypto().sha256(&input).into()
    }

    /// Phase 1: commit to a salted registration hash.
    ///
    /// The tree does not change yet, so front-running the reveal cannot claim
    /// the commitment: the attacker would need the preimage (commitment+ salt).
    pub fn commit_registration(
        env: Env,
        dao_id: u64,
        commitment_hash: BytesN<32>,
        caller: Address,
    ) {
        Self::bump_instance(&env);
        caller.require_auth();

        // SBT membership and tree initialization are checked now so an
        // uneligible member cannot occupy a pending slot.
        let sbt_contract: Address = Self::sbt_contract(&env);
        let has_sbt: bool = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("has"),
            soroban_sdk::vec![&env, dao_id.into_val(&env), caller.clone().into_val(&env)],
        );
        if !has_sbt {
            panic_with_error!(&env, TreeError::NoSbt);
        }

        let depth_key = DataKey::TreeDepth(dao_id);
        if !env.storage().persistent().has(&depth_key) {
            panic_with_error!(&env, TreeError::TreeNotInitialized);
        }

        let pending_key = DataKey::PendingRegistration(dao_id, caller.clone());
        if env.storage().persistent().has(&pending_key) {
            panic_with_error!(&env, TreeError::CommitmentPending);
        }

        let replay_key = DataKey::CommitmentSaltHash(dao_id, commitment_hash.clone());
        if env.storage().persistent().has(&replay_key) {
            panic_with_error!(&env, TreeError::CommitmentAlreadyUsed);
        }

        let pending = PendingRegistration {
            commitment_hash: commitment_hash.clone(),
            committed_at_ledger: env.ledger().sequence(),
            committed_at: env.ledger().timestamp(),
        };
        env.storage().persistent().set(&pending_key, &pending);
        Self::bump_persistent(&env, &pending_key);

        env.storage().persistent().set(&replay_key, &true);
        Self::bump_persistent(&env, &replay_key);

        CommitmentCommittedEvent {
            dao_id,
            member: caller,
            commitment_hash,
            committed_at_ledger: env.ledger().sequence(),
        }
        .publish(&env);
    }

    /// Phase 2: reveal the commitment and salt after at least one ledger.
    ///
    /// Re-uses the normal registration path, so SBT checks, duplicate guards,
    /// cooldown, tree insertion and root history all behave identically to
    /// `register_with_caller`.
    pub fn reveal_registration(
        env: Env,
        dao_id: u64,
        commitment: U256,
        salt: BytesN<32>,
        caller: Address,
    ) {
        Self::bump_instance(&env);
        caller.require_auth();

        let pending_key = DataKey::PendingRegistration(dao_id, caller.clone());
        let pending: PendingRegistration = env
            .storage()
            .persistent()
            .get(&pending_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::CommitmentNotPending));

        if env.ledger().sequence() <= pending.committed_at_ledger {
            panic_with_error!(&env, TreeError::CommitmentRevealTooEarly);
        }

        let expected = Self::hash_registration(env.clone(), commitment.clone(), salt);
        if expected != pending.commitment_hash {
            panic_with_error!(&env, TreeError::CommitmentHashMismatch);
        }

        // Consume the pending slot before the external SBT call below.
        env.storage().persistent().remove(&pending_key);
        let replay_key = DataKey::CommitmentSaltHash(dao_id, pending.commitment_hash.clone());
        env.storage().persistent().remove(&replay_key);

        // Existing registration path performs SBT verification, cooldown,
        // duplicate-commitment checks and Merkle insertion.
        Self::register_with_caller_internal(
            env.clone(),
            dao_id,
            commitment.clone(),
            caller.clone(),
            false,
        );

        let index: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::LeafIndex(dao_id, commitment.clone()))
            .unwrap_or(0);

        CommitmentRevealedEvent {
            dao_id,
            member: caller,
            commitment,
            index,
        }
        .publish(&env);
    }

    /// Read the pending commit for a member, if any.
    pub fn pending_registration(
        env: Env,
        dao_id: u64,
        member: Address,
    ) -> Option<PendingRegistration> {
        Self::bump_instance(&env);
        env.storage()
            .persistent()
            .get(&DataKey::PendingRegistration(dao_id, member))
    }

    // ============================================
    // EPOCH CHECKPOINTING (revocation-epoch pinning)
    // ============================================

    /// Advance the registry epoch, checkpointing the current root.
    ///
    /// Only the DAO admin can advance. Votes built against an older epoch are
    /// rejected by `voting` once the grace window elapses (see
    /// `EPOCH_GRACE_SECS` there), closing the "revoked member votes with a
    /// stale proof" hole.
    pub fn advance_epoch(env: Env, dao_id: u64, admin: Address) -> u32 {
        Self::bump_instance(&env);
        admin.require_auth();

        let sbt_contract: Address = Self::sbt_contract(&env);
        let registry: Address = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("registry"),
            soroban_sdk::vec![&env],
        );
        let dao_admin: Address = env.invoke_contract(
            &registry,
            &symbol_short!("get_admin"),
            soroban_sdk::vec![&env, dao_id.into_val(&env)],
        );
        if dao_admin != admin {
            panic_with_error!(&env, TreeError::NotAdmin);
        }

        let current: u32 = Self::current_epoch(env.clone(), dao_id);
        let next = current
            .checked_add(1)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::InvalidDepth));

        let root = Self::current_root(env.clone(), dao_id);
        let at_key = DataKey::EpochAdvancedAt(dao_id, next);
        env.storage()
            .persistent()
            .set(&at_key, &env.ledger().timestamp());
        Self::bump_persistent(&env, &at_key);

        let root_key = DataKey::EpochRoot(dao_id, next);
        env.storage().persistent().set(&root_key, &root);
        Self::bump_persistent(&env, &root_key);

        let epoch_key = DataKey::Epoch(dao_id);
        env.storage().persistent().set(&epoch_key, &next);
        Self::bump_persistent(&env, &epoch_key);

        EpochAdvancedEvent {
            dao_id,
            epoch: next,
            root,
            advanced_at: env.ledger().timestamp(),
        }
        .publish(&env);

        next
    }

    pub fn current_epoch(env: Env, dao_id: u64) -> u32 {
        Self::bump_instance(&env);
        Self::current_epoch_internal(&env, dao_id)
    }

    fn current_epoch_internal(env: &Env, dao_id: u64) -> u32 {
        env.storage()
            .persistent()
            .get(&DataKey::Epoch(dao_id))
            .unwrap_or(0)
    }

    /// Root checkpointed for `epoch`. Panics if the epoch was never advanced.
    pub fn epoch_root(env: Env, dao_id: u64, epoch: u32) -> U256 {
        Self::bump_instance(&env);
        let key = DataKey::EpochRoot(dao_id, epoch);
        let root: U256 = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::UnknownEpoch));
        Self::bump_persistent(&env, &key);
        root
    }

    /// Ledger timestamp when `epoch` was checkpointed.
    pub fn epoch_advanced_at(env: Env, dao_id: u64, epoch: u32) -> u64 {
        Self::bump_instance(&env);
        let key = DataKey::EpochAdvancedAt(dao_id, epoch);
        let at: u64 = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::UnknownEpoch));
        Self::bump_persistent(&env, &key);
        at
    }

    pub fn get_epoch_info(env: Env, dao_id: u64) -> EpochInfo {
        Self::bump_instance(&env);
        let epoch = Self::current_epoch_internal(&env, dao_id);
        EpochInfo {
            epoch,
            root: Self::epoch_root(env.clone(), dao_id, epoch),
            advanced_at: Self::epoch_advanced_at(env, dao_id, epoch),
        }
    }

    pub fn epoch_root_ok(env: Env, dao_id: u64, epoch: u32, root: U256) -> bool {
        Self::bump_instance(&env);
        let key = DataKey::EpochRoot(dao_id, epoch);
        env.storage()
            .persistent()
            .get::<_, U256>(&key)
            .map(|stored| stored == root)
            .unwrap_or(false)
    }

    /// Get current root for a DAO
    pub fn current_root(env: Env, dao_id: u64) -> U256 {
        Self::bump_instance(&env);
        let roots_key = DataKey::Roots(dao_id);
        let roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        Self::bump_persistent(&env, &roots_key);
        roots
            .get(roots.len().saturating_sub(1))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized))
    }

    /// Get current root (short alias for cross-contract calls)
    pub fn get_root(env: Env, dao_id: u64) -> U256 {
        Self::current_root(env, dao_id)
    }

    /// Check if a root is valid (in history)
    pub fn root_ok(env: Env, dao_id: u64, root: U256) -> bool {
        Self::bump_instance(&env);
        let roots_key = DataKey::Roots(dao_id);
        if !env.storage().persistent().has(&roots_key) {
            return false;
        }

        let roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        for i in 0..roots.len() {
            if roots
                .get(i)
                .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized))
                == root
            {
                return true;
            }
        }
        false
    }

    /// Is `root` an acceptable root to prove membership against, for an
    /// election that will not accept roots older than `earliest_root_index`?
    ///
    /// Answers the whole question in one hop. The three facts it needs — is the
    /// root still in the retained window, what index does it have, and where the
    /// revocation floor sits — all live in this contract, so a caller that asks
    /// for them separately pays three cross-contract invocations per vote and
    /// has three chances to implement the rule slightly differently. The
    /// revocation floor in particular is the whole of Fixed-mode revocation, so
    /// a caller that forgets to ask for it silently accepts removed members
    /// (#audit-H3).
    ///
    /// Returns a code rather than a bool so callers can still report *which*
    /// condition failed:
    ///   0 = eligible
    ///   1 = not in root history (evicted, or never published)
    ///   2 = index predates the election's `earliest_root_index`
    ///   3 = index predates the last member removal (`min_root`)
    pub fn root_eligibility(env: Env, dao_id: u64, root: U256, earliest_root_index: u32) -> u32 {
        Self::bump_instance(&env);
        let index_key = DataKey::RootIndex(dao_id, root);
        // `RootIndex` presence *is* the history test, in O(1).
        //
        // `root_ok` answers the same question with a linear scan of the
        // retained `Roots` vector, but eviction (`evict_oldest_root`) deletes
        // exactly this `RootIndex` key when a root ages out, so the two agree by
        // construction — and since this runs on the hot `vote` path, an O(30)
        // scan per vote is real cost for no extra information. A root that was
        // never published has no index key either, so it is rejected here too.
        let root_index: Option<u32> = env.storage().persistent().get(&index_key);
        let Some(root_index) = root_index else {
            return 1;
        };
        Self::bump_persistent(&env, &index_key);

        if root_index < earliest_root_index {
            return 2;
        }
        if root_index < Self::min_root(env.clone(), dao_id) {
            return 3;
        }
        0
    }

    /// Get root index for a specific root (for vote mode validation)
    pub fn root_idx(env: Env, dao_id: u64, root: U256) -> u32 {
        Self::bump_instance(&env);
        let key = DataKey::RootIndex(dao_id, root);
        let idx: u32 = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::RootNotFound));
        Self::bump_persistent(&env, &key);
        idx
    }

    /// Get current root index (for proposal creation)
    pub fn curr_idx(env: Env, dao_id: u64) -> u32 {
        let current_root = Self::current_root(env.clone(), dao_id);
        Self::root_idx(env, dao_id, current_root)
    }

    /// Get leaf index for a commitment
    pub fn get_leaf_index(env: Env, dao_id: u64, commitment: U256) -> u32 {
        Self::bump_instance(&env);
        let key = DataKey::LeafIndex(dao_id, commitment);
        let idx: u32 = env
            .storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::MemberNotInTree));
        Self::bump_persistent(&env, &key);
        idx
    }

    /// Get tree info for a DAO
    pub fn get_tree_info(env: Env, dao_id: u64) -> (u32, u32, U256) {
        Self::bump_instance(&env);
        let depth: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::TreeDepth(dao_id))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        let next_index: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::NextLeafIndex(dao_id))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));
        let root = Self::current_root(env, dao_id);
        (depth, next_index, root)
    }

    /// Returns the number of retained Merkle roots for this DAO.
    /// Useful for UI warnings before the MAX_ROOT_HISTORY eviction window fills.
    pub fn root_history_len(env: Env, dao_id: u64) -> u32 {
        Self::bump_instance(&env);
        let roots_key = DataKey::Roots(dao_id);
        let roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| Vec::new(&env));
        Self::bump_persistent(&env, &roots_key);
        roots.len()
    }

    /// Returns the current anonymity-set size for a DAO, approximated by the
    /// number of currently registered commitments in the tree.
    pub fn anonymity_set_size(env: Env, dao_id: u64) -> u32 {
        Self::bump_instance(&env);
        let next_index: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::NextLeafIndex(dao_id))
            .unwrap_or(0);
        let depth_key = DataKey::TreeDepth(dao_id);
        if !env.storage().persistent().has(&depth_key) {
            return 0;
        }
        Self::bump_persistent(&env, &depth_key);
        next_index
    }

    /// Get Merkle path for a specific leaf index
    /// Returns (pathElements, pathIndices) where:
    /// - pathElements[i] is the sibling hash at level i
    /// - pathIndices[i] is 0 if leaf is left child, 1 if right child
    ///
    /// This optimized version reads stored node hashes directly (O(depth) reads)
    /// instead of reconstructing subtrees (which was O(n * log n) hashes).
    pub fn get_merkle_path(env: Env, dao_id: u64, leaf_index: u32) -> (Vec<U256>, Vec<u32>) {
        Self::bump_instance(&env);
        let field = Self::dao_field(&env, dao_id);
        let depth: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::TreeDepth(dao_id))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));

        let next_index: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::NextLeafIndex(dao_id))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized));

        if leaf_index >= next_index {
            panic_with_error!(&env, TreeError::LeafOutOfBounds);
        }

        let mut path_elements = Vec::new(&env);
        let mut path_indices = Vec::new(&env);
        let mut current_index = leaf_index;

        for level in 0..depth {
            // Determine if current node is left (0) or right (1) child
            let is_left = current_index.is_multiple_of(2);
            path_indices.push_back(if is_left { 0 } else { 1 });

            // Calculate sibling index at THIS LEVEL
            let sibling_index = if is_left {
                current_index + 1
            } else {
                current_index - 1
            };

            // Get sibling value from stored node hashes (O(1) lookup)
            let sibling = if level == 0 {
                // Level 0: sibling is a leaf, domain-tagged the same way the
                // circuit and insert_leaf hash it (#167) — LeafValue stores
                // the raw commitment for admin/removal checks, so it must be
                // hashed here before use as a tree node value.
                if sibling_index < next_index {
                    let leaf_key = DataKey::LeafValue(dao_id, sibling_index);
                    match env.storage().persistent().get::<_, U256>(&leaf_key) {
                        Some(raw_leaf) => Self::hash_leaf(&env, &raw_leaf, &field),
                        None => Self::zero_at_level_for_field(&env, level, &field),
                    }
                } else {
                    // Sibling leaf doesn't exist, use the domain-tagged zero.
                    Self::zero_at_level_for_field(&env, level, &field)
                }
            } else {
                // Level > 0: look up stored node hash (written during insert_leaf)
                let node_key = DataKey::NodeHash(dao_id, level, sibling_index);
                env.storage()
                    .persistent()
                    .get(&node_key)
                    .unwrap_or_else(|| Self::zero_at_level_for_field(&env, level, &field))
            };

            path_elements.push_back(sibling);
            current_index /= 2; // Move to parent level
        }

        (path_elements, path_indices)
    }

    /// Get SBT contract address
    pub fn sbt_contr(env: Env) -> Address {
        Self::bump_instance(&env);
        env.storage()
            .instance()
            .get(&SBT_CONTRACT)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::TreeNotInitialized))
    }

    /// Pre-initialize the zeros cache to avoid budget issues during first tree operations.
    /// This should be called once during deployment to precompute zero values for all levels.
    pub fn init_zeros_cache(env: Env) {
        Self::bump_instance(&env);
        Self::ensure_zeros_cache(&env);
    }

    /// Remove a member by zeroing their leaf and recomputing the root
    /// Only callable by DAO admin
    /// This zeros the leaf in the Merkle tree, preventing proofs against new roots
    pub fn remove_member(env: Env, dao_id: u64, member: Address, admin: Address) {
        Self::bump_instance(&env);
        admin.require_auth();

        // Verify admin owns the DAO via SBT -> Registry chain
        let sbt_contract: Address = Self::sbt_contr(env.clone());
        let registry: Address = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("registry"),
            soroban_sdk::vec![&env],
        );
        let dao_admin: Address = env.invoke_contract(
            &registry,
            &symbol_short!("get_admin"),
            soroban_sdk::vec![&env, dao_id.into_val(&env)],
        );
        if dao_admin != admin {
            panic_with_error!(&env, TreeError::NotAdmin);
        }

        // Get member's leaf index
        let member_key = DataKey::MemberLeafIndex(dao_id, member.clone());
        let leaf_index: u32 = env
            .storage()
            .persistent()
            .get(&member_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::MemberNotInTree));

        // Get their commitment from the tree
        let commitment: U256 = env
            .storage()
            .persistent()
            .get(&DataKey::LeafValue(dao_id, leaf_index))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::MemberNotInTree));

        if commitment == Self::zero_value(&env) {
            panic_with_error!(&env, TreeError::MemberRemoved);
        }

        // Zero the leaf and recompute root
        let zero = Self::zero_value(&env);
        let (new_root, root_index) = Self::update_leaf(&env, dao_id, leaf_index, zero);

        // Update min_valid_root_index - all roots before this are now invalid for Trailing mode
        // This prevents removed members from using old proofs
        let min_root_key = DataKey::MinValidRootIdx(dao_id);
        env.storage().persistent().set(&min_root_key, &root_index);
        Self::bump_persistent(&env, &min_root_key);

        // Also revoke the member's SBT in the same transaction
        // The admin has already called require_auth(), so the SBT contract will accept this
        env.invoke_contract::<()>(
            &sbt_contract,
            &symbol_short!("revoke"),
            soroban_sdk::vec![
                &env,
                dao_id.into_val(&env),
                member.clone().into_val(&env),
                admin.into_val(&env),
            ],
        );

        RemovalEvent {
            dao_id,
            member,
            index: leaf_index,
            new_root,
            root_index,
        }
        .publish(&env);
    }

    /// Reinstate a previously removed member
    /// Clears their leaf index mapping so they can re-register with a new commitment
    /// The admin should also re-mint their SBT via the membership-sbt contract
    pub fn reinstate_member(env: Env, dao_id: u64, member: Address, admin: Address) {
        Self::bump_instance(&env);
        admin.require_auth();

        // Verify admin is the DAO admin via cross-contract call
        let sbt_contract: Address = Self::sbt_contr(env.clone());
        let registry: Address = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("registry"),
            soroban_sdk::vec![&env],
        );
        let dao_admin: Address = env.invoke_contract(
            &registry,
            &symbol_short!("get_admin"),
            soroban_sdk::vec![&env, dao_id.into_val(&env)],
        );

        if admin != dao_admin {
            panic_with_error!(&env, TreeError::NotAdmin);
        }

        // Get member's leaf index (they must have been registered before)
        let leaf_index_key = DataKey::MemberLeafIndex(dao_id, member.clone());
        let leaf_index: u32 = env
            .storage()
            .persistent()
            .get(&leaf_index_key)
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::MemberNotInTree));

        // Verify the member was actually removed (leaf should be zero)
        let current_value: U256 = env
            .storage()
            .persistent()
            .get(&DataKey::LeafValue(dao_id, leaf_index))
            .unwrap_or_else(|| panic_with_error!(&env, TreeError::MemberNotInTree));

        if current_value != Self::zero_value(&env) {
            panic_with_error!(&env, TreeError::MemberNotRevoked);
        }

        // Clear the leaf index mapping so they can re-register
        env.storage().persistent().remove(&leaf_index_key);
        let last_reg_key = DataKey::LastRegistrationAt(dao_id, member.clone());
        env.storage().persistent().remove(&last_reg_key);
        Self::release_storage(&env, dao_id, LEAF_BYTES);

        // Record reinstatement timestamp
        let reinstated_at = env.ledger().timestamp();

        // Emit event
        ReinstatementEvent {
            dao_id,
            member,
            reinstated_at,
        }
        .publish(&env);
    }

    /// Get revocation timestamp for a commitment (returns None if never revoked)
    /// Used by voting contract to check if member was revoked
    pub fn revok_at(env: Env, dao_id: u64, commitment: U256) -> Option<u64> {
        Self::bump_instance(&env);
        let key = DataKey::RevokedAt(dao_id, commitment);
        let result: Option<u64> = env.storage().persistent().get(&key);
        if result.is_some() {
            Self::bump_persistent(&env, &key);
        }
        result
    }

    /// Get reinstatement timestamp for a commitment (returns None if never reinstated)
    /// Used by voting contract to check if member was reinstated after revocation
    pub fn reinst_at(env: Env, dao_id: u64, commitment: U256) -> Option<u64> {
        Self::bump_instance(&env);
        let key = DataKey::ReinstatedAt(dao_id, commitment);
        let result: Option<u64> = env.storage().persistent().get(&key);
        if result.is_some() {
            Self::bump_persistent(&env, &key);
        }
        result
    }

    /// Get the minimum valid root index for a DAO
    /// Roots with index < min_valid_root_index are invalid for Trailing mode proposals
    /// Returns 0 if no members have been removed
    pub fn min_root(env: Env, dao_id: u64) -> u32 {
        Self::bump_instance(&env);
        let key = DataKey::MinValidRootIdx(dao_id);
        let result: u32 = env.storage().persistent().get(&key).unwrap_or(0);
        if result > 0 {
            Self::bump_persistent(&env, &key);
        }
        result
    }

    // ── Keepalive (#audit-H1) ───────────────────────────────────────────────
    //
    // The persistent window is now the protocol ceiling, but Soroban still
    // archives any entry that goes a full `maxEntryTTL` without being touched,
    // and the entries that lapse first are precisely the ones that carry the
    // security invariants: `MemberLeafIndex` is what makes one address map to
    // one leaf, `CommitmentUsed` is what makes a commitment unique, and the
    // root history is what makes `root_ok` answer at all.
    //
    // This is permissionless by design. A keepalive gated behind the DAO admin
    // is not a keepalive — the failure being defended against is a DAO whose
    // admin has gone away, and putting the refresh behind that same key
    // reproduces the outage. It only extends TTLs and never writes membership,
    // so there is nothing for a caller to gain and nothing to roll back.

    /// Refresh one page of a DAO's tree records back to the protocol ceiling.
    ///
    /// Walks leaf indices from `start`, refreshing each leaf's value, its
    /// commitment reservation, and (via the SBT's member enumeration) the
    /// per-member leaf binding and registration timestamp, then refreshes the
    /// DAO's structural records and retained root history. Returns the number of
    /// leaves refreshed; call again with `start += SWEEP_MAX_RECORDS` until it
    /// returns 0.
    ///
    /// The member-keyed records are reached by asking the SBT contract for the
    /// member at each index, because the tree keys those records by address and
    /// only the SBT holds an address enumeration. Both enumerations are dense
    /// over the same membership, so the same index window covers both.
    pub fn sweep_dao(env: Env, dao_id: u64, start: u64, limit: u32) -> u32 {
        Self::bump_instance(&env);
        let limit = if limit == 0 || limit > SWEEP_MAX_RECORDS {
            SWEEP_MAX_RECORDS
        } else {
            limit
        };

        // Structural records: small, fixed set, always refreshed.
        for key in [
            DataKey::TreeDepth(dao_id),
            DataKey::NextLeafIndex(dao_id),
            DataKey::NextRootIndex(dao_id),
            DataKey::Roots(dao_id),
            DataKey::MaxRoots(dao_id),
            DataKey::MinValidRootIdx(dao_id),
        ] {
            if env.storage().persistent().has(&key) {
                Self::bump_persistent(&env, &key);
            }
        }

        // Retained root history, including the index map `root_idx` reads.
        if let Some(roots) =
            Self::read_persistent::<_, soroban_sdk::Vec<U256>>(&env, &DataKey::Roots(dao_id))
        {
            for i in 0..roots.len() {
                if let Some(root) = roots.get(i) {
                    let idx_key = DataKey::RootIndex(dao_id, root);
                    if env.storage().persistent().has(&idx_key) {
                        Self::bump_persistent(&env, &idx_key);
                    }
                }
            }
        }

        let next_leaf: u32 =
            Self::read_persistent(&env, &DataKey::NextLeafIndex(dao_id)).unwrap_or(0);
        let end = (next_leaf as u64).min(start.saturating_add(limit as u64));

        // Addresses for the whole window, fetched once. See the note below on
        // why the tree has to borrow the SBT's enumeration.
        let sbt_contract: Option<Address> = env.storage().instance().get(&SBT_CONTRACT);
        let members: soroban_sdk::Vec<Address> = match &sbt_contract {
            Some(sbt) => env.invoke_contract(
                sbt,
                &Symbol::new(&env, "get_members"),
                soroban_sdk::vec![
                    &env,
                    dao_id.into_val(&env),
                    start.into_val(&env),
                    (end - start).into_val(&env),
                ],
            ),
            None => soroban_sdk::Vec::new(&env),
        };

        let mut swept = 0u32;
        let mut i = start;
        while i < end {
            let leaf_key = DataKey::LeafValue(dao_id, i as u32);
            if let Some(commitment) = Self::read_persistent::<_, U256>(&env, &leaf_key) {
                for key in [
                    DataKey::CommitmentUsed(dao_id, commitment.clone()),
                    DataKey::LeafIndex(dao_id, commitment.clone()),
                ] {
                    if env.storage().persistent().has(&key) {
                        Self::bump_persistent(&env, &key);
                    }
                }
            }

            // Per-member records, walked alongside the leaf window. These are
            // keyed by address and the tree keeps no address enumeration of its
            // own, so the addresses are borrowed from the SBT contract; both
            // enumerations are dense over the same membership, so one index
            // window covers leaves and members together.
            if let Some(member) = members.get((i - start) as u32) {
                for key in [
                    DataKey::MemberLeafIndex(dao_id, member.clone()),
                    DataKey::LastRegistrationAt(dao_id, member),
                ] {
                    if env.storage().persistent().has(&key) {
                        Self::bump_persistent(&env, &key);
                    }
                }
            }
            swept += 1;
            i += 1;
        }
        swept
    }

    /// Read a record and, if it exists, refresh its TTL.
    fn read_persistent<K, V>(env: &Env, key: &K) -> Option<V>
    where
        K: soroban_sdk::IntoVal<Env, soroban_sdk::Val>,
        V: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>,
    {
        let value: Option<V> = env.storage().persistent().get(key);
        if value.is_some() {
            Self::bump_persistent(env, key);
        }
        value
    }

    /// Verify exclusion proof: check if a commitment is NOT in the current tree
    /// Used by voting contract to enforce that revoked members cannot vote
    /// Returns true if commitment has been revoked and is not in tree
    pub fn verify_exclusion(env: Env, dao_id: u64, commitment: U256) -> bool {
        Self::bump_instance(&env);

        let revocation_ts = Self::revok_at(env.clone(), dao_id, commitment.clone());
        if revocation_ts.is_none() {
            return false;
        }

        let leaf_index_key = DataKey::LeafIndex(dao_id, commitment.clone());
        let leaf_value_key = if let Some(index) = env
            .storage()
            .persistent()
            .get::<_, Option<u32>>(&leaf_index_key)
        {
            Some(DataKey::LeafValue(dao_id, index.unwrap_or(0)))
        } else {
            None
        };

        if let Some(key) = leaf_value_key {
            let current_value: U256 = env
                .storage()
                .persistent()
                .get(&key)
                .unwrap_or_else(|| U256::from_u32(&env, 0));
            current_value == Self::zero_value(&env)
        } else {
            true
        }
    }

    // Internal: Insert leaf and update tree
    // Also stores intermediate node hashes at each level for O(depth) merkle path lookups
    fn insert_leaf(env: &Env, dao_id: u64, leaf: U256, index: u32, depth: u32) -> (U256, u32) {
        let field = Self::dao_field(env, dao_id);
        let mut filled: Vec<U256> = env
            .storage()
            .persistent()
            .get(&DataKey::FilledSubtrees(dao_id))
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));

        // Fast path for first leaf (index 0): pre-compute root directly
        // Since all siblings are zeros, we can compute the root in a tight loop
        // without repeatedly calling zero_at_level
        if index == 0 {
            // Domain-separate the leaf before it becomes a tree node value (#167).
            let leaf_hash = Self::hash_leaf(env, &leaf, &field);
            filled.set(0, leaf_hash.clone());
            let mut current_hash = leaf_hash;
            let mut current_index = index;
            for level in 0..depth {
                let zero = Self::zero_at_level_for_field(env, level, &field);
                current_hash = Self::hash_pair(env, &current_hash, &zero, &field);
                // Store intermediate node hash at level+1 (since level 0 is leaves)
                let parent_index = current_index / 2;
                let node_key = DataKey::NodeHash(dao_id, level + 1, parent_index);
                env.storage().persistent().set(&node_key, &current_hash);
                Self::bump_persistent(env, &node_key);
                current_index = parent_index;
            }

            let filled_key = DataKey::FilledSubtrees(dao_id);
            env.storage().persistent().set(&filled_key, &filled);
            Self::bump_persistent(env, &filled_key);

            // Update root history
            let roots_key = DataKey::Roots(dao_id);
            let mut roots: Vec<U256> = env
                .storage()
                .persistent()
                .get(&roots_key)
                .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));
            roots.push_back(current_hash.clone());
            if roots.len() > Self::get_max_roots(env, dao_id) {
                if let Some(oldest) = roots.get(0) {
                    Self::check_root_eviction_safety(env, dao_id, &oldest);
                }
                Self::evict_oldest_root(env, dao_id, &mut roots);
            }
            env.storage().persistent().set(&roots_key, &roots);
            Self::bump_persistent(env, &roots_key);

            // Get and increment root index
            let next_root_key = DataKey::NextRootIndex(dao_id);
            let root_index: u32 = env.storage().persistent().get(&next_root_key).unwrap_or(0);
            env.storage()
                .persistent()
                .set(&next_root_key, &(root_index + 1));
            Self::bump_persistent(env, &next_root_key);

            // Store root index mapping
            let root_idx_key = DataKey::RootIndex(dao_id, current_hash.clone());
            env.storage().persistent().set(&root_idx_key, &root_index);
            Self::bump_persistent(env, &root_idx_key);

            return (current_hash, root_index);
        }

        // General case for index > 0
        // Domain-separate the leaf before it becomes a tree node value (#167).
        let mut current_hash = Self::hash_leaf(env, &leaf, &field);
        let mut current_index = index;

        for i in 0..depth {
            let level = i;
            if current_index.is_multiple_of(2) {
                // Left child - update filled subtree at this level
                filled.set(level, current_hash.clone());
                let zero_at_level = Self::zero_at_level_for_field(env, level, &field);
                current_hash = Self::hash_pair(env, &current_hash, &zero_at_level, &field);
            } else {
                // Right child - the left sibling's authoritative hash.
                //
                // Do NOT read this straight out of the `filled` cache: the cache
                // is only a mirror, and any write path that forgets to refresh it
                // (e.g. an update/reinstatement) would silently splice a stale
                // subtree into a brand-new root — a root that `root_ok` accepts
                // but that no `get_merkle_path` can reproduce, bricking ZK voting.
                // NodeHash/LeafValue is the source of truth and is rewritten
                // bottom-up by every path that mutates a leaf, so it is always
                // current. `filled` remains a fallback for the not-yet-written
                // (all-zero) case.
                let left_index = current_index - 1;
                let cached = || {
                    filled
                        .get(level)
                        .unwrap_or_else(|| Self::zero_at_level_for_field(env, level, &field))
                };
                let left: U256 = if level == 0 {
                    // Level 0: sibling is a leaf; hash it the same way its own
                    // insertion did (LeafValue holds the raw commitment).
                    match env
                        .storage()
                        .persistent()
                        .get::<_, U256>(&DataKey::LeafValue(dao_id, left_index))
                    {
                        Some(raw_sibling) => Self::hash_leaf(env, &raw_sibling, &field),
                        None => cached(),
                    }
                } else {
                    env.storage()
                        .persistent()
                        .get(&DataKey::NodeHash(dao_id, level, left_index))
                        .unwrap_or_else(cached)
                };
                // Keep the cache a faithful mirror of the value we just used.
                filled.set(level, left.clone());
                current_hash = Self::hash_pair(env, &left, &current_hash, &field);
            }
            // Store intermediate node hash at level+1 (since level 0 is leaves)
            let parent_index = current_index / 2;
            let node_key = DataKey::NodeHash(dao_id, level + 1, parent_index);
            env.storage().persistent().set(&node_key, &current_hash);
            Self::bump_persistent(env, &node_key);
            current_index = parent_index;
        }

        // Save updated filled subtrees
        let filled_key = DataKey::FilledSubtrees(dao_id);
        env.storage().persistent().set(&filled_key, &filled);
        Self::bump_persistent(env, &filled_key);

        // Update root history with FIFO cap
        let roots_key = DataKey::Roots(dao_id);
        let mut roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));

        roots.push_back(current_hash.clone());

        // Maintain max roots cap (FIFO)
        if roots.len() > Self::get_max_roots(env, dao_id) {
            if let Some(oldest) = roots.get(0) {
                Self::check_root_eviction_safety(env, dao_id, &oldest);
            }
            Self::evict_oldest_root(env, dao_id, &mut roots);
        }

        env.storage().persistent().set(&roots_key, &roots);
        Self::bump_persistent(env, &roots_key);

        // Get and increment root index
        let next_root_key = DataKey::NextRootIndex(dao_id);
        let root_index: u32 = env.storage().persistent().get(&next_root_key).unwrap_or(0);
        env.storage()
            .persistent()
            .set(&next_root_key, &(root_index + 1));
        Self::bump_persistent(env, &next_root_key);

        // Store root index mapping
        let root_idx_key = DataKey::RootIndex(dao_id, current_hash.clone());
        env.storage().persistent().set(&root_idx_key, &root_index);
        Self::bump_persistent(env, &root_idx_key);

        (current_hash, root_index)
    }

    /// Internal: Update an existing leaf value and recompute the path to root
    /// Used for revocation (zeroing) and reinstatement (restoring commitment)
    /// Returns (new_root, root_index)
    fn update_leaf(env: &Env, dao_id: u64, leaf_index: u32, new_value: U256) -> (U256, u32) {
        let field = Self::dao_field(env, dao_id);
        let depth: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::TreeDepth(dao_id))
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));

        // Update the leaf value
        let leaf_val_key = DataKey::LeafValue(dao_id, leaf_index);
        env.storage().persistent().set(&leaf_val_key, &new_value);
        Self::bump_persistent(env, &leaf_val_key);

        // Load the cached left-sibling subtrees so they can be kept in sync
        // with the recomputed path. `insert_leaf` reads `filled[level]` when the
        // incoming node is a *right* child, so leaving this cache stale after a
        // removal/reinstatement silently mixes a pre-update subtree hash into a
        // fresh root (C-class: irreversible ZK-voting brick).
        let mut filled: Vec<U256> = env
            .storage()
            .persistent()
            .get(&DataKey::FilledSubtrees(dao_id))
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));

        // Recompute path from leaf to root
        // Domain-separate the leaf before it becomes a tree node value (#167).
        let mut current_index = leaf_index;
        let mut current_hash = Self::hash_leaf(env, &new_value, &field);

        for level in 0..depth {
            let is_left = current_index.is_multiple_of(2);
            let sibling_index = if is_left {
                current_index + 1
            } else {
                current_index - 1
            };

            // Mirror `insert_leaf`: when the recomputed node is a left child it
            // *is* the completed left subtree for this level, so it must replace
            // the cached value. Writing it here is what keeps a later insert that
            // forms a right child at this level consistent with this root.
            if is_left {
                filled.set(level, current_hash.clone());
            }

            // Get sibling hash from stored NodeHash or use zero if doesn't exist
            let sibling: U256 = if level == 0 {
                // At leaf level, sibling is another leaf: hash it the same way
                // the sibling's own insertion did, since LeafValue stores the
                // raw commitment (used elsewhere for admin/removal checks).
                match env
                    .storage()
                    .persistent()
                    .get::<_, U256>(&DataKey::LeafValue(dao_id, sibling_index))
                {
                    Some(raw_sibling) => Self::hash_leaf(env, &raw_sibling, &field),
                    None => Self::zero_at_level_for_field(env, level, &field),
                }
            } else {
                // At higher levels, sibling is stored in NodeHash
                env.storage()
                    .persistent()
                    .get(&DataKey::NodeHash(dao_id, level, sibling_index))
                    .unwrap_or_else(|| Self::zero_at_level_for_field(env, level, &field))
            };

            // Hash pair
            let (left, right) = if is_left {
                (current_hash.clone(), sibling)
            } else {
                (sibling, current_hash.clone())
            };
            current_hash = Self::hash_pair(env, &left, &right, &field);

            // Store updated node hash at level+1
            let parent_index = current_index / 2;
            let node_key = DataKey::NodeHash(dao_id, level + 1, parent_index);
            env.storage().persistent().set(&node_key, &current_hash);
            Self::bump_persistent(env, &node_key);

            current_index = parent_index;
        }

        // Persist the refreshed left-sibling cache before publishing the new root.
        let filled_key = DataKey::FilledSubtrees(dao_id);
        env.storage().persistent().set(&filled_key, &filled);
        Self::bump_persistent(env, &filled_key);

        // Update root history with FIFO cap
        let roots_key = DataKey::Roots(dao_id);
        let mut roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));

        roots.push_back(current_hash.clone());

        // Maintain max roots cap (FIFO)
        if roots.len() > Self::get_max_roots(env, dao_id) {
            if let Some(oldest) = roots.get(0) {
                Self::check_root_eviction_safety(env, dao_id, &oldest);
            }
            Self::evict_oldest_root(env, dao_id, &mut roots);
        }

        env.storage().persistent().set(&roots_key, &roots);
        Self::bump_persistent(env, &roots_key);

        // Get and increment root index
        let next_root_key = DataKey::NextRootIndex(dao_id);
        let root_index: u32 = env.storage().persistent().get(&next_root_key).unwrap_or(0);
        env.storage()
            .persistent()
            .set(&next_root_key, &(root_index + 1));
        Self::bump_persistent(env, &next_root_key);

        // Store root index mapping
        let root_idx_key = DataKey::RootIndex(dao_id, current_hash.clone());
        env.storage().persistent().set(&root_idx_key, &root_index);
        Self::bump_persistent(env, &root_idx_key);

        (current_hash, root_index)
    }

    // Internal: Reject any field symbol that is not exactly "BN254" or "BLS12_381".
    //
    // Every dispatch below (`ensure_poseidon_params_cached`, `hash_pair`,
    // `zero_at_level_for_field`) uses `if field == "BLS12_381" { .. } else { .. }`,
    // so an unrecognised symbol silently takes the BN254 branch. Pinning the
    // value at init time turns that silent mismatch into a startup error instead
    // of a DAO whose on-chain roots never match its circuits.
    fn assert_valid_field(env: &Env, field: &Symbol) {
        if field != &Symbol::new(env, "BN254") && field != &Symbol::new(env, "BLS12_381") {
            panic_with_error!(env, TreeError::InvalidField);
        }
    }

    /// Public getter for the DAO's Poseidon field.
    /// Fails if the tree was never initialised, matching `dao_field`.
    pub fn get_field(env: Env, dao_id: u64) -> Symbol {
        Self::bump_instance(&env);
        Self::dao_field(&env, dao_id)
    }

    // Internal: Get Poseidon field for a DAO
    //
    // Fail-closed: an uninitialised tree has no field on record, and defaulting
    // to BN254 here would let a DAO hash against a field it never registered
    // with. `init_tree`/`init_tree_from_registry` always write the field
    // alongside the depth, so this only fires for a tree that was never created.
    fn dao_field(env: &Env, dao_id: u64) -> Symbol {
        let field_key = DataKey::PoseidonField(dao_id);
        env.storage()
            .persistent()
            .get(&field_key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized))
    }

    // Internal: Ensure Poseidon params are cached for the given field
    fn ensure_poseidon_params_cached(env: &Env, field: &Symbol) {
        let (mds_key, rc_key) = if field == &Symbol::new(env, "BLS12_381") {
            (&POSEIDON_MDS_BLS, &POSEIDON_RC_BLS)
        } else {
            (&POSEIDON_MDS, &POSEIDON_RC)
        };

        if env.storage().persistent().has(mds_key) {
            return;
        }

        let (mds, rc) = if field == &Symbol::new(env, "BLS12_381") {
            (
                poseidon_params_bls12_381::get_mds3(env),
                poseidon_params_bls12_381::get_rc3(env),
            )
        } else {
            (
                poseidon_params::get_mds3(env),
                poseidon_params::get_rc3(env),
            )
        };

        env.storage().persistent().set(mds_key, &mds);
        Self::bump_persistent(env, mds_key);
        env.storage().persistent().set(rc_key, &rc);
        Self::bump_persistent(env, rc_key);
    }

    // Internal: domain-separates a raw leaf commitment before it enters the
    // tree as a node value (#167). Uses the same 2-input `hash_pair` the
    // rest of the tree uses (LEAF_DOMAIN, leaf) — deliberately not a wider
    // hash, since minting new Poseidon parameters for a different input
    // width is a real ceremony this change does not attempt. Must match
    // LEAF_DOMAIN in circuits/merkle_tree.circom and frontend/src/lib/merkletree.ts.
    fn hash_leaf(env: &Env, leaf: &U256, field: &Symbol) -> U256 {
        let leaf_domain = U256::from_u32(env, 1);
        Self::hash_pair(env, &leaf_domain, leaf, field)
    }

    // Internal: Poseidon hash of two U256 values using cached params for the given field
    fn hash_pair(env: &Env, left: &U256, right: &U256, field: &Symbol) -> U256 {
        Self::ensure_poseidon_params_cached(env, field);

        let (mds_key, rc_key, t, sbox_d, rounds_f, rounds_p) =
            if field == &Symbol::new(env, "BLS12_381") {
                (
                    POSEIDON_MDS_BLS,
                    POSEIDON_RC_BLS,
                    poseidon_params_bls12_381::T,
                    poseidon_params_bls12_381::SBOX_D,
                    poseidon_params_bls12_381::ROUNDS_F,
                    poseidon_params_bls12_381::ROUNDS_P,
                )
            } else {
                (
                    POSEIDON_MDS,
                    POSEIDON_RC,
                    poseidon_params::T,
                    poseidon_params::SBOX_D,
                    poseidon_params::ROUNDS_F,
                    poseidon_params::ROUNDS_P,
                )
            };

        let mds: Vec<Vec<U256>> = env
            .storage()
            .persistent()
            .get(&mds_key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));
        let rc: Vec<Vec<U256>> = env
            .storage()
            .persistent()
            .get(&rc_key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));

        let zero = U256::from_u32(env, 0);
        let state = soroban_sdk::vec![env, zero, left.clone(), right.clone()];

        let result = env.crypto_hazmat().poseidon_permutation(
            &state,
            field.clone(),
            t,
            sbox_d,
            rounds_f,
            rounds_p,
            &mds,
            &rc,
        );

        result
            .get(0)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized))
    }

    // Internal: Zero value (empty leaf)
    fn zero_value(_env: &Env) -> U256 {
        U256::from_u32(_env, 0)
    }

    // Internal: Ensure zeros cache is initialized for BN254
    fn ensure_zeros_cache(env: &Env) {
        if env.storage().instance().has(&ZEROS_CACHE) {
            return;
        }

        let field = Symbol::new(env, "BN254");
        let mut zeros = Vec::new(env);
        // zeros[0] is the domain-tagged hash of the empty leaf (#167), matching
        // hash_leaf's output for a zero commitment — not the raw zero value.
        let mut current = Self::hash_leaf(env, &Self::zero_value(env), &field);
        zeros.push_back(current.clone());

        for _ in 0..MAX_TREE_DEPTH {
            current = Self::hash_pair(env, &current, &current, &field);
            zeros.push_back(current.clone());
        }

        env.storage().instance().set(&ZEROS_CACHE, &zeros);
    }

    // Internal: Ensure zeros cache is initialized for BLS12-381
    fn ensure_zeros_cache_bls(env: &Env) {
        if env.storage().instance().has(&ZEROS_CACHE_BLS) {
            return;
        }

        let field = Symbol::new(env, "BLS12_381");
        let mut zeros = Vec::new(env);
        // zeros[0] is the domain-tagged hash of the empty leaf (#167), matching
        // hash_leaf's output for a zero commitment — not the raw zero value.
        let mut current = Self::hash_leaf(env, &Self::zero_value(env), &field);
        zeros.push_back(current.clone());

        for _ in 0..MAX_TREE_DEPTH {
            current = Self::hash_pair(env, &current, &current, &field);
            zeros.push_back(current.clone());
        }

        env.storage().instance().set(&ZEROS_CACHE_BLS, &zeros);
    }

    // Internal: O(1) lookup for precomputed BN254 zero at each level
    fn zero_at_level(env: &Env, level: u32) -> U256 {
        Self::ensure_zeros_cache(env);
        let zeros: Vec<U256> = env
            .storage()
            .instance()
            .get(&ZEROS_CACHE)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));
        zeros
            .get(level)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::InvalidDepth))
    }

    // Internal: O(1) lookup for precomputed BLS12-381 zero at each level
    fn zero_at_level_bls(env: &Env, level: u32) -> U256 {
        Self::ensure_zeros_cache_bls(env);
        let zeros: Vec<U256> = env
            .storage()
            .instance()
            .get(&ZEROS_CACHE_BLS)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));
        zeros
            .get(level)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::InvalidDepth))
    }

    // Internal: Dispatch to the correct zero_at_level based on field
    fn zero_at_level_for_field(env: &Env, level: u32, field: &Symbol) -> U256 {
        if field == &Symbol::new(env, "BLS12_381") {
            Self::zero_at_level_bls(env, level)
        } else {
            Self::zero_at_level(env, level)
        }
    }

    /// Store a post-quantum SHA3-256 commitment alongside the classical Poseidon root.
    /// C_PQ = SHA3-256(secret || salt || dao_id || proposal_id) is computed off-chain
    /// and passed in as `pq_commitment`. This function records it for auditability and
    /// migration without altering the existing Poseidon tree.
    pub fn store_pq_commitment(
        env: Env,
        dao_id: u64,
        proposal_id: u64,
        member: Address,
        pq_commitment: U256,
    ) {
        Self::bump_instance(&env);
        member.require_auth();

        let key = DataKey::PqCommitment(pq_commitment.clone());
        if env.storage().persistent().has(&key) {
            panic_with_error!(&env, TreeError::PqCommitmentExists);
        }

        let classical_root = Self::current_root(env.clone(), dao_id);

        env.storage()
            .persistent()
            .set(&key, &(dao_id, proposal_id, member.clone()));
        Self::bump_persistent(&env, &key);

        PqCommitmentStored {
            dao_id,
            proposal_id,
            member,
            pq_commitment,
            classical_root: classical_root.clone(),
            pq_root: classical_root,
        }
        .publish(&env);
    }

    /// Get the stored PQ commitment metadata for a given C_PQ hash.
    /// Returns (dao_id, proposal_id, member) or panics if not found.
    pub fn get_pq_commitment(env: Env, pq_commitment: U256) -> (u64, u64, Address) {
        Self::bump_instance(&env);
        let key = DataKey::PqCommitment(pq_commitment);
        env.storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::RootNotFound))
    }

    /// Migrate existing Poseidon roots to SHA3-256 PQ roots.
    /// For each DAO, this derives a deterministic PQ root from the classical root
    /// and stores it in the Sha3Roots history. Existing proofs remain valid;
    /// dual-tree verification is opt-in via the new circuit.
    pub fn migrate_roots_to_pq(env: Env, dao_id: u64, admin: Address) {
        Self::bump_instance(&env);
        admin.require_auth();

        // Verify admin via SBT -> registry chain
        let sbt_contract: Address = Self::sbt_contract(&env);
        let registry: Address = env.invoke_contract(
            &sbt_contract,
            &symbol_short!("registry"),
            soroban_sdk::vec![&env],
        );
        let dao_admin: Address = env.invoke_contract(
            &registry,
            &symbol_short!("get_admin"),
            soroban_sdk::vec![&env, dao_id.into_val(&env)],
        );
        if dao_admin != admin {
            panic_with_error!(&env, TreeError::NotAdmin);
        }

        let roots_key = DataKey::Roots(dao_id);
        let roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::TreeNotInitialized));

        let mut sha3_roots = Vec::new(&env);
        let mut next_idx: u32 = env
            .storage()
            .persistent()
            .get(&DataKey::Sha3NextRootIdx(dao_id))
            .unwrap_or(0);

        for i in 0..roots.len() {
            if let Some(root) = roots.get(i) {
                // Deterministic migration: SHA3-256(classical_root || dao_id) reduced to field
                let mut input = Bytes::new(&env);
                input.append(&root.to_be_bytes());
                input.append(&Bytes::from_array(&env, &dao_id.to_be_bytes()));
                let pq_root_bytes: BytesN<32> = env.crypto().sha256(&input).into();
                let pq_root_slice = Bytes::from_array(&env, &pq_root_bytes.to_array());
                let pq_root = U256::from_be_bytes(&env, &pq_root_slice);

                let idx_key = DataKey::Sha3RootIndex(dao_id, pq_root.clone());
                if !env.storage().persistent().has(&idx_key) {
                    env.storage().persistent().set(&idx_key, &next_idx);
                    Self::bump_persistent(&env, &idx_key);
                    sha3_roots.push_back(pq_root.clone());
                    next_idx = next_idx.checked_add(1).unwrap_or(next_idx);
                }
            }
        }

        let sha3_roots_key = DataKey::Sha3Roots(dao_id);
        env.storage().persistent().set(&sha3_roots_key, &sha3_roots);
        Self::bump_persistent(&env, &sha3_roots_key);

        let next_key = DataKey::Sha3NextRootIdx(dao_id);
        env.storage().persistent().set(&next_key, &next_idx);
        Self::bump_persistent(&env, &next_key);
    }

    /// Get SHA3-256 PQ root history for a DAO.
    pub fn sha3_roots(env: Env, dao_id: u64) -> Vec<U256> {
        Self::bump_instance(&env);
        let key = DataKey::Sha3Roots(dao_id);
        env.storage()
            .persistent()
            .get(&key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::Sha3TreeNotInitialized))
    }

    /// Get current SHA3-256 PQ root for a DAO.
    pub fn sha3_current_root(env: Env, dao_id: u64) -> U256 {
        let roots = Self::sha3_roots(env.clone(), dao_id);
        roots
            .get(roots.len().saturating_sub(1))
            .unwrap_or_else(|| panic_with_error!(env, TreeError::Sha3TreeNotInitialized))
    }

    /// Check if a SHA3-256 root is in history.
    pub fn sha3_root_ok(env: Env, dao_id: u64, root: U256) -> bool {
        Self::bump_instance(&env);
        let roots_key = DataKey::Sha3Roots(dao_id);
        if !env.storage().persistent().has(&roots_key) {
            return false;
        }
        let roots: Vec<U256> = env
            .storage()
            .persistent()
            .get(&roots_key)
            .unwrap_or_else(|| panic_with_error!(env, TreeError::Sha3TreeNotInitialized));
        for i in 0..roots.len() {
            if roots
                .get(i)
                .unwrap_or_else(|| panic_with_error!(env, TreeError::Sha3TreeNotInitialized))
                == root
            {
                return true;
            }
        }
        false
    }

    /// Contract version for upgrade tracking.
    pub fn version(env: Env) -> u32 {
        Self::bump_instance(&env);
        env.storage()
            .instance()
            .get(&VERSION_KEY)
            .unwrap_or(VERSION)
    }
}

// Test-only functions in separate contractimpl block
// This prevents the macro from generating references to these functions in production builds
#[cfg(any(test, feature = "testutils"))]
#[contractimpl]
impl MembershipTree {
    /// Test helper: Expose Poseidon hash for KAT verification
    /// This function is used to verify that Stellar P25's Poseidon implementation
    /// matches circomlib's parameters. Compare results with circuits/utils/poseidon_kat.js
    /// `field` is `"BN254"` or `"BLS12_381"`
    pub fn test_poseidon_hash(env: Env, a: U256, b: U256, field: Symbol) -> U256 {
        Self::hash_pair(&env, &a, &b, &field)
    }

    /// Test helper: Get zero value at specific tree level
    /// Used to verify Merkle tree zero values match between on-chain and circuit
    pub fn test_zero_at_level(env: Env, level: u32) -> U256 {
        Self::zero_at_level(&env, level)
    }
}

#[cfg(test)]
mod test;
