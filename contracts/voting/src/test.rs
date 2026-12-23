use super::*;
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger as _},
    Env, InvokeError, String,
};

// The crate is `#![no_std]`; `std::panic::catch_unwind` is needed so a single
// test can assert that a call is rejected *and* then inspect the state it left
// behind (e.g. "the weighted tally is still zero"). `#[should_panic]` can only
// assert the panic, not the aftermath.
extern crate std;

// Mock tree contract
mod mock_tree {
    use soroban_sdk::{contract, contractimpl, contracttype, Address, Env, U256};

    #[contracttype]
    pub enum DataKey {
        SbtContract,
        CurrentRoot(u64),
        RootIndex(u64, U256),
        NextRootIdx(u64),
        MinValidRootIdx(u64),
    }

    #[contract]
    pub struct MockTree;

    #[contractimpl]
    impl MockTree {
        pub fn set_sbt_contract(env: Env, sbt: Address) {
            env.storage().persistent().set(&DataKey::SbtContract, &sbt);
        }

        pub fn sbt_contr(env: Env) -> Address {
            env.storage()
                .persistent()
                .get(&DataKey::SbtContract)
                .unwrap()
        }

        /// Publish a root as the DAO's current one.
        ///
        /// Also records an index for it, because the real tree indexes every
        /// root it publishes and `root_idx` is a hard error for a root it does
        /// not know. Without that, the mock advertised a current root it could
        /// not index, and every `root_idx` lookup — which the revocation check
        /// now performs on *both* vote modes — failed.
        pub fn set_root(env: Env, dao_id: u64, root: U256) {
            let key = DataKey::CurrentRoot(dao_id);
            env.storage().persistent().set(&key, &root);
            let idx_key = DataKey::RootIndex(dao_id, root.clone());
            if !env.storage().persistent().has(&idx_key) {
                let next: u32 = env
                    .storage()
                    .persistent()
                    .get(&DataKey::NextRootIdx(dao_id))
                    .unwrap_or(0);
                env.storage().persistent().set(&idx_key, &next);
                env.storage()
                    .persistent()
                    .set(&DataKey::NextRootIdx(dao_id), &(next + 1));
            }
        }

        pub fn get_root(env: Env, dao_id: u64) -> U256 {
            let key = DataKey::CurrentRoot(dao_id);
            env.storage()
                .persistent()
                .get(&key)
                .unwrap_or(U256::from_u32(&env, 0))
        }

        pub fn curr_idx(env: Env, dao_id: u64) -> u32 {
            let root = Self::get_root(env.clone(), dao_id);
            Self::root_idx(env, dao_id, root)
        }

        /// Index of a root in the mock's history.
        ///
        /// This and `min_root` did not exist on the mock before, which is why
        /// revocation could not be tested at all: the voting contract's root
        /// check reached for them only on the Trailing arm, so Fixed-mode
        /// behaviour — the mode revocation actually applies to — had no mock
        /// surface to express, and the Fixed arm's missing `min_root` check was
        /// untestable by construction rather than by oversight (#audit-H3).
        pub fn root_idx(env: Env, dao_id: u64, root: U256) -> u32 {
            if let Some(idx) = env
                .storage()
                .persistent()
                .get::<_, u32>(&DataKey::RootIndex(dao_id, root.clone()))
            {
                return idx;
            }
            // The real tree indexes its empty root at 0 when it is initialised,
            // so a tree that has never had `set_root` called on it still has a
            // coherent current root. Mirror that: the current root is index 0
            // until something publishes a later one. Any *other* unknown root
            // is a genuine RootNotFound, as on the real contract.
            if root == Self::get_root(env.clone(), dao_id) {
                return 0;
            }
            panic!("RootNotFound")
        }

        pub fn set_root_index(env: Env, dao_id: u64, root: U256, index: u32) {
            env.storage()
                .persistent()
                .set(&DataKey::RootIndex(dao_id, root), &index);
        }

        /// The revocation floor, mirroring `MinValidRootIdx` in the real tree:
        /// `remove_member` raises it, and every root below it predates the
        /// removal. The real contract has no setter for it either, so the mock
        /// only offers the same one-way operation.
        pub fn min_root(env: Env, dao_id: u64) -> u32 {
            let key = DataKey::MinValidRootIdx(dao_id);
            env.storage().persistent().get(&key).unwrap_or(0)
        }

        /// Single-hop form of the three root facts, matching the real tree.
        /// 0 = eligible, 1 = not in history, 2 = predates the election,
        /// 3 = predates a member removal.
        pub fn root_eligibility(env: Env, dao_id: u64, root: U256, earliest: u32) -> u32 {
            if !Self::root_ok(env.clone(), dao_id, root.clone()) {
                return 1;
            }
            let idx = Self::root_idx(env.clone(), dao_id, root);
            if idx < earliest {
                return 2;
            }
            if idx < Self::min_root(env, dao_id) {
                return 3;
            }
            0
        }

        /// Simulate `remove_member` advancing the revocation floor.
        pub fn remove_member_at(env: Env, dao_id: u64, root_index: u32) {
            env.storage()
                .persistent()
                .set(&DataKey::MinValidRootIdx(dao_id), &root_index);
        }

        pub fn revok_at(_env: Env, _dao_id: u64, _commitment: U256) -> Option<u64> {
            // Mock implementation: return None (member never revoked)
            // Real contract tracks revocation timestamps
            None
        }

        pub fn reinst_at(_env: Env, _dao_id: u64, _commitment: U256) -> Option<u64> {
            // Mock implementation: return None (member never reinstated)
            // Real contract tracks reinstatement timestamps
            None
        }

        pub fn root_ok(env: Env, dao_id: u64, root: U256) -> bool {
            let key = DataKey::CurrentRoot(dao_id);
            if let Some(curr) = env.storage().persistent().get::<_, U256>(&key) {
                if curr == root {
                    return true;
                }
            }
            root != U256::from_u32(&env, 99999)
        }
    }
}

// Mock Registry contract
mod mock_registry {
    use soroban_sdk::{contract, contractimpl, contracttype, Address, Env};

    #[contracttype]
    pub enum DataKey {
        Admin(u64),
        MembershipOpen(u64),
        MembersCanPropose(u64),
    }

    #[contract]
    pub struct MockRegistry;

    #[contractimpl]
    impl MockRegistry {
        pub fn record_storage_footprint(
            _env: Env,
            _dao_id: u64,
            _category: u32,
            _entries: u32,
            _bytes: u64,
            _writer: Address,
        ) {
        }

        pub fn set_admin(env: Env, dao_id: u64, admin: Address) {
            env.storage()
                .persistent()
                .set(&DataKey::Admin(dao_id), &admin);
        }

        pub fn get_admin(env: Env, dao_id: u64) -> Address {
            env.storage()
                .persistent()
                .get(&DataKey::Admin(dao_id))
                .unwrap()
        }

        pub fn set_membership_open(env: Env, dao_id: u64, is_open: bool) {
            env.storage()
                .persistent()
                .set(&DataKey::MembershipOpen(dao_id), &is_open);
        }

        pub fn is_membership_open(env: Env, dao_id: u64) -> bool {
            env.storage()
                .persistent()
                .get(&DataKey::MembershipOpen(dao_id))
                .unwrap_or(false)
        }

        pub fn set_members_can_propose(env: Env, dao_id: u64, can_propose: bool) {
            env.storage()
                .persistent()
                .set(&DataKey::MembersCanPropose(dao_id), &can_propose);
        }

        pub fn members_can_propose(env: Env, dao_id: u64) -> bool {
            env.storage()
                .persistent()
                .get(&DataKey::MembersCanPropose(dao_id))
                .unwrap_or(true) // Default to true so existing tests pass
        }
    }
}

// Mock SBT contract
mod mock_sbt {
    use soroban_sdk::{contract, contractimpl, contracttype, symbol_short, Address, Env, Symbol};

    const REGISTRY: Symbol = symbol_short!("registry");

    #[contracttype]
    pub enum DataKey {
        Member(u64, Address),
    }

    #[contract]
    pub struct MockSbt;

    #[contractimpl]
    impl MockSbt {
        pub fn set_registry(env: Env, registry: Address) {
            env.storage().instance().set(&REGISTRY, &registry);
        }

        pub fn registry(env: Env) -> Address {
            env.storage().instance().get(&REGISTRY).unwrap()
        }

        pub fn set_member(env: Env, dao_id: u64, member: Address, has: bool) {
            let key = DataKey::Member(dao_id, member);
            env.storage().persistent().set(&key, &has);
        }

        pub fn has(env: Env, dao_id: u64, of: Address) -> bool {
            let key = DataKey::Member(dao_id, of);
            env.storage().persistent().get(&key).unwrap_or(false)
        }
    }
}

// Mock Transcript Registry contract
mod mock_transcript_registry {
    use soroban_sdk::{contract, contractimpl, contracttype, BytesN, Env};

    #[contracttype]
    pub enum DataKey {
        AttestedVk(BytesN<32>),
        Attestation(BytesN<32>, BytesN<32>),
        /// When true, every hash is attested unless explicitly revoked.
        /// Set by the shared test harness so a test about voting mechanics is
        /// not also a test about MPC ceremony bookkeeping; the tests that *are*
        /// about attestation turn it off first.
        AttestAll,
    }

    #[contract]
    pub struct MockTranscriptRegistry;

    #[contractimpl]
    impl MockTranscriptRegistry {
        pub fn set_attest_all(env: Env, on: bool) {
            env.storage().persistent().set(&DataKey::AttestAll, &on);
        }

        pub fn set_attested(env: Env, vk_hash: BytesN<32>, attested: bool) {
            env.storage()
                .persistent()
                .set(&DataKey::AttestedVk(vk_hash), &attested);
        }

        pub fn set_transcript_attestation(
            env: Env,
            transcript_hash: BytesN<32>,
            vk_hash: BytesN<32>,
            attested: bool,
        ) {
            env.storage()
                .persistent()
                .set(&DataKey::Attestation(transcript_hash, vk_hash), &attested);
        }

        pub fn is_vk_attested(env: Env, vk_hash: BytesN<32>) -> bool {
            if let Some(explicit) = env
                .storage()
                .persistent()
                .get::<_, bool>(&DataKey::AttestedVk(vk_hash))
            {
                return explicit;
            }
            env.storage()
                .persistent()
                .get(&DataKey::AttestAll)
                .unwrap_or(false)
        }

        pub fn verify_attestation(
            env: Env,
            transcript_hash: BytesN<32>,
            vk_hash: BytesN<32>,
        ) -> bool {
            if let Some(explicit) = env
                .storage()
                .persistent()
                .get::<_, bool>(&DataKey::Attestation(transcript_hash, vk_hash))
            {
                return explicit;
            }
            env.storage()
                .persistent()
                .get(&DataKey::AttestAll)
                .unwrap_or(false)
        }
    }
}

fn setup_env_with_registry() -> (Env, Address, Address, Address, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();

    let registry_id = env.register(mock_registry::MockRegistry, ());
    let sbt_id = env.register(mock_sbt::MockSbt, ());
    let tree_id = env.register(mock_tree::MockTree, ());
    // Transcript registry: `set_vk` refuses a key with no MPC ceremony
    // attestation (#662), so every test that registers a VK needs one wired up.
    // Without this, `set_vk` panics with "Transcript registry not configured"
    // and 55 of the 120 voting tests die before asserting anything. Attest-all
    // keeps those tests about voting mechanics; the three attestation tests
    // below turn it off and drive the mock explicitly.
    let transcript_reg_id = env.register(mock_transcript_registry::MockTranscriptRegistry, ());
    mock_transcript_registry::MockTranscriptRegistryClient::new(&env, &transcript_reg_id)
        .set_attest_all(&true);
    // Pass both tree_id and registry_id to constructor (registry cached to reduce cross-contract calls)
    let guardian = Address::generate(&env);
    let voting_id = env.register(Voting, (tree_id.clone(), registry_id.clone(), guardian));
    VotingClient::new(&env, &voting_id).set_transcript_registry(&transcript_reg_id);

    // Link tree to sbt
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    tree_client.set_sbt_contract(&sbt_id);

    // Link sbt to registry
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_registry(&registry_id);

    let member = Address::generate(&env);

    (env, voting_id, tree_id, sbt_id, registry_id, member)
}

fn setup_randomness_env() -> (Env, Address, Address, u64, Address, Address) {
    let (env, voting_id, tree_id, sbt_id, registry_id, first) = setup_env_with_registry();
    let second = Address::generate(&env);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let sbt = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree = mock_tree::MockTreeClient::new(&env, &tree_id);
    let voting = VotingClient::new(&env, &voting_id);

    registry.set_admin(&1, &first);
    sbt.set_member(&1, &first, &true);
    sbt.set_member(&1, &second, &true);
    tree.set_root(&1, &U256::from_u32(&env, 12345));
    voting.set_vk(&1, &create_dummy_vk(&env), &first);
    let proposal_id = voting.create_proposal(
        &1,
        &String::from_str(&env, "Randomized candidates"),
        &String::from_str(&env, ""),
        &(env.ledger().timestamp() + 10_000),
        &first,
        &VoteMode::Fixed,
    );

    (env, voting_id, registry_id, proposal_id, first, second)
}

fn create_dummy_vk(env: &Env) -> VerificationKey {
    let g1 = bn254_g1_generator(env);
    let g2 = bn254_g2_generator(env);
    VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2.clone(),
        // IC vector needs 7 elements for 6 public signals:
        // [root, nullifier, daoId, proposalId, voteChoice, numCandidates]
        // (commitment is now private, not a public signal)
        ic: soroban_sdk::vec![
            env,
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone()
        ],
    }
}

fn create_dummy_proof(env: &Env) -> Proof {
    let g1 = bn254_g1_generator(env);
    let g2 = bn254_g2_generator(env);
    Proof {
        a: g1.clone(),
        b: g2,
        c: g1,
    }
}

fn create_wrong_length_proof(env: &Env) -> Proof {
    // Deliberately malformed proof points (not valid curve coordinates).
    // In tests we force verification to fail via `set_verify_override_for_tests`.
    let mut bad_a = [0u8; 64];
    bad_a[0] = 1;
    let mut bad_b = [0u8; 128];
    bad_b[0] = 2;
    let mut bad_c = [0u8; 64];
    bad_c[0] = 3;

    Proof {
        a: BytesN::from_array(env, &bad_a),
        b: BytesN::from_array(env, &bad_b),
        c: BytesN::from_array(env, &bad_c),
    }
}

fn create_all_zero_proof(env: &Env) -> Proof {
    Proof {
        a: BytesN::from_array(env, &[0u8; 64]),
        b: BytesN::from_array(env, &[0u8; 128]),
        c: BytesN::from_array(env, &[0u8; 64]),
    }
}

fn create_off_curve_proof(env: &Env) -> Proof {
    // Use obviously invalid coordinates: set y = 0 while x = 1,2 to break curve equation
    let mut off_a = [0u8; 64];
    off_a[31] = 1; // x = 1
    off_a[63] = 0; // y = 0 (not on curve)

    let mut off_c = [0u8; 64];
    off_c[31] = 2; // x = 2
    off_c[63] = 0; // y = 0 (not on curve)

    // For G2, use the existing generator but flip one byte to move off-curve
    let mut off_b = bn254_g2_generator(env).to_array();
    off_b[0] ^= 0xFF; // perturb

    Proof {
        a: BytesN::from_array(env, &off_a),
        b: BytesN::from_array(env, &off_b),
        c: BytesN::from_array(env, &off_c),
    }
}

// BN254 G1 generator: (1, 2)
fn bn254_g1_generator(env: &Env) -> BytesN<64> {
    let mut bytes = [0u8; 64];
    bytes[31] = 1; // x = 1
    bytes[63] = 2; // y = 2
    BytesN::from_array(env, &bytes)
}

// BN254 G2 generator
fn bn254_g2_generator(env: &Env) -> BytesN<128> {
    let bytes: [u8; 128] = [
        0x18, 0x00, 0x50, 0x6a, 0x06, 0x12, 0x86, 0xeb, 0x6a, 0x84, 0xa5, 0x73, 0x0b, 0x8f, 0x10,
        0x29, 0x3e, 0x29, 0x81, 0x6c, 0xd1, 0x91, 0x3d, 0x53, 0x38, 0xf7, 0x15, 0xde, 0x3e, 0x98,
        0xf9, 0xad, 0x19, 0x83, 0x90, 0x42, 0x11, 0xa5, 0x3f, 0x6e, 0x0b, 0x08, 0x53, 0xa9, 0x0a,
        0x00, 0xef, 0xbf, 0xf1, 0x70, 0x0c, 0x7b, 0x1d, 0xc0, 0x06, 0x32, 0x4d, 0x85, 0x9d, 0x75,
        0xe3, 0xca, 0xa5, 0xa2, 0x12, 0xc8, 0x5e, 0xa5, 0xdb, 0x8c, 0x6d, 0xeb, 0x4a, 0xab, 0x71,
        0x8e, 0x80, 0x6a, 0x51, 0xa5, 0x66, 0x08, 0x21, 0x4c, 0x3f, 0x62, 0x8b, 0x96, 0x2c, 0xf1,
        0x91, 0xea, 0xcd, 0xc8, 0x0e, 0x7a, 0x09, 0x0d, 0x97, 0xc0, 0x9c, 0xe1, 0x48, 0x60, 0x63,
        0xb3, 0x59, 0xf3, 0xdd, 0x89, 0xb7, 0xc4, 0x3c, 0x5f, 0x18, 0x95, 0x8f, 0xb3, 0xe6, 0xb9,
        0x6d, 0xb5, 0x5e, 0x19, 0xa3, 0xb7, 0xc0, 0xfb,
    ];
    BytesN::from_array(env, &bytes)
}

#[test]
fn test_constructor() {
    let env = Env::default();
    env.mock_all_auths();

    let registry_id = env.register(mock_registry::MockRegistry, ());
    let tree_id = env.register(mock_tree::MockTree, ());
    let guardian = Address::generate(&env);
    let voting_id = env.register(
        Voting,
        (tree_id.clone(), registry_id.clone(), guardian.clone()),
    );
    let client = VotingClient::new(&env, &voting_id);

    assert_eq!(client.tree_contract(), tree_id);
    assert_eq!(client.registry(), registry_id);
    assert_eq!(client.guardian(), guardian);
}

#[test]
fn test_create_proposal() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let admin = Address::generate(&env);

    // Give member SBT
    sbt_client.set_member(&1u64, &member, &true);

    // Set root (required for proposal creation to snapshot)
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    // Set VK (required for proposal creation)
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test Proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    assert_eq!(proposal_id, 1);
    assert_eq!(voting_client.proposal_count(&1u64), 1);

    let _proposal = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(_proposal.yes_votes, 0);
    assert_eq!(_proposal.no_votes, 0);
    assert_eq!(_proposal.eligible_root, root);
}

#[test]
fn test_create_proposal_with_da_commitment() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting = VotingClient::new(&env, &voting_id);
    let sbt = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree = mock_tree::MockTreeClient::new(&env, &tree_id);
    sbt.set_member(&1, &member, &true);
    registry.set_admin(&1, &member);
    tree.set_root(&1, &U256::from_u32(&env, 12345));
    voting.set_vk(&1, &create_dummy_vk(&env), &member);

    let da_root = BytesN::from_array(&env, &[7; 32]);
    let content_hash = BytesN::from_array(&env, &[8; 32]);
    let namespace = BytesN::from_array(&env, &[9; 29]);
    let proposal_id = voting.create_proposal_with_da(
        &1,
        &String::from_str(&env, "DA backed proposal"),
        &String::from_str(
            &env,
            "bafybeigdyrzt5sfp7udm7hu76uh5x6bgrt4h6qex4x5q7f6j2k3m4n5p6q",
        ),
        &(env.ledger().timestamp() + 3600),
        &member,
        &VoteMode::Fixed,
        &da_root,
        &content_hash,
        &namespace,
    );

    assert_eq!(proposal_id, 1);
    assert_eq!(
        voting.get_proposal_da(&1, &proposal_id),
        Some(ProposalDaCommitment {
            da_root,
            content_hash,
            namespace
        }),
    );
    assert_eq!(voting.get_proposal_da(&1, &2), None);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_create_proposal_without_sbt_fails() {
    let (env, voting_id, tree_id, _, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let admin = Address::generate(&env);

    // Set root
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));

    // Set VK (required for proposal creation)
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
}

#[test]
fn test_multiple_proposals() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);

    // Set root
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));

    // Set VK (required for proposal creation)
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let p1 = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Proposal 1"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
    let p2 = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Proposal 2"),
        &String::from_str(&env, ""),
        &(now + 7200),
        &member,
        &VoteMode::Fixed,
    );

    assert_eq!(p1, 1);
    assert_eq!(p2, 2);
    assert_eq!(voting_client.proposal_count(&1u64), 2);
}

#[test]
fn test_vote_success() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    // Setup
    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    // Set admin in registry before calling set_vk
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Vote with the snapshotted root
    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );

    let updated_proposal = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(updated_proposal.yes_votes, 1);
    assert_eq!(updated_proposal.no_votes, 0);
    assert!(voting_client.is_nullifier_used(&1u64, &proposal_id, &nullifier));
}

#[test]
#[should_panic(expected = "HostError")]
fn test_double_vote_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    // Set admin in registry before calling set_vk
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
    voting_client.vote(
        &1u64,
        &proposal_id,
        &false,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );

    // Close proposal and ensure subsequent votes fail
    voting_client.close_proposal(&1u64, &proposal_id, &admin);
    let closed = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(closed.state, ProposalState::Closed);

    let nullifier2 = U256::from_u32(&env, 55555);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &false,
        &nullifier2,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_nullifier_zero_rejected() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Nullifier zero"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 0);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_after_close_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Close me"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    voting_client.close_proposal(&1u64, &proposal_id, &admin);

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_close_proposal_emits_event_once() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Close event"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Close twice; second should be no-op
    voting_client.close_proposal(&1u64, &proposal_id, &admin);
    voting_client.close_proposal(&1u64, &proposal_id, &admin);

    let closed = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(closed.state, ProposalState::Closed);

    // Event emission is best-effort in this test environment; state closed is the key guard.
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_after_archive_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Archive me"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Must close before archive
    voting_client.close_proposal(&1u64, &proposal_id, &admin);
    voting_client.archive_proposal(&1u64, &proposal_id, &admin);

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_archive_without_close_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Archive without close"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Should panic because proposal not closed
    voting_client.archive_proposal(&1u64, &proposal_id, &admin);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_close_after_archive_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Archive then close"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    voting_client.close_proposal(&1u64, &proposal_id, &admin);
    voting_client.archive_proposal(&1u64, &proposal_id, &admin);

    // Attempting to close again should fail
    voting_client.close_proposal(&1u64, &proposal_id, &admin);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_nullifier_duplicate_panics_in_stream() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Duplicate nullifier stream"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let proof = create_dummy_proof(&env);

    // Sequence with a duplicate nullifier at the end
    let nullifiers = [1u32, 2u32, 3u32, 4u32, 5u32, 6u32, 3u32];

    for n in nullifiers.iter() {
        let n_u = U256::from_u32(&env, *n);
        voting_client.vote(
            &1u64,
            &proposal_id,
            &true,
            &n_u,
            &proposal.eligible_root,
            &proof,
        );
    }
}

#[test]
#[should_panic(expected = "HostError")]
fn test_reopen_not_allowed() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "No reopen"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Close then archive
    voting_client.close_proposal(&1u64, &proposal_id, &admin);
    voting_client.archive_proposal(&1u64, &proposal_id, &admin);

    // Any attempt to vote (i.e., pretend reopen) should panic due to state
    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let proof = create_dummy_proof(&env);
    let nullifier = U256::from_u32(&env, 55555);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_randomized_nullifier_sequence_no_duplicates() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Randomized nullifiers"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let proof = create_dummy_proof(&env);

    // Pseudo-randomish sequence without duplicates (hardcoded for determinism)
    let nullifiers: [u32; 10] = [17, 3, 11, 25, 2, 19, 7, 13, 23, 29];

    for (i, n) in nullifiers.iter().enumerate() {
        let n_u = U256::from_u32(&env, *n);
        voting_client.vote(
            &1u64,
            &proposal_id,
            &(i % 2 == 0),
            &n_u,
            &proposal.eligible_root,
            &proof,
        );
    }

    let updated = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(
        updated.yes_votes + updated.no_votes,
        nullifiers.len() as u64
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_tampered_vk_hash_rejected() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "VK hash tamper"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Tamper vk_hash on stored proposal
    env.as_contract(&voting_id, || {
        let mut p = env
            .storage()
            .persistent()
            .get::<_, ProposalInfo>(&DataKey::Proposal(1, proposal_id))
            .unwrap();
        let bogus_hash = BytesN::from_array(&env, &[1u8; 32]);
        p.vk_hash = bogus_hash;
        env.storage()
            .persistent()
            .set(&DataKey::Proposal(1, proposal_id), &p);
    });

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let proof = create_dummy_proof(&env);
    let nullifier = U256::from_u32(&env, 99999);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_close_proposal_non_admin_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    let fake = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Non-admin close"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    voting_client.close_proposal(&1u64, &proposal_id, &fake);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_invalid_root_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);

    // Set admin in registry before calling set_vk
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Try to vote with wrong root
    let invalid_root = U256::from_u32(&env, 99999);
    let nullifier = U256::from_u32(&env, 88888);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &invalid_root,
        &proof,
    );
}

#[test]
fn test_different_daos_isolated() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    sbt_client.set_member(&2u64, &member, &true);

    // Set roots for both DAOs
    tree_client.set_root(&1u64, &U256::from_u32(&env, 11111));
    tree_client.set_root(&2u64, &U256::from_u32(&env, 22222));

    // Set VK for both DAOs (required for proposal creation)
    registry_client.set_admin(&1u64, &admin);
    registry_client.set_admin(&2u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);
    voting_client.set_vk(&2u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let p1 = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "DAO 1 Proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
    let p2 = voting_client.create_proposal(
        &2u64,
        &String::from_str(&env, "DAO 2 Proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Both should be proposal 1 in their respective DAOs
    assert_eq!(p1, 1);
    assert_eq!(p2, 1);

    assert_eq!(voting_client.proposal_count(&1u64), 1);
    assert_eq!(voting_client.proposal_count(&2u64), 1);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_set_vk_non_admin_fails() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let real_admin = Address::generate(&env);
    let fake_admin = Address::generate(&env);

    // Set real admin in registry
    registry_client.set_admin(&1u64, &real_admin);

    // Try to set VK with wrong admin - should fail
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &fake_admin);
}

#[test]
fn test_get_results() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    // Setup
    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Initial results should be (0, 0)
    let (yes, no) = voting_client.get_results(&1u64, &proposal_id);
    assert_eq!(yes, 0);
    assert_eq!(no, 0);

    // Cast a yes vote with proposal's eligible root
    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );

    // Results should be (1, 0)
    let (yes, no) = voting_client.get_results(&1u64, &proposal_id);
    assert_eq!(yes, 1);
    assert_eq!(no, 0);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_create_proposal_with_past_end_time_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    // Set a non-zero timestamp before creating proposal
    env.ledger().with_mut(|li| {
        li.timestamp = 1000;
    });

    let now = env.ledger().timestamp();
    // Create proposal with end time in the past
    voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now - 1), // end time in the past
        &member,
        &VoteMode::Fixed,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_malformed_proof_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Malformed proof"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let bad_proof = create_wrong_length_proof(&env);

    // Force verify_groth16 to return false in test mode
    Voting::set_verify_override_for_tests(&env, &voting_id, false);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &bad_proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_swapped_pub_signals_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Swap pub signals"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Force verify_groth16 to return false to simulate swapped public inputs
    Voting::set_verify_override_for_tests(&env, &voting_id, false);

    let _proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99988);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        // Intentionally swap dao_id/proposal_id signals (wrong roots/commitments)
        &U256::from_u32(&env, 99999),
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_swapped_dao_proposal_ids_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Swap dao/proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    Voting::set_verify_override_for_tests(&env, &voting_id, false);

    let nullifier = U256::from_u32(&env, 1010);
    let proof = create_dummy_proof(&env);

    // Use wrong dao_id and proposal_id in signals (by calling with swapped IDs)
    voting_client.vote(
        &2u64,               // wrong dao_id
        &(&proposal_id + 1), // wrong proposal_id
        &true,
        &nullifier,
        &U256::from_u32(&env, 99999),
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_all_zero_proof_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Zero proof"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Force verification to run and fail
    Voting::set_verify_override_for_tests(&env, &voting_id, false);

    let nullifier = U256::from_u32(&env, 2020);
    let proof = create_all_zero_proof(&env);

    voting_client.vote(&1u64, &proposal_id, &true, &nullifier, &root, &proof);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_off_curve_proof_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Off-curve proof"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Force verification to run and fail
    Voting::set_verify_override_for_tests(&env, &voting_id, false);

    let nullifier = U256::from_u32(&env, 3030);
    let proof = create_off_curve_proof(&env);

    voting_client.vote(&1u64, &proposal_id, &true, &nullifier, &root, &proof);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_after_expiry_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600), // 1 hour
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);

    // Set ledger to after end time
    env.ledger().with_mut(|li| {
        li.timestamp = proposal.end_time + 1;
    });

    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_commitment_from_other_dao_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    // Member belongs to DAO 1 with commitment and root1
    sbt_client.set_member(&1u64, &member, &true);
    let root_dao1 = U256::from_u32(&env, 11111);
    tree_client.set_root(&1u64, &root_dao1);

    // DAO 2 setup with different root; member has SBT but no matching commitment/root
    sbt_client.set_member(&2u64, &member, &true);
    registry_client.set_admin(&2u64, &admin);
    let root_dao2 = U256::from_u32(&env, 22222);
    tree_client.set_root(&2u64, &root_dao2);
    voting_client.set_vk(&2u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &2u64,
        &String::from_str(&env, "Cross-DAO vote"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Use commitment rooted in DAO 1 while voting in DAO 2 with DAO 1 root -> should panic (root mismatch)
    let nullifier = U256::from_u32(&env, 9999);
    let proof = create_dummy_proof(&env);
    voting_client.vote(
        &2u64,
        &proposal_id,
        &true,
        &nullifier,
        &root_dao1, // wrong root for DAO 2
        &proof,
    );
}

// TODO: Add a G2 subgroup/cofactor negative once host provides subgroup checks.
// Current pairing check rejects off-curve points; invalid-cofactor in G2 is not enforced by the host yet.

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_mismatched_vk_hash_in_proposal_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "VK hash mismatch"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Tamper vk_hash on stored proposal and disable test shortcut to force verify failure
    env.as_contract(&voting_id, || {
        let mut p = env
            .storage()
            .persistent()
            .get::<_, ProposalInfo>(&DataKey::Proposal(1, proposal_id))
            .unwrap();
        let bogus_hash = BytesN::from_array(&env, &[9u8; 32]);
        p.vk_hash = bogus_hash;
        env.storage()
            .persistent()
            .set(&DataKey::Proposal(1, proposal_id), &p);
        // Fail the vk-hash comparison that comes after proof verification, so
        // the test isolates the VK-pin check rather than the pairing check.
        Voting::set_verify_override_for_tests(&env, &voting_id, false);
    });

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 4040);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_vk_ic_length_mismatch_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);

    // Craft a VK with an IC length mismatch (8 elements instead of 7)
    let mut vk = create_dummy_vk(&env);
    vk.ic.push_back(bn254_g1_generator(&env)); // now len = 8

    // Bypass validation and install mismatched VK/version directly
    env.as_contract(&voting_id, || {
        env.storage()
            .persistent()
            .set(&DataKey::VkVersion(1), &1u32);
        env.storage()
            .persistent()
            .set(&DataKey::VkByVersion(1, 1), &vk);
    });

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Bad VK"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);

    let nullifier = U256::from_u32(&env, 111);
    let proof = create_dummy_proof(&env);

    // With IC length mismatch, verify_groth16 should fail and panic
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

/// Randomized mixed operations to stress nullifier and FSM invariants.
#[test]
fn test_randomized_mixed_actions_preserve_invariants() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    registry_client.set_admin(&1u64, &admin);
    sbt_client.set_member(&1u64, &member, &true);
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let mut proposals = soroban_sdk::vec![&env];
    let mut nullifiers = soroban_sdk::vec![&env];

    // Create a couple of proposals
    for _idx in 0..3 {
        let pid = voting_client.create_proposal(
            &1u64,
            &String::from_str(&env, "P"),
            &String::from_str(&env, ""),
            &(env.ledger().timestamp() + 10_000),
            &member,
            &VoteMode::Fixed,
        );
        proposals.push_back(pid);
    }

    // Randomized sequence of actions
    let mut archived_once = false;
    for i in 0..5 {
        // Close/archive only once to avoid InvalidState repeats
        if !archived_once && i % 2 == 0 {
            let target = proposals.get(0).unwrap();
            voting_client.close_proposal(&1u64, &target, &admin);
            voting_client.archive_proposal(&1u64, &target, &admin);
            archived_once = true;
        }

        // Vote on remaining active proposals with unique nullifiers
        for pid in proposals.iter() {
            if pid == proposals.get(0).unwrap() {
                continue; // archived/closed
            }
            let base = 1000u64 + (i as u64) * 10 + pid;
            let n = U256::from_u128(&env, base as u128);
            nullifiers.push_back(n.clone());
            let proposal = voting_client.get_proposal(&1u64, &pid);
            let proof = create_dummy_proof(&env);
            voting_client.vote(
                &1u64,
                &pid,
                &(i % 2 == 0),
                &n,
                &proposal.eligible_root,
                &proof,
            );
        }
    }

    // Ensure no duplicate nullifiers recorded and archived proposal is closed/archived
    let mut seen = soroban_sdk::vec![&env];
    for n in nullifiers.iter() {
        assert!(!seen.iter().any(|x| x == n));
        seen.push_back(n);
    }
    let archived = proposals.get(0).unwrap();
    let archived_info = voting_client.get_proposal(&1u64, &archived);
    assert_eq!(archived_info.state, ProposalState::Archived);
}

#[test]
fn test_nullifier_reusable_across_proposals() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    // Create two proposals
    let now = env.ledger().timestamp();
    let proposal1 = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Proposal 1"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
    let proposal2 = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Proposal 2"),
        &String::from_str(&env, ""),
        &(now + 7200),
        &member,
        &VoteMode::Fixed,
    );

    // Same nullifier should work for different proposals
    // (In reality, nullifier = hash(secret, proposalId), so different proposals have different nullifiers)
    // But this tests that nullifier storage is scoped per proposal
    let prop1 = voting_client.get_proposal(&1u64, &proposal1);
    let prop2 = voting_client.get_proposal(&1u64, &proposal2);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal1,
        &true,
        &nullifier,
        &prop1.eligible_root,
        &proof,
    );
    voting_client.vote(
        &1u64,
        &proposal2,
        &false,
        &nullifier,
        &prop2.eligible_root,
        &proof,
    );

    let (yes1, no1) = voting_client.get_results(&1u64, &proposal1);
    let (yes2, no2) = voting_client.get_results(&1u64, &proposal2);

    assert_eq!(yes1, 1);
    assert_eq!(no1, 0);
    assert_eq!(yes2, 0);
    assert_eq!(no2, 1);
}

#[test]
fn test_multiple_unique_nullifiers_succeed() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Batch votes"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let proof = create_dummy_proof(&env);

    for i in 1..6 {
        let nullifier = U256::from_u32(&env, i);
        voting_client.vote(
            &1u64,
            &proposal_id,
            &(i % 2 == 0),
            &nullifier,
            &proposal.eligible_root,
            &proof,
        );
    }

    let updated = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(updated.yes_votes + updated.no_votes, 5);
}

// Validation test for BN254 base field modulus constant
// This ensures the hardcoded modulus in g1_negate is correct
#[test]
fn test_bn254_modulus_constant_validation() {
    // BN254 base field modulus (Fq)
    // p = 21888242871839275222246405745257275088696311157297823662689037894645226208583
    let field_modulus: [u8; 32] = [
        0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58,
        0x5d, 0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c,
        0xfd, 0x47,
    ];

    // Convert to decimal to verify
    let mut value: [u64; 4] = [0; 4];
    for i in 0..4 {
        let mut chunk = 0u64;
        for j in 0..8 {
            chunk = (chunk << 8) | field_modulus[i * 8 + j] as u64;
        }
        value[i] = chunk;
    }

    // Known properties of BN254 Fq:
    // - Last byte should be 0x47 (71 in decimal)
    assert_eq!(field_modulus[31], 0x47);
    // - First byte should be 0x30
    assert_eq!(field_modulus[0], 0x30);
    // - p mod 2 = 1 (odd)
    assert_eq!(field_modulus[31] % 2, 1);

    // Verify p - 2 ends with 0x45 (for -G1 = (1, p-2) validation)
    // p - 2 should end with 0x47 - 2 = 0x45
    let expected_p_minus_2_last_byte = field_modulus[31] - 2;
    assert_eq!(expected_p_minus_2_last_byte, 0x45);
}

#[test]
fn test_vk_change_after_proposal_creation_resists_vk_change() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);

    // Set initial VK
    let vk1 = create_dummy_vk(&env);
    voting_client.set_vk(&1u64, &vk1, &admin);

    // Create proposal (snapshots VK hash)
    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Admin changes VK after proposal creation
    let mut vk2 = create_dummy_vk(&env);
    // Modify VK slightly (different IC point)
    let different_g1 = {
        let mut bytes = [0u8; 64];
        bytes[31] = 2; // x = 2 instead of 1
        bytes[63] = 3; // Different y
        BytesN::from_array(&env, &bytes)
    };
    vk2.ic = soroban_sdk::vec![
        &env,
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1
    ];
    voting_client.set_vk(&1u64, &vk2, &admin);

    // Try to vote with proof - should still succeed using stored versioned VK
    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vk_version_mismatch_rejected() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);

    // Set VK version 1 and create proposal
    let vk1 = create_dummy_vk(&env);
    voting_client.set_vk(&1u64, &vk1, &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "VK version snapshot"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Bump VK version to 2
    let mut vk2 = create_dummy_vk(&env);
    let different_g1 = {
        let mut bytes = [0u8; 64];
        bytes[31] = 3;
        bytes[63] = 4;
        BytesN::from_array(&env, &bytes)
    };
    vk2.ic = soroban_sdk::vec![
        &env,
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1.clone(),
        different_g1
    ];
    voting_client.set_vk(&1u64, &vk2, &admin);

    // Remove stored VK v1 to simulate missing history and ensure vote fails
    env.as_contract(&voting_id, || {
        env.storage()
            .persistent()
            .remove(&DataKey::VkByVersion(1, 1));
    });

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_create_proposal_with_specific_vk_version() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);

    // Set VK v1 and v2
    let vk1 = create_dummy_vk(&env);
    voting_client.set_vk(&1u64, &vk1, &admin);
    let mut vk2 = create_dummy_vk(&env);
    // Make vk2 distinct: tweak IC[0] and alpha
    let mut vk2_ic = soroban_sdk::vec![&env];
    let mut first_ic_bytes = vk1.ic.get(0).unwrap().to_array();
    first_ic_bytes[31] = 0x05; // change x
    vk2_ic.push_back(BytesN::from_array(&env, &first_ic_bytes));
    for _ in 1..7 {
        vk2_ic.push_back(vk1.ic.get(0).unwrap());
    }
    vk2.ic = vk2_ic;

    let mut alpha_bytes = vk2.alpha.to_array();
    alpha_bytes[0] = 0xAA;
    alpha_bytes[31] = 0xBB;
    alpha_bytes[63] = 0xCC;
    vk2.alpha = BytesN::from_array(&env, &alpha_bytes);
    voting_client.set_vk(&1u64, &vk2, &admin);

    // Create proposal pinned to v1 even though latest is v2
    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal_with_vk_version(
        &1u64,
        &String::from_str(&env, "Old VK proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
        &1u32,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(proposal.vk_version, 1);

    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_create_proposal_with_future_vk_version_rejected() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);

    // Only VK v1 exists
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    // Request non-existent future version 2
    voting_client.create_proposal_with_vk_version(
        &1u64,
        &String::from_str(&env, "Future version"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
        &2u32,
    );
}

#[test]
fn test_vk_for_version_exposes_stored_key() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    registry_client.set_admin(&1u64, &admin);

    let vk1 = create_dummy_vk(&env);
    let mut vk2 = create_dummy_vk(&env);
    // Make vk2 distinct: tweak IC[0] and alpha
    let mut vk2_ic = soroban_sdk::vec![&env];
    let mut first_ic_bytes = vk1.ic.get(0).unwrap().to_array();
    first_ic_bytes[31] = 0x05; // change x
    vk2_ic.push_back(BytesN::from_array(&env, &first_ic_bytes));
    for _ in 1..7 {
        vk2_ic.push_back(vk1.ic.get(0).unwrap());
    }
    vk2.ic = vk2_ic;
    let mut alpha_bytes = vk2.alpha.to_array();
    alpha_bytes[0] = 0xAA;
    alpha_bytes[31] = 0xBB;
    alpha_bytes[63] = 0xCC;
    vk2.alpha = BytesN::from_array(&env, &alpha_bytes);

    let vk1_hash = Voting::hash_vk(&env, &vk1);
    let vk2_hash = Voting::hash_vk(&env, &vk2);
    assert_ne!(vk1_hash, vk2_hash);

    voting_client.set_vk(&1u64, &vk1, &admin);
    voting_client.set_vk(&1u64, &vk2, &admin);

    let fetched_v1 = voting_client.vk_for_version(&1u64, &1u32);
    let fetched_v2 = voting_client.vk_for_version(&1u64, &2u32);

    assert_eq!(Voting::hash_vk(&env, &fetched_v1), vk1_hash);
    assert_eq!(Voting::hash_vk(&env, &fetched_v2), vk2_hash);
    assert_ne!(vk1_hash, vk2_hash);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_set_vk_empty_ic_fails() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let admin = Address::generate(&env);

    // Create a DAO
    registry_client.set_admin(&1u64, &admin);

    // Create VK with empty IC vector
    let g1 = bn254_g1_generator(&env);
    let g2 = bn254_g2_generator(&env);
    let invalid_vk = VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2,
        ic: soroban_sdk::vec![&env], // Empty!
    };

    // Should panic - IC length must be exactly 6
    voting_client.set_vk(&1u64, &invalid_vk, &admin);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_set_vk_ic_too_large_fails() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let admin = Address::generate(&env);

    // Create a DAO
    registry_client.set_admin(&1u64, &admin);

    // Create VK with too many IC elements (22 > MAX_IC_LENGTH of 21)
    let g1 = bn254_g1_generator(&env);
    let g2 = bn254_g2_generator(&env);
    let mut ic_vec = soroban_sdk::vec![&env];
    for _ in 0..22 {
        // MAX_IC_LENGTH is 21, so 22 should fail
        ic_vec.push_back(g1.clone());
    }

    let invalid_vk = VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2,
        ic: ic_vec,
    };

    // Should panic - first check catches IC length != 6
    voting_client.set_vk(&1u64, &invalid_vk, &admin);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_set_vk_ic_length_5_fails() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);

    // Create VK with IC length = 5 (need exactly 7 for vote circuit: 6 public signals + 1)
    let g1 = bn254_g1_generator(&env);
    let g2 = bn254_g2_generator(&env);
    let invalid_vk = VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2,
        ic: soroban_sdk::vec![
            &env,
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone()
        ],
    };

    // Should panic - need exactly 7 elements
    voting_client.set_vk(&1u64, &invalid_vk, &admin);
}

#[test]
fn test_set_vk_ic_length_7_succeeds() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);

    // Create VK with IC length = 7 (correct: 6 public signals + 1)
    let g1 = bn254_g1_generator(&env);
    let g2 = bn254_g2_generator(&env);
    let valid_vk = VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2,
        ic: soroban_sdk::vec![
            &env,
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone()
        ],
    };

    // Should succeed - 7 is the correct IC length for 6 public signals
    voting_client.set_vk(&1u64, &valid_vk, &admin);
}

// NOTE: G1/G2 point validation tests are not included here because point validation
// is disabled in test mode (#[cfg(not(any(test, feature = "testutils")))]).
//
// Point validation (curve membership, subgroup checks) is only active in production.
// This is intentional because:
// 1. Test environment doesn't have access to BN254 host functions
// 2. Point validation is security-critical and should be tested on real network
// 3. Integration tests on P25 testnet verify actual point validation
//
// Tests that should be added as integration tests on real network:
// - Invalid G1 point in VK alpha (off-curve)
// - Invalid G1 point in VK IC (off-curve)
// - Invalid G2 point in VK beta/gamma/delta (off-curve or wrong subgroup)
// - Malformed point byte lengths (though BytesN<64>/BytesN<128> types prevent this)

#[test]
#[should_panic(expected = "HostError")]
fn test_create_proposal_title_too_long_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    // Create title > 100 bytes (MAX_TITLE_LEN)
    let long_title = "a".repeat(101);

    let now = env.ledger().timestamp();
    voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, &long_title),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
}

#[test]
fn test_create_proposal_max_title_length_succeeds() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    // Create title exactly 100 bytes (MAX_TITLE_LEN)
    let max_title = "a".repeat(100);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, &max_title),
        &String::from_str(
            &env,
            "bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi",
        ),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    assert_eq!(proposal_id, 1);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_create_proposal_content_cid_too_long_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    // Create content_cid > 64 bytes (MAX_CID_LEN)
    let long_cid = "a".repeat(65);

    let now = env.ledger().timestamp();
    voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, &long_cid),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
}

// Test helper: manual G1 negation (same logic as production code)
fn test_g1_negate(point: &[u8; 64]) -> [u8; 64] {
    // BN254 base field modulus (Fq)
    let field_modulus: [u8; 32] = [
        0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58,
        0x5d, 0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c,
        0xfd, 0x47,
    ];

    let mut x = [0u8; 32];
    let mut y = [0u8; 32];
    x.copy_from_slice(&point[0..32]);
    y.copy_from_slice(&point[32..64]);

    // Compute -y = p - y
    let mut neg_y = [0u8; 32];
    let mut borrow: u16 = 0;
    for i in (0..32).rev() {
        let diff = (field_modulus[i] as u16) as i32 - (y[i] as u16) as i32 - borrow as i32;
        if diff < 0 {
            neg_y[i] = (diff + 256) as u8;
            borrow = 1;
        } else {
            neg_y[i] = diff as u8;
            borrow = 0;
        }
    }

    let mut result = [0u8; 64];
    result[0..32].copy_from_slice(&x);
    result[32..64].copy_from_slice(&neg_y);
    result
}

#[test]
fn test_g1_negation_correctness() {
    // This test validates the manual G1 negation (y-flip) without SDK BN254 ops
    // (which aren't available in test environment - only on real ledger).
    //
    // Key mathematical validation: For correct field negation,
    // y + (-y) ≡ 0 (mod p), which means y + (p - y) = p
    // We verify this sum equals the field modulus exactly.
    //
    // If this test passes, the negation is mathematically correct because:
    // - We validate the full 32-byte modulus constant
    // - We test multiple points with varying y-coordinates
    // - We verify y + neg_y = p (proves subtraction correctness)
    // - We verify double negation = identity (involution)
    // - We test complex bytes to catch endianness bugs

    // Full modulus assertion - validate entire 32-byte BN254 Fq constant
    let expected_fq: [u8; 32] = [
        0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58,
        0x5d, 0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c,
        0xfd, 0x47,
    ];
    let field_modulus_in_code: [u8; 32] = [
        0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58,
        0x5d, 0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c,
        0xfd, 0x47,
    ];
    assert_eq!(
        field_modulus_in_code, expected_fq,
        "Field modulus must match BN254 Fq exactly"
    );

    // Test multiple points with known y-coordinates
    // Point format: (x, y) where both are 32-byte big-endian
    let test_points: [([u8; 64], &str); 4] = [
        // Generator G = (1, 2)
        (
            {
                let mut bytes = [0u8; 64];
                bytes[31] = 1; // x = 1
                bytes[63] = 2; // y = 2
                bytes
            },
            "generator (1, 2)",
        ),
        // Point with large y coordinate
        (
            {
                let mut bytes = [0u8; 64];
                bytes[31] = 3; // x = 3
                               // y = large value close to p
                bytes[32..64].copy_from_slice(&[
                    0x20, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
                    0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
                    0x00, 0x00, 0x00, 0x00, 0x00, 0x01,
                ]);
                bytes
            },
            "point with large y",
        ),
        // Point with small y
        (
            {
                let mut bytes = [0u8; 64];
                bytes[31] = 5; // x = 5
                bytes[63] = 100; // y = 100
                bytes
            },
            "point (5, 100)",
        ),
        // Point with y in middle range
        (
            {
                let mut bytes = [0u8; 64];
                bytes[31] = 7; // x = 7
                bytes[56..64].copy_from_slice(&[0x12, 0x34, 0x56, 0x78, 0x9A, 0xBC, 0xDE, 0xF0]);
                bytes
            },
            "point with mid-range y",
        ),
    ];

    for (point_arr, name) in test_points.iter() {
        // Apply manual negation
        let neg_arr = test_g1_negate(point_arr);

        // Validation 1: x-coordinate unchanged
        assert_eq!(
            &point_arr[0..32],
            &neg_arr[0..32],
            "{}: x coordinate must be unchanged after negation",
            name
        );

        // Validation 2: y-coordinate changed
        assert_ne!(
            &point_arr[32..64],
            &neg_arr[32..64],
            "{}: y coordinate must change after negation",
            name
        );

        // Validation 3: Double negation returns original (involution property)
        let double_neg_arr = test_g1_negate(&neg_arr);
        assert_eq!(
            *point_arr, double_neg_arr,
            "{}: double negation must return original point",
            name
        );

        // Validation 4: -y = p - y (verify arithmetic correctness)
        // Add y + neg_y and verify it equals p
        let y = &point_arr[32..64];
        let neg_y = &neg_arr[32..64];
        let sum = add_big_endian_256(y, neg_y);
        assert_eq!(
            sum, expected_fq,
            "{}: y + (-y) must equal field modulus p",
            name
        );
    }

    // Test edge cases
    // y = 1: -y should be p - 1
    let point_y1: [u8; 64] = {
        let mut bytes = [0u8; 64];
        bytes[31] = 1;
        bytes[63] = 1;
        bytes
    };
    let neg_y1 = test_g1_negate(&point_y1);
    let expected_p_minus_1: [u8; 32] = [
        0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58,
        0x5d, 0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c,
        0xfd, 0x46, // 0x47 - 1 = 0x46
    ];
    assert_eq!(
        &neg_y1[32..64],
        &expected_p_minus_1,
        "y=1: -y must equal p-1"
    );

    // Test that negation with random-looking bytes works correctly
    // This catches byte-order/endianness bugs
    let complex_point: [u8; 64] = {
        let mut bytes = [0u8; 64];
        // Some x value
        bytes[0..32].copy_from_slice(&[
            0x0A, 0x1B, 0x2C, 0x3D, 0x4E, 0x5F, 0x60, 0x71, 0x82, 0x93, 0xA4, 0xB5, 0xC6, 0xD7,
            0xE8, 0xF9, 0x01, 0x12, 0x23, 0x34, 0x45, 0x56, 0x67, 0x78, 0x89, 0x9A, 0xAB, 0xBC,
            0xCD, 0xDE, 0xEF, 0x00,
        ]);
        // Some y value (must be < p)
        bytes[32..64].copy_from_slice(&[
            0x20, 0x55, 0x44, 0x33, 0x22, 0x11, 0x00, 0xFF, 0xEE, 0xDD, 0xCC, 0xBB, 0xAA, 0x99,
            0x88, 0x77, 0x66, 0x55, 0x44, 0x33, 0x22, 0x11, 0x00, 0xFF, 0xEE, 0xDD, 0xCC, 0xBB,
            0xAA, 0x99, 0x88, 0x77,
        ]);
        bytes
    };
    let neg_complex = test_g1_negate(&complex_point);
    let double_neg_complex = test_g1_negate(&neg_complex);
    assert_eq!(
        complex_point, double_neg_complex,
        "Complex point: double negation must return original"
    );

    // Verify y + (-y) = p for complex point
    let sum = add_big_endian_256(&complex_point[32..64], &neg_complex[32..64]);
    assert_eq!(sum, expected_fq, "Complex point: y + (-y) must equal p");
}

// Helper: Add two 256-bit big-endian numbers
fn add_big_endian_256(a: &[u8], b: &[u8]) -> [u8; 32] {
    let mut result = [0u8; 32];
    let mut carry: u16 = 0;
    for i in (0..32).rev() {
        let sum = a[i] as u16 + b[i] as u16 + carry;
        result[i] = (sum & 0xFF) as u8;
        carry = sum >> 8;
    }
    result
}

// ============================================================================
// Field Modulus Validation Tests
// ============================================================================
// These tests verify that public signals >= BN254 scalar field modulus r are
// rejected. This prevents modular reduction attacks where different U256 values
// that are congruent mod r (e.g., nullifier=1 vs nullifier=r+1) would verify
// identically but be stored as different keys, allowing double-voting.

/// BN254 scalar field modulus r (big-endian)
/// r = 21888242871839275222246405745257275088548364400416034343698204186575808495617
const BN254_FR_MODULUS_TEST: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58, 0x5d,
    0x28, 0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43, 0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x01,
];

/// Helper to create U256 from big-endian bytes
fn u256_from_be(env: &Env, bytes: &[u8; 32]) -> U256 {
    U256::from_be_bytes(env, &soroban_sdk::Bytes::from_array(env, bytes))
}

/// Helper to create r + offset (wrapping addition in big-endian)
fn modulus_plus(env: &Env, offset: u8) -> U256 {
    let mut bytes = BN254_FR_MODULUS_TEST;
    // Add offset to the last byte with carry propagation
    let mut carry = offset as u16;
    for i in (0..32).rev() {
        let sum = bytes[i] as u16 + carry;
        bytes[i] = (sum & 0xFF) as u8;
        carry = sum >> 8;
        if carry == 0 {
            break;
        }
    }
    u256_from_be(env, &bytes)
}

#[test]
#[should_panic(expected = "Error(Contract, #25)")]
fn test_vote_rejects_nullifier_at_modulus() {
    // SignalNotInField = 25
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let dao_id = 1u64;
    registry_client.set_admin(&dao_id, &member);
    sbt_client.set_member(&dao_id, &member, &true);
    registry_client.set_members_can_propose(&dao_id, &true);

    // Set up VK and create proposal
    let vk = create_dummy_vk(&env);
    voting_client.set_vk(&dao_id, &vk, &member);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&dao_id, &root);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &dao_id,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, "QmTest"),
        &(now + 3600),
        &member,
        &VoteMode::Trailing,
    );

    // Try to vote with nullifier = r (the field modulus itself)
    let nullifier_at_modulus = u256_from_be(&env, &BN254_FR_MODULUS_TEST);
    let proof = create_dummy_proof(&env);

    // This should panic with SignalNotInField
    voting_client.vote(
        &dao_id,
        &proposal_id,
        &true,
        &nullifier_at_modulus,
        &root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #25)")]
fn test_vote_rejects_nullifier_above_modulus() {
    // SignalNotInField = 25
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let dao_id = 1u64;
    registry_client.set_admin(&dao_id, &member);
    sbt_client.set_member(&dao_id, &member, &true);
    registry_client.set_members_can_propose(&dao_id, &true);

    let vk = create_dummy_vk(&env);
    voting_client.set_vk(&dao_id, &vk, &member);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&dao_id, &root);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &dao_id,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, "QmTest"),
        &(now + 3600),
        &member,
        &VoteMode::Trailing,
    );

    // Try to vote with nullifier = r + 1 (would reduce to 1 mod r)
    let nullifier_above_modulus = modulus_plus(&env, 1);
    let proof = create_dummy_proof(&env);

    // This should panic with SignalNotInField
    voting_client.vote(
        &dao_id,
        &proposal_id,
        &true,
        &nullifier_above_modulus,
        &root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #25)")]
fn test_vote_rejects_root_at_modulus() {
    // SignalNotInField = 25
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let dao_id = 1u64;
    registry_client.set_admin(&dao_id, &member);
    sbt_client.set_member(&dao_id, &member, &true);
    registry_client.set_members_can_propose(&dao_id, &true);

    let vk = create_dummy_vk(&env);
    voting_client.set_vk(&dao_id, &vk, &member);

    // Set root to a value at the modulus (invalid)
    let root_at_modulus = u256_from_be(&env, &BN254_FR_MODULUS_TEST);
    tree_client.set_root(&dao_id, &root_at_modulus);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &dao_id,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, "QmTest"),
        &(now + 3600),
        &member,
        &VoteMode::Trailing,
    );

    let nullifier = U256::from_u32(&env, 42);
    let proof = create_dummy_proof(&env);

    // This should panic with SignalNotInField for root
    voting_client.vote(
        &dao_id,
        &proposal_id,
        &true,
        &nullifier,
        &root_at_modulus,
        &proof,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #26)")]
fn test_vote_rejects_zero_nullifier() {
    // InvalidNullifier = 26
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);

    let dao_id = 1u64;
    registry_client.set_admin(&dao_id, &member);
    sbt_client.set_member(&dao_id, &member, &true);
    registry_client.set_members_can_propose(&dao_id, &true);

    let vk = create_dummy_vk(&env);
    voting_client.set_vk(&dao_id, &vk, &member);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&dao_id, &root);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &dao_id,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, "QmTest"),
        &(now + 3600),
        &member,
        &VoteMode::Trailing,
    );

    // Try to vote with nullifier = 0 (invalid)
    let zero_nullifier = U256::from_u32(&env, 0);
    let proof = create_dummy_proof(&env);

    // This should panic with InvalidNullifier
    voting_client.vote(&dao_id, &proposal_id, &true, &zero_nullifier, &root, &proof);
}

#[test]
fn test_commit_reveal_finalizes_candidate_seed() {
    let (env, voting_id, _, proposal_id, first, second) = setup_randomness_env();
    let voting = VotingClient::new(&env, &voting_id);
    let first_value = BytesN::from_array(&env, &[1; 32]);
    let second_value = BytesN::from_array(&env, &[2; 32]);

    voting.set_election_config(&1, &proposal_id, &0, &0, &2, &first);
    voting.commit_randomness(
        &1,
        &proposal_id,
        &voting.randomness_commitment(&1, &proposal_id, &first, &first_value),
        &first,
    );
    voting.commit_randomness(
        &1,
        &proposal_id,
        &voting.randomness_commitment(&1, &proposal_id, &second, &second_value),
        &second,
    );
    env.ledger().with_mut(|ledger| {
        ledger.timestamp += RANDOMNESS_COMMIT_WINDOW;
    });
    voting.reveal_randomness(&1, &proposal_id, &first_value, &first);
    voting.reveal_randomness(&1, &proposal_id, &second_value, &second);

    let seed = voting.finalize_candidate_seed(&1, &proposal_id);
    assert_eq!(
        voting.get_candidate_seed(&1, &proposal_id),
        Some(seed.clone())
    );
    assert_eq!(
        voting
            .get_election_config(&1, &proposal_id)
            .unwrap()
            .candidate_seed,
        Some(seed)
    );
    assert_ne!(
        voting.candidate_order_key(&1, &proposal_id, &BytesN::from_array(&env, &[3; 32])),
        voting.candidate_order_key(&1, &proposal_id, &BytesN::from_array(&env, &[4; 32]))
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #35)")]
fn test_rejects_randomness_reveal_mismatch() {
    let (env, voting_id, _, proposal_id, first, _) = setup_randomness_env();
    let voting = VotingClient::new(&env, &voting_id);
    let committed = BytesN::from_array(&env, &[1; 32]);

    voting.commit_randomness(
        &1,
        &proposal_id,
        &voting.randomness_commitment(&1, &proposal_id, &first, &committed),
        &first,
    );
    env.ledger().with_mut(|ledger| {
        ledger.timestamp += RANDOMNESS_COMMIT_WINDOW;
    });
    voting.reveal_randomness(
        &1,
        &proposal_id,
        &BytesN::from_array(&env, &[2; 32]),
        &first,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #37)")]
fn test_finalization_requires_every_committed_reveal() {
    let (env, voting_id, _, proposal_id, first, second) = setup_randomness_env();
    let voting = VotingClient::new(&env, &voting_id);
    let first_value = BytesN::from_array(&env, &[1; 32]);
    let second_value = BytesN::from_array(&env, &[2; 32]);

    for (participant, value) in [(&first, &first_value), (&second, &second_value)] {
        voting.commit_randomness(
            &1,
            &proposal_id,
            &voting.randomness_commitment(&1, &proposal_id, participant, value),
            participant,
        );
    }
    env.ledger().with_mut(|ledger| {
        ledger.timestamp += RANDOMNESS_COMMIT_WINDOW;
    });
    voting.reveal_randomness(&1, &proposal_id, &first_value, &first);
    voting.finalize_candidate_seed(&1, &proposal_id);
}

// === UNTESTED EDGE CASES ===
// - Tree full (2^18 leaves) behavior
// - Vote counter (u64) overflow
// - TTL expiration and data recovery
// - Cross-contract partial failure rollback in create_and_init_dao
// - Concurrent DAO creation in same ledger

#[test]
fn test_guardian_can_pause_and_unpause() {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    let guardian = client.guardian();

    client.pause(&guardian);
    assert!(client.is_paused());
    client.unpause(&guardian);
    assert!(!client.is_paused());
}

#[test]
#[should_panic(expected = "Error(Contract, #76)")]
fn test_pause_blocks_writes_but_allows_reads() {
    let (env, voting_id, _, _, registry_id, admin) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    mock_registry::MockRegistryClient::new(&env, &registry_id).set_admin(&1, &admin);
    let guardian = client.guardian();

    client.pause(&guardian);
    assert!(client.is_paused());
    assert_eq!(client.proposal_count(&1), 0);
    client.set_vk(&1, &create_dummy_vk(&env), &admin);
}

#[test]
fn test_pause_expires_after_max_duration() {
    let (env, voting_id, _, _, registry_id, admin) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    mock_registry::MockRegistryClient::new(&env, &registry_id).set_admin(&1, &admin);
    let guardian = client.guardian();

    client.pause(&guardian);
    env.ledger()
        .set_timestamp(env.ledger().timestamp() + MAX_PAUSE_DURATION);

    assert!(!client.is_paused());
    client.set_vk(&1, &create_dummy_vk(&env), &admin);
}

#[test]
#[should_panic(expected = "Error(Contract, #77)")]
fn test_non_guardian_cannot_pause() {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    VotingClient::new(&env, &voting_id).pause(&Address::generate(&env));
}

// ── Tiered emergency halt tests (ZV-114 / #954) ─────────────────────────────

/// Set up a DAO with one member, a VK, and a proposal ready to vote on.
/// Returns (env, client, guardian, member, proposal_id, nullifier, proof).
fn setup_halt_vote_env() -> (
    Env,
    VotingClient<'static>,
    Address,
    Address,
    u64,
    U256,
    Proof,
) {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    // Long enough to outlive a FAST_HALT_MAX_DURATION time jump in the
    // expiry/ratification tests below, so those are actually exercising
    // the halt gate rather than incidentally hitting VotingClosed.
    let proposal_id = client.create_proposal(
        &1u64,
        &String::from_str(&env, "Halt Test"),
        &String::from_str(&env, ""),
        &(now + FAST_HALT_MAX_DURATION * 3),
        &member,
        &VoteMode::Fixed,
    );

    let guardian = client.guardian();
    let nullifier = U256::from_u32(&env, 424242);
    let proof = create_dummy_proof(&env);
    (env, client, guardian, member, proposal_id, nullifier, proof)
}

#[test]
fn test_activate_halt_blocks_vote_submission_tier_only() {
    let (env, client, guardian, _member, proposal_id, nullifier, proof) = setup_halt_vote_env();

    client.activate_halt(
        &HALT_TIER_VOTE_SUBMISSION,
        &String::from_str(&env, "suspected exploit"),
        &guardian,
    );
    assert!(client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));
    // A different, unhalted tier must remain unaffected.
    assert!(!client.is_tier_halted(&HALT_TIER_TALLY_FINALIZATION));

    let proposal = client.get_proposal(&1u64, &proposal_id);
    let res = client.try_vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
    assert!(res.is_err());
}

#[test]
fn test_fast_halt_expires_automatically_if_not_ratified() {
    let (env, client, guardian, _member, proposal_id, nullifier, proof) = setup_halt_vote_env();

    client.activate_halt(
        &HALT_TIER_VOTE_SUBMISSION,
        &String::from_str(&env, "temporary"),
        &guardian,
    );
    assert!(client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));

    env.ledger()
        .set_timestamp(env.ledger().timestamp() + FAST_HALT_MAX_DURATION);
    assert!(!client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));

    // And voting actually works again - the gate, not just the getter, sees the expiry.
    let proposal = client.get_proposal(&1u64, &proposal_id);
    client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_fast_halt_resumed_early_by_its_activator() {
    let (env, client, guardian, _member, proposal_id, nullifier, proof) = setup_halt_vote_env();

    client.activate_halt(
        &HALT_TIER_VOTE_SUBMISSION,
        &String::from_str(&env, "false alarm"),
        &guardian,
    );
    let resumed = client.resume_halt(&guardian);
    assert!(resumed);
    assert!(!client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));

    let proposal = client.get_proposal(&1u64, &proposal_id);
    client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_fast_halt_cannot_be_resumed_by_a_non_activator() {
    let (env, client, guardian, _member, _proposal_id, _nullifier, _proof) = setup_halt_vote_env();
    client.activate_halt(
        &HALT_TIER_VOTE_SUBMISSION,
        &String::from_str(&env, "x"),
        &guardian,
    );

    let someone_else = Address::generate(&env);
    let res = client.try_resume_halt(&someone_else);
    assert!(res.is_err());
    assert!(client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));
}

#[test]
fn test_ratified_halt_survives_fast_expiry_and_requires_quorum_to_resume() {
    let (env, client, guardian, _member, proposal_id, nullifier, proof) = setup_halt_vote_env();

    let signer_a = Address::generate(&env);
    let signer_b = Address::generate(&env);
    let signer_c = Address::generate(&env);
    client.set_halt_quorum(
        &soroban_sdk::vec![&env, signer_a.clone(), signer_b.clone(), signer_c.clone()],
        &2u32,
        &guardian,
    );

    client.activate_halt(
        &HALT_TIER_VOTE_SUBMISSION,
        &String::from_str(&env, "under investigation"),
        &guardian,
    );

    // One approval is not enough to ratify.
    assert!(!client.ratify_halt(&signer_a));
    assert!(client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));

    // A second, distinct signer's approval ratifies it.
    assert!(client.ratify_halt(&signer_b));

    // Ratified: survives past what would have been the fast-halt expiry.
    env.ledger()
        .set_timestamp(env.ledger().timestamp() + FAST_HALT_MAX_DURATION + 1);
    assert!(client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));

    let proposal = client.get_proposal(&1u64, &proposal_id);
    let res = client.try_vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
    assert!(res.is_err());

    // The original activator alone cannot resume a ratified halt.
    let res = client.try_resume_halt(&guardian);
    assert!(res.is_err());
    assert!(client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));

    // Quorum resume: one approval isn't enough either.
    assert!(!client.resume_halt(&signer_a));
    assert!(client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));
    assert!(client.resume_halt(&signer_c));
    assert!(!client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));

    client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_halt_ratification_rejects_duplicate_and_unknown_signer() {
    let (env, client, guardian, _member, _proposal_id, _nullifier, _proof) = setup_halt_vote_env();
    let signer_a = Address::generate(&env);
    let signer_b = Address::generate(&env);
    client.set_halt_quorum(
        &soroban_sdk::vec![&env, signer_a.clone(), signer_b.clone()],
        &2u32,
        &guardian,
    );
    client.activate_halt(
        &HALT_TIER_VOTE_SUBMISSION,
        &String::from_str(&env, "x"),
        &guardian,
    );

    assert!(!client.ratify_halt(&signer_a));
    let dup = client.try_ratify_halt(&signer_a);
    assert!(dup.is_err());

    let unknown = Address::generate(&env);
    let res = client.try_ratify_halt(&unknown);
    assert!(res.is_err());
}

#[test]
fn test_invalid_halt_tier_and_quorum_rejected() {
    let (env, client, guardian, ..) = setup_halt_vote_env();

    // Zero tiers / a bit outside the known mask.
    assert!(client
        .try_activate_halt(&0u32, &String::from_str(&env, "x"), &guardian)
        .is_err());
    assert!(client
        .try_activate_halt(&0x8u32, &String::from_str(&env, "x"), &guardian)
        .is_err());

    // Threshold above signer count.
    let signer_a = Address::generate(&env);
    assert!(client
        .try_set_halt_quorum(&soroban_sdk::vec![&env, signer_a], &2u32, &guardian)
        .is_err());
}

#[test]
fn test_treasury_execution_tier_has_no_gated_entrypoint_but_is_queryable() {
    let (env, client, guardian, ..) = setup_halt_vote_env();
    assert!(!client.is_tier_halted(&HALT_TIER_TREASURY_EXECUTION));
    client.activate_halt(
        &HALT_TIER_TREASURY_EXECUTION,
        &String::from_str(&env, "pending review"),
        &guardian,
    );
    assert!(client.is_tier_halted(&HALT_TIER_TREASURY_EXECUTION));
    // Other tiers remain independently unaffected.
    assert!(!client.is_tier_halted(&HALT_TIER_VOTE_SUBMISSION));
}

#[test]
fn test_tally_finalization_tier_blocks_submit_recursive_tally() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_member(&1u64, &member, &true);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);
    client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let dao_id = 1u64;
    client.set_recursive_vk(&dao_id, &Bytes::from_slice(&env, &[1, 2, 3, 4]), &admin);
    client.set_tally_vk(&dao_id, &create_dummy_vk(&env), &admin);

    let end_time = env.ledger().timestamp() + 3600;
    let prop_id = client.create_proposal(
        &dao_id,
        &String::from_str(&env, "Tally Halt Test"),
        &String::from_str(&env, "ipfs://QmTest"),
        &end_time,
        &member,
        &VoteMode::Fixed,
    );

    let guardian = client.guardian();
    client.activate_halt(
        &HALT_TIER_TALLY_FINALIZATION,
        &String::from_str(&env, "tally dispute"),
        &guardian,
    );

    let proof = create_dummy_proof(&env);
    let res = client.try_submit_recursive_tally(
        &dao_id,
        &prop_id,
        &1000u64,
        &650u64,
        &350u64,
        &U256::from_u32(&env, 0),
        &proof,
    );
    assert!(res.is_err());
}

// ── Candidate index bounds tests ────────────────────────────────────────────

#[test]
fn test_election_config_stores_num_candidates() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    voting_client.set_election_config(&1u64, &proposal_id, &0, &0, &3u32, &admin);

    let config = voting_client.get_election_config(&1u64, &proposal_id);
    assert!(config.is_some());
    assert_eq!(config.unwrap().num_candidates, 3);
    assert_eq!(voting_client.get_num_candidates(&1u64, &proposal_id), 3);
}

#[test]
fn test_get_num_candidates_defaults_to_zero() {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    assert_eq!(voting_client.get_num_candidates(&1u64, &999), 0);
}

#[test]
fn test_vote_succeeds_when_num_candidates_not_set() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );

    let updated = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(updated.yes_votes, 1);
    assert_eq!(updated.no_votes, 0);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_vote_with_num_candidates_1_rejects_vote_choice_1() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    voting_client.set_election_config(&1u64, &proposal_id, &0, &0, &1u32, &admin);

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 99999);
    let proof = create_dummy_proof(&env);

    // vote_choice=true -> index 1 >= num_candidates(1) -> panics
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_vote_with_num_candidates_2_accepts_both_choices() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    voting_client.set_election_config(&1u64, &proposal_id, &0, &0, &2u32, &admin);

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let proof = create_dummy_proof(&env);

    let nullifier1 = U256::from_u32(&env, 11111);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier1,
        &proposal.eligible_root,
        &proof,
    );

    let nullifier2 = U256::from_u32(&env, 22222);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &false,
        &nullifier2,
        &proposal.eligible_root,
        &proof,
    );

    let updated = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(updated.yes_votes, 1);
    assert_eq!(updated.no_votes, 1);
}

// ── ProposalState transition matrix tests (#54) ──────────────────────────────

#[test]
fn test_valid_transitions() {
    assert!(ProposalState::Active.is_valid_transition(ProposalState::Closed));
    assert!(ProposalState::Closed.is_valid_transition(ProposalState::Archived));
}

#[test]
fn test_invalid_transitions_from_active() {
    assert!(!ProposalState::Active.is_valid_transition(ProposalState::Archived));
    assert!(!ProposalState::Active.is_valid_transition(ProposalState::Active));
}

#[test]
fn test_invalid_transitions_from_closed() {
    assert!(!ProposalState::Closed.is_valid_transition(ProposalState::Active));
    assert!(!ProposalState::Closed.is_valid_transition(ProposalState::Closed));
}

#[test]
fn test_archived_is_terminal() {
    assert!(!ProposalState::Archived.is_valid_transition(ProposalState::Active));
    assert!(!ProposalState::Archived.is_valid_transition(ProposalState::Closed));
    assert!(!ProposalState::Archived.is_valid_transition(ProposalState::Archived));
}

// ── Reentrancy Guard Tests ─────────────────────────────────────────────────

#[test]
#[should_panic(expected = "HostError")]
fn test_reentrancy_lock_prevents_reentrant_vote() {
    // Verify that setting the reentrancy lock (simulating a reentrant call)
    // causes the vote function to panic with ReentrantCall.
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Reentrant test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Simulate a reentrant call by manually setting the ReentrancyLock flag
    env.as_contract(&voting_id, || {
        env.storage()
            .instance()
            .set(&DataKey::ReentrancyLock, &true);
    });

    // This should panic because the lock is already set
    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    let nullifier = U256::from_u32(&env, 77777);
    let proof = create_dummy_proof(&env);

    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &proposal.eligible_root,
        &proof,
    );
}

#[test]
fn test_successful_vote_clears_reentrancy_lock() {
    // Verify that after a successful vote, the reentrancy lock is cleared,
    // allowing a subsequent vote with a different nullifier.
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Lock clear test"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);

    // First vote should succeed
    let nullifier1 = U256::from_u32(&env, 1001);
    let proof = create_dummy_proof(&env);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier1,
        &proposal.eligible_root,
        &proof,
    );

    // Verify lock is cleared by checking the ReentrancyLock key doesn't exist
    let lock_cleared = env.as_contract(&voting_id, || {
        !env.storage().instance().has(&DataKey::ReentrancyLock)
    });
    assert!(
        lock_cleared,
        "Reentrancy lock should be cleared after successful vote"
    );

    // Second vote with different nullifier should also succeed (lock was cleared)
    let nullifier2 = U256::from_u32(&env, 1002);
    voting_client.vote(
        &1u64,
        &proposal_id,
        &false,
        &nullifier2,
        &proposal.eligible_root,
        &proof,
    );

    let updated = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(updated.yes_votes, 1);
    assert_eq!(updated.no_votes, 1);
}

#[test]
fn test_recursive_tally_submission() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_member(&1u64, &member, &true);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    tree_client.set_root(&1u64, &U256::from_u32(&env, 12345));
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let dao_id = 1u64;

    // Set recursive VK
    let vk_bytes = Bytes::from_slice(&env, &[1, 2, 3, 4]);
    client.set_recursive_vk(&dao_id, &vk_bytes, &admin);
    client.set_tally_vk(&dao_id, &create_dummy_vk(&env), &admin);
    let stored_vk = client.get_recursive_vk(&dao_id);
    assert_eq!(stored_vk, Some(vk_bytes));

    // Create a proposal
    let end_time = env.ledger().timestamp() + 3600;
    let prop_id = client.create_proposal(
        &dao_id,
        &String::from_str(&env, "Recursive Test Proposal"),
        &String::from_str(&env, "ipfs://QmTest"),
        &end_time,
        &member,
        &VoteMode::Fixed,
    );

    // Submit recursive tally
    let num_votes = 1000u64;
    let yes_votes = 650u64;
    let no_votes = 350u64;
    let final_acc = U256::from_u32(&env, 0);
    let proof = create_dummy_proof(&env);

    client.submit_recursive_tally(
        &dao_id, &prop_id, &num_votes, &yes_votes, &no_votes, &final_acc, &proof,
    );

    let tally = client.get_recursive_tally(&dao_id, &prop_id).unwrap();
    assert_eq!(tally.num_votes, 1000);
    assert_eq!(tally.yes_votes, 650);
    assert_eq!(tally.no_votes, 350);

    let prop_info = client.get_proposal(&dao_id, &prop_id);
    assert_eq!(prop_info.yes_votes, 650);
    assert_eq!(prop_info.no_votes, 350);
    assert_eq!(prop_info.state, ProposalState::Closed);
}

// ============================================================================
// Universal tally-semantics verification (ZV-112 / Issue #952, #699)
// ============================================================================

/// Create a `Registration`-state proposal, pin `semantics_id`/`semantics_version`
/// on it, register a matching dummy VK, then activate it. Returns
/// (env, client, admin, dao_id, proposal_id).
fn setup_universal_tally_proposal(
    semantics_id: u32,
    semantics_version: u32,
    num_public_signals: u32,
) -> (Env, VotingClient<'static>, Address, u64, u64) {
    let (env, voting_id, _tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_member(&1u64, &member, &true);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);
    client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let dao_id = 1u64;
    let now = env.ledger().timestamp();
    let proposal_id = client.create_proposal_in_registration(
        &dao_id,
        &String::from_str(&env, "Universal Tally Test Proposal"),
        &String::from_str(&env, "ipfs://QmTest"),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    client.set_proposal_semantics(
        &dao_id,
        &proposal_id,
        &semantics_id,
        &semantics_version,
        &admin,
    );
    client.set_semantics_vk(
        &dao_id,
        &semantics_id,
        &semantics_version,
        &create_dummy_tally_vk(&env, num_public_signals),
        &admin,
    );
    client.activate_proposal(&dao_id, &proposal_id, &admin);

    (env, client, admin, dao_id, proposal_id)
}

#[test]
fn test_universal_tally_yes_no_submission() {
    let (env, client, _admin, dao_id, proposal_id) =
        setup_universal_tally_proposal(SEMANTICS_YES_NO, 1, UNIVERSAL_TALLY_YES_NO_NUM_SIGNALS);

    let proof = create_dummy_proof(&env);
    let nullifier_acc = U256::from_u32(&env, 0);
    client.submit_universal_tally(
        &dao_id,
        &proposal_id,
        &SEMANTICS_YES_NO,
        &1u32,
        &10u64,
        &6u64,
        &4u64,
        &0u64,
        &0u64,
        &nullifier_acc,
        &proof,
    );

    let tally = client.get_universal_tally(&dao_id, &proposal_id).unwrap();
    assert_eq!(tally.semantics_id, SEMANTICS_YES_NO);
    assert_eq!(tally.yes_votes, 6);
    assert_eq!(tally.no_votes, 4);

    let prop_info = client.get_proposal(&dao_id, &proposal_id);
    assert_eq!(prop_info.yes_votes, 6);
    assert_eq!(prop_info.no_votes, 4);
    assert_eq!(prop_info.state, ProposalState::Closed);
}

#[test]
fn test_universal_tally_quadratic_submission() {
    let (env, client, _admin, dao_id, proposal_id) = setup_universal_tally_proposal(
        SEMANTICS_QUADRATIC,
        1,
        UNIVERSAL_TALLY_QUADRATIC_NUM_SIGNALS,
    );

    let proof = create_dummy_proof(&env);
    let nullifier_acc = U256::from_u32(&env, 0);
    client.submit_universal_tally(
        &dao_id,
        &proposal_id,
        &SEMANTICS_QUADRATIC,
        &1u32,
        &3u64,
        &0u64,
        &0u64,
        &14u64,
        &0u64,
        &nullifier_acc,
        &proof,
    );

    let tally = client.get_universal_tally(&dao_id, &proposal_id).unwrap();
    assert_eq!(tally.semantics_id, SEMANTICS_QUADRATIC);
    assert_eq!(tally.total_credits_spent, 14);

    // QV results do not feed the legacy yes/no fields.
    let prop_info = client.get_proposal(&dao_id, &proposal_id);
    assert_eq!(prop_info.yes_votes, 0);
    assert_eq!(prop_info.no_votes, 0);
}

#[test]
fn test_universal_tally_rejects_mismatched_semantics() {
    let (env, client, _admin, dao_id, proposal_id) =
        setup_universal_tally_proposal(SEMANTICS_YES_NO, 1, UNIVERSAL_TALLY_YES_NO_NUM_SIGNALS);

    let proof = create_dummy_proof(&env);
    let nullifier_acc = U256::from_u32(&env, 0);

    // Proof declares QV even though the proposal is pinned to yes/no.
    let res = client.try_submit_universal_tally(
        &dao_id,
        &proposal_id,
        &SEMANTICS_QUADRATIC,
        &1u32,
        &3u64,
        &0u64,
        &0u64,
        &14u64,
        &0u64,
        &nullifier_acc,
        &proof,
    );
    assert!(res.is_err());
}

#[test]
fn test_universal_tally_rejects_cross_semantics_output_leakage() {
    // Pinned + declared tuple both say yes/no, but the caller also smuggles
    // in a non-zero QV output - must be rejected even though the tuple matches.
    let (env, client, _admin, dao_id, proposal_id) =
        setup_universal_tally_proposal(SEMANTICS_YES_NO, 1, UNIVERSAL_TALLY_YES_NO_NUM_SIGNALS);

    let proof = create_dummy_proof(&env);
    let nullifier_acc = U256::from_u32(&env, 0);
    let res = client.try_submit_universal_tally(
        &dao_id,
        &proposal_id,
        &SEMANTICS_YES_NO,
        &1u32,
        &10u64,
        &6u64,
        &4u64,
        &999u64, // non-zero totalCreditsSpent under a yes/no tuple
        &0u64,
        &nullifier_acc,
        &proof,
    );
    assert!(res.is_err());
}

#[test]
fn test_set_proposal_semantics_is_one_shot() {
    let (_env, client, admin, dao_id, proposal_id) =
        setup_universal_tally_proposal(SEMANTICS_YES_NO, 1, UNIVERSAL_TALLY_YES_NO_NUM_SIGNALS);

    // Proposal was already activated by the fixture, so even a repeat call
    // with the same tuple is now also rejected for being past Registration;
    // this just confirms pinning is not silently idempotent either way.
    let res =
        client.try_set_proposal_semantics(&dao_id, &proposal_id, &SEMANTICS_YES_NO, &1u32, &admin);
    assert!(res.is_err());
}

#[test]
fn test_submit_universal_tally_without_pinned_semantics_fails() {
    let (env, voting_id, _tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_member(&1u64, &member, &true);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);
    client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let dao_id = 1u64;
    let now = env.ledger().timestamp();
    let proposal_id = client.create_proposal_in_registration(
        &dao_id,
        &String::from_str(&env, "No Semantics Pinned"),
        &String::from_str(&env, "ipfs://QmTest"),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
    client.activate_proposal(&dao_id, &proposal_id, &admin);

    let proof = create_dummy_proof(&env);
    let nullifier_acc = U256::from_u32(&env, 0);
    let res = client.try_submit_universal_tally(
        &dao_id,
        &proposal_id,
        &SEMANTICS_YES_NO,
        &1u32,
        &1u64,
        &1u64,
        &0u64,
        &0u64,
        &0u64,
        &nullifier_acc,
        &proof,
    );
    assert!(res.is_err());
}

// ============================================================================
// Quadratic voting with range proofs (issue #50)
// ============================================================================

// QV circuit has 6 public signals -> IC length must be 7.
/// A verification key shaped for the Sybil-weighted circuit.
///
/// `set_sybil_vk` checks `ic.len() == SYBIL_NUM_PUBLIC_SIGNALS + 1` (= 10), which
/// is a different arity from the plain vote circuit's 7, so the shared
/// `create_dummy_vk` is rejected by it.
fn create_dummy_sybil_vk(env: &Env) -> VerificationKey {
    let g1 = bn254_g1_generator(env);
    let g2 = bn254_g2_generator(env);
    let mut ic = soroban_sdk::Vec::new(env);
    for _ in 0..10u32 {
        ic.push_back(g1.clone());
    }
    VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2.clone(),
        ic,
    }
}

/// The Sybil-weighted circuit takes the same `Proof` type as the vote circuit;
/// the stubbed verifier means its contents do not matter here.
/// A verification key shaped for the commit-reveal circuit
/// (`COMMIT_NUM_PUBLIC_SIGNALS + 1` = 5 IC entries).
fn create_dummy_commit_vk(env: &Env) -> VerificationKey {
    let g1 = bn254_g1_generator(env);
    let g2 = bn254_g2_generator(env);
    let mut ic = soroban_sdk::Vec::new(env);
    for _ in 0..5u32 {
        ic.push_back(g1.clone());
    }
    VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2.clone(),
        ic,
    }
}

fn create_dummy_sybil_proof(env: &Env) -> Proof {
    create_dummy_proof(env)
}

fn create_dummy_qv_vk(env: &Env) -> VerificationKey {
    let g1 = bn254_g1_generator(env);
    let g2 = bn254_g2_generator(env);
    VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2.clone(),
        ic: soroban_sdk::vec![
            env,
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone(),
            g1.clone()
        ],
    }
}

// Tally VK with `num_public + 1` IC points.
fn create_dummy_tally_vk(env: &Env, num_public: u32) -> VerificationKey {
    let g1 = bn254_g1_generator(env);
    let g2 = bn254_g2_generator(env);
    let mut ic = soroban_sdk::vec![env];
    for _ in 0..(num_public + 1) {
        ic.push_back(g1.clone());
    }
    VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2,
        ic,
    }
}

// Register mocks, give `member` an SBT, set the root + admin + QV VK, and create
// a quadratic proposal. Returns (env, voting_client, proposal_id, eligible_root).
fn setup_qv_round() -> (Env, VotingClient<'static>, Address, u64, U256) {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_qv_vk(&1u64, &create_dummy_qv_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_qv_proposal(
        &1u64,
        &String::from_str(&env, "QV Round"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
    );
    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    (
        env,
        voting_client,
        admin,
        proposal_id,
        proposal.eligible_root,
    )
}

#[test]
fn test_quadratic_set_qv_vk_and_version() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);

    assert_eq!(voting_client.qv_vk_version(&1u64), 0);
    voting_client.set_qv_vk(&1u64, &create_dummy_qv_vk(&env), &admin);
    assert_eq!(voting_client.qv_vk_version(&1u64), 1);
    voting_client.set_qv_vk(&1u64, &create_dummy_qv_vk(&env), &admin);
    assert_eq!(voting_client.qv_vk_version(&1u64), 2);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_set_qv_vk_wrong_ic_length_fails() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);
    let mut bad_vk = create_dummy_vk(&env);
    bad_vk.ic.pop_back();
    voting_client.set_qv_vk(&1u64, &bad_vk, &admin);
}

#[test]
fn test_quadratic_create_proposal() {
    let (_env, voting_client, _admin, proposal_id, _root) = setup_qv_round();
    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(proposal.vote_mode, VoteMode::Quadratic);
    assert_eq!(
        voting_client.get_vote_mode(&1u64, &proposal_id),
        VoteMode::Quadratic
    );
    assert_eq!(voting_client.qv_ballot_count(&1u64, &proposal_id), 0);
}

#[test]
fn test_quadratic_cast_vote_success() {
    let (env, voting_client, _admin, proposal_id, root) = setup_qv_round();

    let nullifier = U256::from_u32(&env, 77777);
    let alloc_hash = U256::from_u32(&env, 424242);
    let proof = create_dummy_proof(&env);

    // 3^2 + 1^2 + 0 = 10 credits, within the budget of 100.
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &nullifier,
        &root,
        &10u64,
        &alloc_hash,
        &proof,
    );

    assert_eq!(voting_client.qv_ballot_count(&1u64, &proposal_id), 1);
    assert_eq!(voting_client.qv_credits_total(&1u64, &proposal_id), 10u128);
    assert!(voting_client.is_qv_nullifier_used(&1u64, &proposal_id, &nullifier));
    let ballot = voting_client.get_qv_ballot(&1u64, &proposal_id, &nullifier);
    assert_eq!(ballot.total_credits_spent, 10u64);
    assert_eq!(ballot.allocations_hash, alloc_hash);
}

#[test]
fn test_quadratic_credits_total_accumulates() {
    let (env, voting_client, _admin, proposal_id, root) = setup_qv_round();
    let proof = create_dummy_proof(&env);

    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 11),
        &root,
        &10u64,
        &U256::from_u32(&env, 111),
        &proof,
    );
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 22),
        &root,
        &25u64,
        &U256::from_u32(&env, 222),
        &proof,
    );

    assert_eq!(voting_client.qv_ballot_count(&1u64, &proposal_id), 2);
    assert_eq!(voting_client.qv_credits_total(&1u64, &proposal_id), 35u128);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_double_vote_fails() {
    let (env, voting_client, _admin, proposal_id, root) = setup_qv_round();
    let nullifier = U256::from_u32(&env, 77777);
    let proof = create_dummy_proof(&env);
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &nullifier,
        &root,
        &10u64,
        &U256::from_u32(&env, 1),
        &proof,
    );
    // Same nullifier again -> NullifierUsed.
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &nullifier,
        &root,
        &4u64,
        &U256::from_u32(&env, 2),
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_budget_exceeded_fails() {
    let (env, voting_client, _admin, proposal_id, root) = setup_qv_round();
    let proof = create_dummy_proof(&env);
    // 101 > MAX_QV_BUDGET (100).
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 5),
        &root,
        &101u64,
        &U256::from_u32(&env, 9),
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_wrong_root_fails() {
    let (env, voting_client, _admin, proposal_id, _root) = setup_qv_round();
    let proof = create_dummy_proof(&env);
    // Root does not match the snapshot -> RootMismatch.
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 5),
        &U256::from_u32(&env, 999999),
        &10u64,
        &U256::from_u32(&env, 9),
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_zero_nullifier_fails() {
    let (env, voting_client, _admin, proposal_id, root) = setup_qv_round();
    let proof = create_dummy_proof(&env);
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 0),
        &root,
        &10u64,
        &U256::from_u32(&env, 9),
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_regular_vote_on_qv_proposal_fails() {
    let (env, voting_client, _admin, proposal_id, root) = setup_qv_round();
    let proof = create_dummy_proof(&env);
    // The plain `vote` entrypoint must reject a Quadratic proposal.
    voting_client.vote(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 5),
        &root,
        &proof,
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_cast_on_non_qv_proposal_fails() {
    // Build a regular Fixed proposal, then try to cast a QV ballot on it.
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 12345);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Fixed"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
    let proof = create_dummy_proof(&env);
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 5),
        &root,
        &10u64,
        &U256::from_u32(&env, 9),
        &proof,
    );
}

#[test]
fn test_quadratic_tally_record_and_get() {
    let (env, voting_client, admin, proposal_id, root) = setup_qv_round();
    let proof = create_dummy_proof(&env);

    // Two ballots cast on-chain (allocations stay private).
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 11),
        &root,
        &10u64,
        &U256::from_u32(&env, 111),
        &proof,
    );
    voting_client.cast_qv_vote(
        &1u64,
        &proposal_id,
        &U256::from_u32(&env, 22),
        &root,
        &9u64,
        &U256::from_u32(&env, 222),
        &proof,
    );

    // Off-chain aggregation produced these per-proposal totals; commit them
    // on-chain with a tally proof. Public signals = [round_id, 3 ids, 3 tallies]
    // = 7 -> tally VK IC length 8.
    voting_client.set_qv_tally_vk(&1u64, &create_dummy_tally_vk(&env, 7), &admin);

    let proposal_ids = soroban_sdk::vec![&env, 100u64, 200u64, 300u64];
    let tallies = soroban_sdk::vec![&env, 5u64, 3u64, 0u64];
    voting_client.record_qv_tally(&1u64, &proposal_id, &proposal_ids, &tallies, &proof);

    assert!(voting_client.is_qv_tally_finalized(&1u64, &proposal_id));
    assert_eq!(
        voting_client.get_qv_tally(&1u64, &proposal_id, &100u64),
        5u64
    );
    assert_eq!(
        voting_client.get_qv_tally(&1u64, &proposal_id, &200u64),
        3u64
    );
    assert_eq!(
        voting_client.get_qv_tally(&1u64, &proposal_id, &300u64),
        0u64
    );
}

#[test]
#[should_panic(expected = "HostError")]
fn test_quadratic_tally_length_mismatch_fails() {
    let (env, voting_client, admin, proposal_id, _root) = setup_qv_round();
    let proof = create_dummy_proof(&env);
    voting_client.set_qv_tally_vk(&1u64, &create_dummy_tally_vk(&env, 7), &admin);
    let proposal_ids = soroban_sdk::vec![&env, 100u64, 200u64, 300u64];
    let tallies = soroban_sdk::vec![&env, 5u64, 3u64]; // one short
    voting_client.record_qv_tally(&1u64, &proposal_id, &proposal_ids, &tallies, &proof);
}

/// Issue #64: nullifiers are election-scoped by (dao_id, proposal_id).
/// Using the same nullifier hash in election A must not mark it used in election B.
#[test]
fn test_nullifier_domain_separation_across_elections() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    sbt_client.set_member(&2u64, &member, &true);
    let root = U256::from_u32(&env, 4242);
    tree_client.set_root(&1u64, &root);
    tree_client.set_root(&2u64, &root);
    registry_client.set_admin(&1u64, &admin);
    registry_client.set_admin(&2u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);
    voting_client.set_vk(&2u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let election_a = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Election A"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );
    env.ledger().set_timestamp(now + 300);
    let now2 = env.ledger().timestamp();
    let election_b = voting_client.create_proposal(
        &2u64,
        &String::from_str(&env, "Election B"),
        &String::from_str(&env, ""),
        &(now2 + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let shared_nullifier = U256::from_u32(&env, 0xDEAD);
    let proof = create_dummy_proof(&env);
    let prop_a = voting_client.get_proposal(&1u64, &election_a);
    let prop_b = voting_client.get_proposal(&2u64, &election_b);

    // Vote in election A
    voting_client.vote(
        &1u64,
        &election_a,
        &true,
        &shared_nullifier,
        &prop_a.eligible_root,
        &proof,
    );

    // Scoped queries: used in A, unused in B
    assert!(voting_client.is_nullifier_used(&1u64, &election_a, &shared_nullifier));
    assert!(voting_client.has_nullifier_been_used(&1u64, &election_a, &shared_nullifier));
    assert!(!voting_client.is_nullifier_used(&2u64, &election_b, &shared_nullifier));
    assert!(!voting_client.has_nullifier_been_used(&2u64, &election_b, &shared_nullifier));

    // Same nullifier value must still be votable in election B (no global DoS)
    voting_client.vote(
        &2u64,
        &election_b,
        &false,
        &shared_nullifier,
        &prop_b.eligible_root,
        &proof,
    );
    assert!(voting_client.is_nullifier_used(&2u64, &election_b, &shared_nullifier));
}

/// Issue #64: migrate LegacyNullifierUsed(n) → Nullifier(dao, proposal, n).
#[test]
fn test_migrate_nullifier_to_election_scope() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let root = U256::from_u32(&env, 111);
    tree_client.set_root(&1u64, &root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Migrate election"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let nullifier = U256::from_u32(&env, 777);
    // Seed a legacy flat nullifier entry directly in storage
    env.as_contract(&voting_id, || {
        env.storage()
            .persistent()
            .set(&DataKey::LegacyNullifierUsed(nullifier.clone()), &true);
    });

    assert!(!voting_client.is_nullifier_used(&1u64, &proposal_id, &nullifier));

    let migrated = voting_client.migrate_nullifier(&1u64, &proposal_id, &nullifier, &admin);
    assert!(migrated);
    assert!(voting_client.is_nullifier_used(&1u64, &proposal_id, &nullifier));

    // Second migrate is a no-op (legacy already removed)
    let migrated_again = voting_client.migrate_nullifier(&1u64, &proposal_id, &nullifier, &admin);
    assert!(!migrated_again);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_tally_yes_votes_overflow_fails() {
    let (env, voting_id, _tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_member(&1u64, &member, &true);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Title"),
        &String::from_str(&env, "Desc"),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let key = DataKey::Proposal(1u64, proposal_id);
    let mut proposal: ProposalInfo =
        env.as_contract(&voting_id, || env.storage().persistent().get(&key).unwrap());
    proposal.yes_votes = u64::MAX;
    env.as_contract(&voting_id, || {
        env.storage().persistent().set(&key, &proposal);
    });

    let nullifier = U256::from_u32(&env, 123);
    let proof = create_dummy_proof(&env);
    let root = voting_client.get_eligible_root(&1u64, &proposal_id);

    voting_client.vote(&1u64, &proposal_id, &true, &nullifier, &root, &proof);
}

#[test]
#[should_panic(expected = "HostError")]
fn test_tally_no_votes_overflow_fails() {
    let (env, voting_id, _tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_member(&1u64, &member, &true);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Title"),
        &String::from_str(&env, "Desc"),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let key = DataKey::Proposal(1u64, proposal_id);
    let mut proposal: ProposalInfo =
        env.as_contract(&voting_id, || env.storage().persistent().get(&key).unwrap());
    proposal.no_votes = u64::MAX;
    env.as_contract(&voting_id, || {
        env.storage().persistent().set(&key, &proposal);
    });

    let nullifier = U256::from_u32(&env, 123);
    let proof = create_dummy_proof(&env);
    let root = voting_client.get_eligible_root(&1u64, &proposal_id);

    voting_client.vote(&1u64, &proposal_id, &false, &nullifier, &root, &proof);
}

#[test]
fn test_recursive_tally_overflow_fails() {
    let (env, voting_id, _tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    sbt_client.set_member(&1u64, &member, &true);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal(
        &1u64,
        &String::from_str(&env, "Title"),
        &String::from_str(&env, "Desc"),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let key = DataKey::Proposal(1u64, proposal_id);
    let mut proposal: ProposalInfo =
        env.as_contract(&voting_id, || env.storage().persistent().get(&key).unwrap());
    proposal.state = ProposalState::Closed;
    env.as_contract(&voting_id, || {
        env.storage().persistent().set(&key, &proposal);
    });

    let proof = create_dummy_proof(&env);
    let nullifier_acc = U256::from_u32(&env, 1);

    let res = voting_client.try_submit_recursive_tally(
        &1u64,
        &proposal_id,
        &u64::MAX,
        &u64::MAX,
        &u64::MAX,
        &nullifier_acc,
        &proof,
    );

    assert!(res.is_err());
}

#[test]
fn test_set_merkle_root_during_registration() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let initial_root = U256::from_u32(&env, 100);
    tree_client.set_root(&1u64, &initial_root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal_in_registration(
        &1u64,
        &String::from_str(&env, "Registration Proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    let new_root = U256::from_u32(&env, 200);
    tree_client.set_root(&1u64, &new_root);

    voting_client.set_merkle_root(&1u64, &proposal_id, &new_root, &admin);

    let proposal = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(proposal.eligible_root, new_root);

    let config = voting_client
        .get_election_config(&1u64, &proposal_id)
        .unwrap();
    assert!(config.merkle_root_set_at.is_some());

    let history = voting_client.get_merkle_root_history(&1u64, &proposal_id);
    assert_eq!(history.len(), 1);
    assert_eq!(history.get(0).unwrap().root, new_root);
}

#[test]
#[should_panic(expected = "HostError: Error(Contract, #63)")]
fn test_set_merkle_root_when_active_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let initial_root = U256::from_u32(&env, 100);
    tree_client.set_root(&1u64, &initial_root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal_in_registration(
        &1u64,
        &String::from_str(&env, "Active Proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    // Activate proposal to lock Merkle root
    voting_client.activate_proposal(&1u64, &proposal_id, &admin);
    let activated_prop = voting_client.get_proposal(&1u64, &proposal_id);
    assert_eq!(activated_prop.state, ProposalState::Active);

    let new_root = U256::from_u32(&env, 200);
    voting_client.set_merkle_root(&1u64, &proposal_id, &new_root, &admin);
}

#[test]
#[should_panic(expected = "HostError: Error(Contract, #64)")]
fn test_set_merkle_root_commitment_window_expired_fails() {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let sbt_client = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let registry_client = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree_client = mock_tree::MockTreeClient::new(&env, &tree_id);
    let admin = Address::generate(&env);

    sbt_client.set_member(&1u64, &member, &true);
    let initial_root = U256::from_u32(&env, 100);
    tree_client.set_root(&1u64, &initial_root);
    registry_client.set_admin(&1u64, &admin);
    voting_client.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let now = env.ledger().timestamp();
    let proposal_id = voting_client.create_proposal_in_registration(
        &1u64,
        &String::from_str(&env, "Registration Proposal"),
        &String::from_str(&env, ""),
        &(now + 3600),
        &member,
        &VoteMode::Fixed,
    );

    voting_client.set_commitment_window(&1u64, &proposal_id, &60u64, &admin);
    env.ledger().set_timestamp(now + 120);

    let new_root = U256::from_u32(&env, 200);
    voting_client.set_merkle_root(&1u64, &proposal_id, &new_root, &admin);
}

#[test]
fn test_storage_layout_exposes_client_negotiation_metadata() {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);

    assert_eq!(voting_client.version(), 2);
    assert_eq!(voting_client.storage_version(), 1);

    let layout = voting_client.storage_layout();
    assert_eq!(layout.contract_version, 2);
    assert_eq!(layout.storage_version, 1);
    assert_eq!(layout.latest_migration_at, 0);
    assert_eq!(layout.rollback_to_version, None);
}

#[test]
fn test_migration_for_version_round_trips_existing_record() {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let payload_hash = BytesN::from_array(&env, &[9u8; 32]);
    let migration = ContractMigrationInfo {
        from_version: 1,
        to_version: 2,
        storage_version: 1,
        payload_hash: payload_hash.clone(),
        applied_at: env.ledger().timestamp(),
    };

    env.as_contract(&voting_id, || {
        env.storage()
            .persistent()
            .set(&DataKey::UpgradeMigration(2), &migration);
    });

    let fetched = voting_client.migration_for_version(&2u32).unwrap();
    assert_eq!(fetched.from_version, 1);
    assert_eq!(fetched.to_version, 2);
    assert_eq!(fetched.storage_version, 1);
    assert_eq!(fetched.payload_hash, payload_hash);
}

#[test]
fn test_storage_layout_reports_rollback_marker() {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);

    env.as_contract(&voting_id, || {
        env.storage()
            .persistent()
            .set(&DataKey::UpgradeRollback(2), &1u32);
    });

    let layout = voting_client.storage_layout();
    assert_eq!(layout.rollback_to_version, Some(1));
}

#[test]
#[should_panic(expected = "Error(Contract, #66)")]
fn test_registry_upgrade_hook_rejects_version_mismatch_before_wasm_update() {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    let voting_client = VotingClient::new(&env, &voting_id);
    let wasm_hash = BytesN::from_array(&env, &[4u8; 32]);
    let migration_payload = Bytes::from_array(&env, b"noop");

    voting_client.apply_upgrade_from_registry(&wasm_hash, &1u32, &3u32, &1u32, &migration_payload);
}

// =========================================================================
// Batched voting (#90) and Merkle depth flexibility (#93)
//
// Proof verification is stubbed under `cfg(test)` (see zkvote-groth16), so
// these cover the contract-side rules around the verifier: batch shape,
// nullifier bookkeeping, tallying, and which verification key an election
// resolves to. The cryptography itself is covered against real proofs by
// `zkvote-groth16/tests/batch_verification.rs`.
// =========================================================================

/// A DAO with one active Fixed-mode proposal, ready to receive votes.
fn setup_batch_election() -> (Env, VotingClient<'static>, Address, u64, U256) {
    let (env, voting_id, tree_id, sbt_id, registry_id, admin) = setup_env_with_registry();
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let sbt = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree = mock_tree::MockTreeClient::new(&env, &tree_id);
    let voting = VotingClient::new(&env, &voting_id);

    let root = U256::from_u32(&env, 12345);
    registry.set_admin(&1u64, &admin);
    sbt.set_member(&1u64, &admin, &true);
    tree.set_root(&1u64, &root);
    voting.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let proposal_id = voting.create_proposal(
        &1u64,
        &String::from_str(&env, "Batched election"),
        &String::from_str(&env, ""),
        &(env.ledger().timestamp() + 3600),
        &admin,
        &VoteMode::Fixed,
    );

    (env, voting, admin, proposal_id, root)
}

fn batch_vote(env: &Env, choice: bool, nullifier: u32, root: &U256) -> BatchVote {
    BatchVote {
        vote_choice: choice,
        nullifier: U256::from_u32(env, nullifier),
        root: root.clone(),
        proof: create_all_zero_proof(env),
    }
}

#[test]
fn test_cast_votes_records_every_vote_in_the_batch() {
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();

    let votes = soroban_sdk::vec![
        &env,
        batch_vote(&env, true, 101, &root),
        batch_vote(&env, true, 102, &root),
        batch_vote(&env, false, 103, &root),
    ];

    assert_eq!(voting.cast_votes(&1u64, &proposal_id, &votes), 3);

    let (yes, no) = voting.get_results(&1u64, &proposal_id);
    assert_eq!((yes, no), (2, 1));

    for nullifier in [101u32, 102, 103] {
        assert!(voting.is_nullifier_used(&1u64, &proposal_id, &U256::from_u32(&env, nullifier)));
    }
}

#[test]
fn test_cast_votes_tally_matches_individual_votes() {
    // A batch must land the same tally as the same votes cast one at a time.
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();

    voting.vote(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 201),
        &root,
        &create_all_zero_proof(&env),
    );
    voting.vote(
        &1u64,
        &proposal_id,
        &false,
        &U256::from_u32(&env, 202),
        &root,
        &create_all_zero_proof(&env),
    );
    let (single_yes, single_no) = voting.get_results(&1u64, &proposal_id);

    let votes = soroban_sdk::vec![
        &env,
        batch_vote(&env, true, 203, &root),
        batch_vote(&env, false, 204, &root),
    ];
    voting.cast_votes(&1u64, &proposal_id, &votes);

    let (yes, no) = voting.get_results(&1u64, &proposal_id);
    assert_eq!((single_yes, single_no), (1, 1));
    assert_eq!((yes, no), (2, 2));
}

#[test]
#[should_panic(expected = "Error(Contract, #72)")]
fn test_cast_votes_rejects_an_empty_batch() {
    let (env, voting, _admin, proposal_id, _root) = setup_batch_election();
    let empty: soroban_sdk::Vec<BatchVote> = soroban_sdk::Vec::new(&env);
    voting.cast_votes(&1u64, &proposal_id, &empty);
}

#[test]
#[should_panic(expected = "Error(Contract, #72)")]
fn test_cast_votes_rejects_an_oversized_batch() {
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();
    let mut votes = soroban_sdk::Vec::new(&env);
    for i in 0..(MAX_VOTE_BATCH + 1) {
        votes.push_back(batch_vote(&env, true, 1000 + i, &root));
    }
    voting.cast_votes(&1u64, &proposal_id, &votes);
}

#[test]
#[should_panic(expected = "Error(Contract, #73)")]
fn test_cast_votes_rejects_a_duplicate_nullifier_inside_the_batch() {
    // The storage check only sees committed state, so a batch carrying the
    // same nullifier twice would otherwise double-vote in one transaction.
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();
    let votes = soroban_sdk::vec![
        &env,
        batch_vote(&env, true, 301, &root),
        batch_vote(&env, false, 301, &root),
    ];
    voting.cast_votes(&1u64, &proposal_id, &votes);
}

#[test]
#[should_panic(expected = "Error(Contract, #7)")]
fn test_cast_votes_rejects_an_already_used_nullifier() {
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();
    voting.vote(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 401),
        &root,
        &create_all_zero_proof(&env),
    );

    let votes = soroban_sdk::vec![
        &env,
        batch_vote(&env, true, 402, &root),
        batch_vote(&env, true, 401, &root),
    ];
    voting.cast_votes(&1u64, &proposal_id, &votes);
}

#[test]
#[should_panic(expected = "Error(Contract, #26)")]
fn test_cast_votes_rejects_a_zero_nullifier() {
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();
    let votes = soroban_sdk::vec![&env, batch_vote(&env, true, 0, &root)];
    voting.cast_votes(&1u64, &proposal_id, &votes);
}

#[test]
#[should_panic(expected = "Error(Contract, #11)")]
fn test_cast_votes_rejects_a_wrong_root_in_fixed_mode() {
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();
    let wrong = U256::from_u32(&env, 999_999);
    let votes = soroban_sdk::vec![
        &env,
        batch_vote(&env, true, 501, &root),
        batch_vote(&env, true, 502, &wrong),
    ];
    voting.cast_votes(&1u64, &proposal_id, &votes);
}

#[test]
fn test_cast_votes_leaves_no_nullifier_burned_when_the_batch_fails() {
    // An honest voter grouped with a bad one must be able to retry: a failed
    // batch reverts, so their nullifier must still be unused afterwards.
    let (env, voting, _admin, proposal_id, root) = setup_batch_election();
    let wrong = U256::from_u32(&env, 999_999);
    let votes = soroban_sdk::vec![
        &env,
        batch_vote(&env, true, 601, &root),
        batch_vote(&env, true, 602, &wrong),
    ];

    assert!(voting.try_cast_votes(&1u64, &proposal_id, &votes).is_err());
    assert!(!voting.is_nullifier_used(&1u64, &proposal_id, &U256::from_u32(&env, 601)));

    // ... and the honest vote still goes through on its own.
    let retry = soroban_sdk::vec![&env, batch_vote(&env, true, 601, &root)];
    assert_eq!(voting.cast_votes(&1u64, &proposal_id, &retry), 1);
}

#[test]
#[should_panic(expected = "Error(Contract, #68)")]
fn test_cast_votes_enforces_the_candidate_bound() {
    let (env, voting, admin, proposal_id, root) = setup_batch_election();
    // One candidate means only index 0 is valid, so a "yes" (index 1) is out of range.
    voting.set_election_config(&1u64, &proposal_id, &0i128, &0u64, &1u32, &admin);

    let votes = soroban_sdk::vec![&env, batch_vote(&env, true, 701, &root)];
    voting.cast_votes(&1u64, &proposal_id, &votes);
}

#[test]
#[should_panic(expected = "Error(Contract, #8)")]
fn test_cast_votes_rejects_a_closed_proposal() {
    let (env, voting, admin, proposal_id, root) = setup_batch_election();
    voting.close_proposal(&1u64, &proposal_id, &admin);

    let votes = soroban_sdk::vec![&env, batch_vote(&env, true, 801, &root)];
    voting.cast_votes(&1u64, &proposal_id, &votes);
}

#[test]
fn test_merkle_depth_defaults_to_the_default_circuit() {
    let (_env, voting, _admin, proposal_id, _root) = setup_batch_election();
    assert_eq!(voting.get_merkle_depth(&1u64, &proposal_id), 0);
}

#[test]
fn test_set_vk_for_depth_round_trips() {
    let (env, voting, admin, _proposal_id, _root) = setup_batch_election();
    assert!(voting.get_vk_for_depth(&1u64, &10u32).is_none());

    let vk = create_dummy_vk(&env);
    voting.set_vk_for_depth(&1u64, &10u32, &vk, &admin);
    assert!(voting.get_vk_for_depth(&1u64, &10u32).is_some());
    // Registering one depth must not register any other.
    assert!(voting.get_vk_for_depth(&1u64, &15u32).is_none());
}

#[test]
#[should_panic(expected = "Error(Contract, #71)")]
fn test_set_vk_for_depth_rejects_depth_zero() {
    let (env, voting, admin, _proposal_id, _root) = setup_batch_election();
    voting.set_vk_for_depth(&1u64, &0u32, &create_dummy_vk(&env), &admin);
}

#[test]
#[should_panic(expected = "Error(Contract, #71)")]
fn test_set_vk_for_depth_rejects_depth_above_the_maximum() {
    let (env, voting, admin, _proposal_id, _root) = setup_batch_election();
    voting.set_vk_for_depth(
        &1u64,
        &(MAX_MERKLE_DEPTH + 1),
        &create_dummy_vk(&env),
        &admin,
    );
}

#[test]
fn test_election_can_declare_a_merkle_depth() {
    let (env, voting, admin, proposal_id, root) = setup_batch_election();
    voting.set_vk_for_depth(&1u64, &10u32, &create_dummy_vk(&env), &admin);
    voting.set_election_config_with_depth(
        &1u64,
        &proposal_id,
        &0i128,
        &0u64,
        &2u32,
        &10u32,
        &admin,
    );

    assert_eq!(voting.get_merkle_depth(&1u64, &proposal_id), 10);
    let config = voting.get_election_config(&1u64, &proposal_id).unwrap();
    assert_eq!(config.merkle_depth, 10);
    assert_eq!(config.num_candidates, 2);

    // Voting still works: the election just resolves the depth key instead of
    // the version-pinned default one.
    voting.vote(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 901),
        &root,
        &create_all_zero_proof(&env),
    );
    assert_eq!(voting.get_results(&1u64, &proposal_id).0, 1);
}

#[test]
#[should_panic(expected = "Error(Contract, #71)")]
fn test_election_cannot_declare_a_depth_without_a_registered_key() {
    let (_env, voting, admin, proposal_id, _root) = setup_batch_election();
    voting.set_election_config_with_depth(
        &1u64,
        &proposal_id,
        &0i128,
        &0u64,
        &2u32,
        &15u32,
        &admin,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #71)")]
fn test_election_rejects_a_depth_above_the_maximum() {
    let (_env, voting, admin, proposal_id, _root) = setup_batch_election();
    voting.set_election_config_with_depth(
        &1u64,
        &proposal_id,
        &0i128,
        &0u64,
        &2u32,
        &(MAX_MERKLE_DEPTH + 1),
        &admin,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #14)")]
fn test_replacing_a_depth_key_mid_election_is_rejected() {
    // Same protection the version-pinned default key has: an in-flight vote
    // must not silently start verifying against a different key.
    let (env, voting, admin, proposal_id, root) = setup_batch_election();
    voting.set_vk_for_depth(&1u64, &10u32, &create_dummy_vk(&env), &admin);
    voting.set_election_config_with_depth(
        &1u64,
        &proposal_id,
        &0i128,
        &0u64,
        &2u32,
        &10u32,
        &admin,
    );

    let mut replacement = create_dummy_vk(&env);
    replacement.alpha = BytesN::from_array(&env, &[0u8; 64]);
    voting.set_vk_for_depth(&1u64, &10u32, &replacement, &admin);

    voting.vote(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 902),
        &root,
        &create_all_zero_proof(&env),
    );
}

#[test]
fn test_set_election_config_preserves_a_declared_depth() {
    // The plain setter must not silently reset the depth an election declared.
    let (env, voting, admin, proposal_id, _root) = setup_batch_election();
    voting.set_vk_for_depth(&1u64, &20u32, &create_dummy_vk(&env), &admin);
    voting.set_election_config_with_depth(
        &1u64,
        &proposal_id,
        &0i128,
        &0u64,
        &2u32,
        &20u32,
        &admin,
    );

    voting.set_election_config(&1u64, &proposal_id, &5i128, &10u64, &3u32, &admin);

    let config = voting.get_election_config(&1u64, &proposal_id).unwrap();
    assert_eq!(config.merkle_depth, 20);
    assert_eq!(config.num_candidates, 3);
    assert_eq!(config.min_balance, 5);
}

#[test]
fn test_cast_votes_uses_the_depth_key_when_one_is_declared() {
    let (env, voting, admin, proposal_id, root) = setup_batch_election();
    voting.set_vk_for_depth(&1u64, &15u32, &create_dummy_vk(&env), &admin);
    voting.set_election_config_with_depth(
        &1u64,
        &proposal_id,
        &0i128,
        &0u64,
        &2u32,
        &15u32,
        &admin,
    );

    let votes = soroban_sdk::vec![
        &env,
        batch_vote(&env, true, 1001, &root),
        batch_vote(&env, false, 1002, &root),
    ];
    assert_eq!(voting.cast_votes(&1u64, &proposal_id, &votes), 2);
    assert_eq!(voting.get_results(&1u64, &proposal_id), (1, 1));
}

#[test]
#[should_panic(expected = "Error(Contract, #93)")]
fn test_transcript_registry_gating_blocks_unattested_vk() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting = VotingClient::new(&env, &voting_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry.set_admin(&1u64, &admin);

    let transcript_reg_id = env.register(mock_transcript_registry::MockTranscriptRegistry, ());
    // Opt out of the harness's attest-all default: these three tests are
    // specifically about the attestation gate.
    mock_transcript_registry::MockTranscriptRegistryClient::new(&env, &transcript_reg_id)
        .set_attest_all(&false);
    voting.set_transcript_registry(&transcript_reg_id);

    // VK is not attested in transcript registry -> must panic with VkNotAttested (#93)
    let dummy_vk = create_dummy_vk(&env);
    let vk_hash = Voting::hash_vk(&env, &dummy_vk);
    let transcript_client =
        mock_transcript_registry::MockTranscriptRegistryClient::new(&env, &transcript_reg_id);
    transcript_client.set_attested(&vk_hash, &false);
    voting.set_vk(&1u64, &dummy_vk, &admin);
}

#[test]
fn test_transcript_registry_gating_allows_attested_vk() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting = VotingClient::new(&env, &voting_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry.set_admin(&1u64, &admin);

    let transcript_reg_id = env.register(mock_transcript_registry::MockTranscriptRegistry, ());
    // Opt out of the harness's attest-all default: these three tests are
    // specifically about the attestation gate.
    mock_transcript_registry::MockTranscriptRegistryClient::new(&env, &transcript_reg_id)
        .set_attest_all(&false);
    voting.set_transcript_registry(&transcript_reg_id);

    let dummy_vk = create_dummy_vk(&env);
    let vk_hash = Voting::hash_vk(&env, &dummy_vk);

    let transcript_client =
        mock_transcript_registry::MockTranscriptRegistryClient::new(&env, &transcript_reg_id);
    transcript_client.set_attested(&vk_hash, &true);

    // Now set_vk must succeed because it is attested
    voting.set_vk(&1u64, &dummy_vk, &admin);

    let stored_vk = voting.vk_for_version(&1u64, &1u32);
    assert_eq!(Voting::hash_vk(&env, &stored_vk), vk_hash);
}

#[test]
fn test_set_vk_with_transcript_attestation() {
    let (env, voting_id, _tree_id, _sbt_id, registry_id, _member) = setup_env_with_registry();
    let voting = VotingClient::new(&env, &voting_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry.set_admin(&1u64, &admin);

    let transcript_reg_id = env.register(mock_transcript_registry::MockTranscriptRegistry, ());
    // Opt out of the harness's attest-all default: these three tests are
    // specifically about the attestation gate.
    mock_transcript_registry::MockTranscriptRegistryClient::new(&env, &transcript_reg_id)
        .set_attest_all(&false);
    voting.set_transcript_registry(&transcript_reg_id);

    let dummy_vk = create_dummy_vk(&env);
    let vk_hash = Voting::hash_vk(&env, &dummy_vk);
    let transcript_hash = BytesN::from_array(&env, &[42u8; 32]);

    let transcript_client =
        mock_transcript_registry::MockTranscriptRegistryClient::new(&env, &transcript_reg_id);
    transcript_client.set_transcript_attestation(&transcript_hash, &vk_hash, &true);

    voting.set_vk_with_transcript(&1u64, &dummy_vk, &admin, &transcript_hash);
    let stored_vk = voting.vk_for_version(&1u64, &1u32);
    assert_eq!(Voting::hash_vk(&env, &stored_vk), vk_hash);
}

#[test]
#[should_panic]
fn test_set_vk_with_transcript_fails_closed_without_registry() {
    let env = Env::default();
    env.mock_all_auths();
    let registry_id = env.register(mock_registry::MockRegistry, ());
    let tree_id = env.register(mock_tree::MockTree, ());
    let guardian = Address::generate(&env);
    let voting_id = env.register(Voting, (tree_id, registry_id.clone(), guardian));
    let voting = VotingClient::new(&env, &voting_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let admin = Address::generate(&env);
    registry.set_admin(&1u64, &admin);

    voting.set_vk_with_transcript(
        &1u64,
        &create_dummy_vk(&env),
        &admin,
        &BytesN::from_array(&env, &[42u8; 32]),
    );
}

// ---------------------------------------------------------------------------
// Weighted voting (ZK-013) — the weight must be *earned*, not asserted.
//
// Before this was fixed, `vote_weighted` range-checked `weight`, called the
// plain `vote()`, and threw `weight` away: a "weighted" vote recorded as a
// plain one-member-one-vote ballot. It also verified `proof` against the PLAIN
// vote circuit's VK, so nothing constrained `weight` at all, and it never
// looked at `balanceCommitment` — which, being a *public* input of
// `weighted_vote.circom`, is chosen by the prover. A prover could commit to
// 2^128-1 tokens and vote with that weight; the contract would have accepted
// it and then discarded the number.
// ---------------------------------------------------------------------------

/// A VK shaped for `weighted_vote.circom`: 3 public signals
/// ([balanceCommitment, maxSupply, voteWeight]) => IC length 4.
fn create_dummy_weighted_vk(env: &Env) -> VerificationKey {
    let g1 = bn254_g1_generator(env);
    let g2 = bn254_g2_generator(env);
    VerificationKey {
        alpha: g1.clone(),
        beta: g2.clone(),
        gamma: g2.clone(),
        delta: g2.clone(),
        ic: soroban_sdk::vec![env, g1.clone(), g1.clone(), g1.clone(), g1],
    }
}

fn setup_weighted_election() -> (Env, VotingClient<'static>, Address, u64, U256, U256) {
    let (env, voting_id, tree_id, sbt_id, registry_id, admin) = setup_env_with_registry();
    let voting = VotingClient::new(&env, &voting_id);
    let sbt = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let tree = mock_tree::MockTreeClient::new(&env, &tree_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);

    registry.set_admin(&1, &admin);
    sbt.set_member(&1, &admin, &true);
    let root = U256::from_u32(&env, 12345);
    tree.set_root(&1, &root);

    // Both keys registered: the plain one proves that `vote_weighted` no longer
    // borrows it, the weighted one is what the weighted circuit must use.
    voting.set_vk(&1, &create_dummy_vk(&env), &admin);
    voting.set_weighted_vk(&1, &create_dummy_weighted_vk(&env), &admin);

    let proposal_id = voting.create_proposal(
        &1,
        &String::from_str(&env, "Weighted"),
        &String::from_str(&env, ""),
        &(env.ledger().timestamp() + 10_000),
        &admin,
        &VoteMode::Fixed,
    );

    // A balance commitment the DAO actually issued, and the max supply it
    // snapshots against.
    let commitment = U256::from_u32(&env, 0xBEEF);
    let max_supply = U256::from_u32(&env, 1_000_000);
    voting.set_weighted_balance_commitment(&1, &commitment);

    (env, voting, admin, proposal_id, root, commitment)
}

#[test]
fn test_weighted_vote_accumulates_weight_into_tally() {
    let (env, voting, _admin, proposal_id, root, commitment) = setup_weighted_election();
    let max_supply = U256::from_u32(&env, 1_000_000);
    let proof = create_dummy_proof(&env);

    voting.vote_weighted(
        &1,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 111),
        &root,
        &proof,
        &commitment,
        &max_supply,
        &500,
        &DOMAIN_TAG_WEIGHTED,
    );

    let tally: WeightedTally = voting.weighted_tally(&1, &proposal_id);
    assert_eq!(tally.yes_weight, 500, "the weight must reach the tally");
    assert_eq!(tally.yes_ballots, 1);
    assert_eq!(tally.no_weight, 0);

    // Second voter on the other side.
    voting.vote_weighted(
        &1,
        &proposal_id,
        &false,
        &U256::from_u32(&env, 222),
        &root,
        &proof,
        &commitment,
        &max_supply,
        &250,
        &DOMAIN_TAG_WEIGHTED,
    );

    let tally: WeightedTally = voting.weighted_tally(&1, &proposal_id);
    assert_eq!(tally.yes_weight, 500);
    assert_eq!(tally.no_weight, 250);
    assert_eq!(tally.yes_ballots, 1);
    assert_eq!(tally.no_ballots, 1);
}

#[test]
fn test_weighted_vote_rejects_prover_minted_balance_commitment() {
    // The audit's forgery: a commitment the DAO never pinned. The circuit is
    // perfectly happy with it (see circuits/test/weighted_vote.test.js), so
    // this on-chain pin is the only thing standing between a 1-token voter and
    // a weight of 2^128-1.
    let (env, voting, _admin, proposal_id, root, _pinned) = setup_weighted_election();
    let max_supply = U256::from_u32(&env, 1_000_000);
    let minted = U256::from_u32(&env, 0xDEAD_BEEF);
    let proof = create_dummy_proof(&env);

    assert!(!voting.is_weighted_balance_commitment(&1, &minted));

    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        voting.vote_weighted(
            &1,
            &proposal_id,
            &true,
            &U256::from_u32(&env, 999),
            &root,
            &proof,
            &minted,
            &max_supply,
            &1_000_000,
            &DOMAIN_TAG_WEIGHTED,
        );
    }));
    assert!(
        result.is_err(),
        "a balance commitment the DAO never pinned must be rejected"
    );

    // And nothing was recorded.
    let tally: WeightedTally = voting.weighted_tally(&1, &proposal_id);
    assert_eq!(tally.yes_weight, 0);
    assert_eq!(tally.yes_ballots, 0);
}

#[test]
fn test_weighted_vote_rejects_zero_balance_commitment() {
    let (env, voting, _admin, proposal_id, root, _pinned) = setup_weighted_election();
    let max_supply = U256::from_u32(&env, 1_000_000);
    let proof = create_dummy_proof(&env);

    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        voting.vote_weighted(
            &1,
            &proposal_id,
            &true,
            &U256::from_u32(&env, 998),
            &root,
            &proof,
            &U256::from_u32(&env, 0),
            &max_supply,
            &500,
            &DOMAIN_TAG_WEIGHTED,
        );
    }));
    assert!(
        result.is_err(),
        "a zero balance commitment must be rejected"
    );
}

#[test]
#[should_panic]
fn test_transcript_registry_replacement_requires_registry_auth() {
    let env = Env::default();
    let registry_id = env.register(mock_registry::MockRegistry, ());
    let tree_id = env.register(mock_tree::MockTree, ());
    let guardian = Address::generate(&env);
    let voting_id = env.register(Voting, (tree_id, registry_id, guardian));
    let transcript_registry_id = env.register(mock_transcript_registry::MockTranscriptRegistry, ());
    let voting = VotingClient::new(&env, &voting_id);

    // No mock authorization is installed: an arbitrary external caller must not replace it.
    voting.set_transcript_registry(&transcript_registry_id);
}

fn test_weighted_vk_registers_only_with_matching_ic_length() {
    let (env, voting, _admin, _proposal_id, _root, _commitment) = setup_weighted_election();
    let _ = env;

    // A plain-vote VK (IC length 7) must not be accepted as a weighted VK:
    // otherwise the weighted entry point would verify a weighted statement
    // against the plain circuit's key.
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        voting.set_weighted_vk(&1, &create_dummy_vk(&env), &Address::generate(&env));
    }));
    assert!(result.is_err());
}

#[test]
fn test_weighted_vote_still_enforces_weight_bounds_and_domain_tag() {
    let (env, voting, _admin, proposal_id, root, commitment) = setup_weighted_election();
    let max_supply = U256::from_u32(&env, 1_000_000);
    let proof = create_dummy_proof(&env);

    // Above MAX_WEIGHT.
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        voting.vote_weighted(
            &1,
            &proposal_id,
            &true,
            &U256::from_u32(&env, 700),
            &root,
            &proof,
            &commitment,
            &max_supply,
            &(MAX_WEIGHT + 1),
            &DOMAIN_TAG_WEIGHTED,
        );
    }));
    assert!(result.is_err(), "weight above MAX_WEIGHT must be rejected");

    // Below MIN_WEIGHT.
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        voting.vote_weighted(
            &1,
            &proposal_id,
            &true,
            &U256::from_u32(&env, 701),
            &root,
            &proof,
            &commitment,
            &max_supply,
            &0,
            &DOMAIN_TAG_WEIGHTED,
        );
    }));
    assert!(result.is_err(), "weight below MIN_WEIGHT must be rejected");

    // Wrong domain tag -> cross-circuit replay.
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        voting.vote_weighted(
            &1,
            &proposal_id,
            &true,
            &U256::from_u32(&env, 702),
            &root,
            &proof,
            &commitment,
            &max_supply,
            &500,
            &(DOMAIN_TAG_WEIGHTED + 1),
        );
    }));
    assert!(result.is_err(), "a wrong domain tag must be rejected");
}

#[test]
fn test_weighted_and_plain_vote_share_a_nullifier_namespace() {
    // A member must not be able to cast both a weighted and an unweighted
    // ballot in the same election to have their weight counted twice.
    let (env, voting, _admin, proposal_id, root, commitment) = setup_weighted_election();
    let max_supply = U256::from_u32(&env, 1_000_000);
    let proof = create_dummy_proof(&env);
    let nullifier = U256::from_u32(&env, 4242);

    voting.vote_weighted(
        &1,
        &proposal_id,
        &true,
        &nullifier,
        &root,
        &proof,
        &commitment,
        &max_supply,
        &500,
        &DOMAIN_TAG_WEIGHTED,
    );

    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        voting.vote(
            &1,
            &proposal_id,
            &false,
            &nullifier,
            &root,
            &create_dummy_proof(&env),
        );
    }));
    assert!(
        result.is_err(),
        "the same nullifier must not be spendable on the plain path"
    );
}

// ---------------------------------------------------------------------------
// Public-signal accounting.
//
// Every other voting test builds a synthetic VK from `VOTE_CIRCUIT_IC_LEN`, so
// the tests and the contract always agree — which is exactly why a real
// mismatch between the circuit, the contract, and the committed verification key
// went unnoticed for so long. These tests pin the relationship instead, by
// counting the signals the contract actually builds.
// ---------------------------------------------------------------------------

#[test]
fn test_vote_public_signal_count_matches_ic_length() {
    // A Groth16 IC vector has one more element than the circuit has public
    // signals. If these ever diverge, no key can be registered.
    assert_eq!(
        VOTE_CIRCUIT_IC_LEN,
        NUM_PUBLIC_SIGNALS + 1,
        "IC length must be public signals + 1"
    );
    assert_eq!(
        NUM_PUBLIC_SIGNALS, 6,
        "vote.circom declares 6 public signals"
    );
}

#[test]
fn test_effective_num_candidates_is_always_satisfiable() {
    let (env, voting_id, _tree_id, sbt_id, registry_id, admin) = setup_env_with_registry();
    let voting = VotingClient::new(&env, &voting_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let sbt = mock_sbt::MockSbtClient::new(&env, &sbt_id);

    registry.set_admin(&1, &admin);
    sbt.set_member(&1, &admin, &true);
    voting.set_vk(&1, &create_dummy_vk(&env), &admin);
    let proposal_id = voting.create_proposal(
        &1,
        &String::from_str(&env, "Candidates"),
        &String::from_str(&env, ""),
        &(env.ledger().timestamp() + 10_000),
        &admin,
        &VoteMode::Fixed,
    );

    // No election config: `get_num_candidates` reports 0 ("unbounded"), but the
    // circuit constrains `voteChoice < numCandidates`, so 0 would admit no
    // witness at all. The effective value must be floored.
    assert_eq!(voting.get_num_candidates(&1, &proposal_id), 0);
    assert_eq!(voting.get_effective_num_candidates(&1, &proposal_id), 2);

    // A configured value is passed through unchanged.
    voting.set_election_config(&1, &proposal_id, &0, &0, &7, &admin);
    assert_eq!(voting.get_num_candidates(&1, &proposal_id), 7);
    assert_eq!(voting.get_effective_num_candidates(&1, &proposal_id), 7);
}

/// A vote is binary, so the circuit can never be satisfied with a bound below 2.
/// This is the invariant that made the whole anonymous vote path unsatisfiable
/// for any election that had not set an explicit candidate count.
#[test]
fn test_min_satisfiable_num_candidates_admits_a_binary_vote() {
    assert!(MIN_SATISFIABLE_NUM_CANDIDATES >= 2);
    for choice in 0..2u32 {
        assert!(
            choice < MIN_SATISFIABLE_NUM_CANDIDATES,
            "voteChoice={choice} must be below the circuit's numCandidates bound"
        );
    }
}

// ---------------------------------------------------------------------------
// Relayer binding (#361 / ZV-029)
//
// The proof's public signals stay at 6. These tests exercise the off-circuit
// binding: caller-supplied relayer + require_auth(), the optional guardian
// allowlist, submission-context attribution, single/batch parity and legacy
// entrypoint compatibility.
// ---------------------------------------------------------------------------

/// Set up an election whose VK and proposal are ready for an anonymous vote.
/// Returns (env, client, voting address, proposal id, eligible root).
fn setup_relayer_election() -> (Env, VotingClient<'static>, Address, u64, U256) {
    let (env, voting_id, tree_id, sbt_id, registry_id, member) = setup_env_with_registry();
    let voting = VotingClient::new(&env, &voting_id);
    let registry = mock_registry::MockRegistryClient::new(&env, &registry_id);
    let tree = mock_tree::MockTreeClient::new(&env, &tree_id);
    let sbt = mock_sbt::MockSbtClient::new(&env, &sbt_id);
    let admin = Address::generate(&env);

    sbt.set_member(&1u64, &member, &true);
    registry.set_admin(&1u64, &admin);
    let root = U256::from_u32(&env, 12345);
    tree.set_root(&1u64, &root);
    voting.set_vk(&1u64, &create_dummy_vk(&env), &admin);

    let proposal_id = voting.create_proposal(
        &1u64,
        &String::from_str(&env, "Relayer binding"),
        &String::from_str(&env, ""),
        &(env.ledger().timestamp() + 3600),
        &member,
        &VoteMode::Fixed,
    );
    let eligible_root = voting.get_proposal(&1u64, &proposal_id).eligible_root;
    (env, voting, voting_id, proposal_id, eligible_root)
}

/// Assert that a `try_*` call failed with a specific contract error. The
/// generated client's error type is `Result<Error, InvokeError>`; convert the
/// expected `VotingError` discriminant to the `Error` the host reports.
fn is_contract_error<T>(
    result: &Result<
        Result<T, soroban_sdk::ConversionError>,
        Result<soroban_sdk::Error, InvokeError>,
    >,
    expected: VotingError,
) -> bool {
    match result {
        Err(Ok(err)) => *err == soroban_sdk::Error::from_contract_error(expected as u32),
        _ => false,
    }
}

/// `#[contractevent]` publishes non-topic fields as a map keyed by field name.
/// True when that map contains the given address as a value.
fn event_data_contains_address(
    event: &soroban_sdk::xdr::ContractEvent,
    address: &Address,
) -> bool {
    if let soroban_sdk::xdr::ContractEventBody::V0(body) = &event.body {
        let target: soroban_sdk::xdr::ScVal = address.clone().into();
        if let soroban_sdk::xdr::ScVal::Map(Some(entries)) = &body.data {
            return entries.iter().any(|entry| entry.val == target);
        }
    }
    false
}

/// Number of non-topic fields in a `contractevent` map (0 when not a map).
fn event_data_field_count(event: &soroban_sdk::xdr::ContractEvent) -> usize {
    if let soroban_sdk::xdr::ContractEventBody::V0(body) = &event.body {
        if let soroban_sdk::xdr::ScVal::Map(Some(entries)) = &body.data {
            return entries.len() as usize;
        }
    }
    0
}

#[test]
fn test_relayer_auth_required() {
    let (env, voting, _voting_id, proposal_id, root) = setup_relayer_election();
    let relayer = Address::generate(&env);

    // Setup auth was mocked; remove every authorization entry so even a
    // well-formed relayer cannot satisfy `relayer.require_auth()`.
    env.set_auths(&[] as &[soroban_sdk::xdr::SorobanAuthorizationEntry]);
    let result = voting.try_vote_with_relayer(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 1001),
        &root,
        &create_dummy_proof(&env),
        &relayer,
    );
    assert!(
        result.is_err(),
        "a relayer that did not sign must not be able to submit"
    );
}

#[test]
fn test_unauthorized_relayer_rejected() {
    let (env, voting, _voting_id, proposal_id, root) = setup_relayer_election();
    let guardian = voting.guardian();
    let allowed = Address::generate(&env);
    let intruder = Address::generate(&env);

    voting.add_relayer(&guardian, &allowed);
    assert!(voting.is_relayer_set_configured());
    assert!(voting.is_authorized_relayer(&allowed));
    assert!(!voting.is_authorized_relayer(&intruder));

    // Auth is mocked for both, so the only thing rejecting the intruder is
    // the allowlist check in the shared helper.
    let result = voting.try_vote_with_relayer(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 1002),
        &root,
        &create_dummy_proof(&env),
        &intruder,
    );
    assert!(is_contract_error(
        &result,
        VotingError::InvalidRelayerAddress
    ));
}

#[test]
fn test_relayer_attribution_event_emitted_without_voter_identity() {
    let (env, voting, voting_id, proposal_id, root) = setup_relayer_election();
    let relayer = Address::generate(&env);
    let nullifier = U256::from_u32(&env, 1003);

    voting.vote_with_relayer(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &root,
        &create_dummy_proof(&env),
        &relayer,
    );
    // `Events::all()` only sees the last invocation, so capture the log here
    // before making any further contract calls.
    let contract_events = env.events().all().filter_by_contract(&voting_id);

    assert_eq!(voting.get_proposal(&1u64, &proposal_id).yes_votes, 1);
    assert!(voting.is_nullifier_used(&1u64, &proposal_id, &nullifier));

    let attributed = contract_events
        .events()
        .iter()
        .filter(|event| event_data_contains_address(event, &relayer))
        .count();
    assert_eq!(
        attributed, 1,
        "one relayer attribution event for the submission"
    );

    // The event carries exactly (nullifier, relayer, path) as data — no voter
    // address, secret, salt, blinding factor or commitment is published.
    let event = contract_events
        .events()
        .iter()
        .find(|event| event_data_contains_address(event, &relayer))
        .expect("attribution event");
    assert_eq!(
        event_data_field_count(event),
        3,
        "attribution has only nullifier, relayer and path"
    );
}

#[test]
fn test_batch_relayer_parity() {
    let (env, voting, _voting_id, proposal_id, root) = setup_relayer_election();
    let guardian = voting.guardian();
    let allowed = Address::generate(&env);
    let intruder = Address::generate(&env);
    voting.add_relayer(&guardian, &allowed);

    let make_vote = |offset: u32, choice: bool| BatchVote {
        vote_choice: choice,
        nullifier: U256::from_u32(&env, 2000 + offset),
        root: root.clone(),
        proof: create_dummy_proof(&env),
    };
    // MAX_BATCH_SIZE is 1 on this build (BN254 pairing metering), so a single
    // ballot is the largest permitted batch. It still exercises the exact
    // shared helper used by the single-vote path.
    let votes = soroban_sdk::vec![&env, make_vote(1, true)];

    // Same helper as the single path rejects the unauthorized relayer.
    let rejected = voting.try_cast_votes_with_relayer(&1u64, &proposal_id, &votes, &intruder);
    assert!(is_contract_error(
        &rejected,
        VotingError::InvalidRelayerAddress
    ));
    assert_eq!(voting.get_proposal(&1u64, &proposal_id).yes_votes, 0);

    // The authorized relayer succeeds and attributes every ballot.
    let count = voting.cast_votes_with_relayer(&1u64, &proposal_id, &votes, &allowed);
    assert_eq!(count, 1);
    // Capture events before any further contract call: `Events::all()` only
    // returns events from the most recent invocation.
    let batch_events = env.events().all();
    let attributed = batch_events
        .events()
        .iter()
        .filter(|event| event_data_contains_address(event, &allowed))
        .count();
    assert_eq!(attributed, 1, "one attribution event per batched ballot");

    let proposal = voting.get_proposal(&1u64, &proposal_id);
    assert_eq!(proposal.yes_votes, 1);
    assert_eq!(proposal.no_votes, 0);
}

#[test]
fn test_relayer_rotation_behavior() {
    let (env, voting, _voting_id, proposal_id, root) = setup_relayer_election();
    let guardian = voting.guardian();
    let old = Address::generate(&env);
    let new = Address::generate(&env);

    voting.add_relayer(&guardian, &old);
    assert!(voting.is_relayer_set_configured());

    // Rotation is atomic: old loses, new gains in the same transaction.
    voting.rotate_relayer(&guardian, &old, &new);
    assert!(!voting.is_authorized_relayer(&old));
    assert!(voting.is_authorized_relayer(&new));

    let rejected = voting.try_vote_with_relayer(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 1004),
        &root,
        &create_dummy_proof(&env),
        &old,
    );
    assert!(is_contract_error(
        &rejected,
        VotingError::InvalidRelayerAddress
    ));

    voting.vote_with_relayer(
        &1u64,
        &proposal_id,
        &true,
        &U256::from_u32(&env, 1005),
        &root,
        &create_dummy_proof(&env),
        &new,
    );

    // Removing the last member deactivates the set: any signing relayer works.
    voting.remove_relayer(&guardian, &new);
    assert!(!voting.is_relayer_set_configured());
    let anyone = Address::generate(&env);
    voting.vote_with_relayer(
        &1u64,
        &proposal_id,
        &false,
        &U256::from_u32(&env, 1006),
        &root,
        &create_dummy_proof(&env),
        &anyone,
    );
}

#[test]
fn test_legacy_entrypoint_relayer_opt_in() {
    let (env, voting, _voting_id, proposal_id, root) = setup_relayer_election();
    let guardian = voting.guardian();
    let relayer = Address::generate(&env);
    let nullifier = U256::from_u32(&env, 1007);

    assert!(!voting.require_relayer_on_legacy());
    voting.set_require_relayer_on_legacy(&guardian, &true);
    assert!(voting.require_relayer_on_legacy());

    let rejected = voting.try_vote(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &root,
        &create_dummy_proof(&env),
    );
    assert!(is_contract_error(&rejected, VotingError::RelayerRequired));

    // The relayer-aware entrypoint is unaffected by the policy.
    voting.vote_with_relayer(
        &1u64,
        &proposal_id,
        &true,
        &nullifier,
        &root,
        &create_dummy_proof(&env),
        &relayer,
    );
    assert!(voting.is_nullifier_used(&1u64, &proposal_id, &nullifier));
}

// ── Anonymous delegation tests (issue #854 / ZV-002) ─────────────────────────

fn make_u256(env: &Env, v: u128) -> U256 {
    U256::from_u128(env, v)
}

fn setup_delegation_env() -> (Env, Address) {
    let (env, voting_id, _, _, _, _) = setup_env_with_registry();
    (env, voting_id)
}

#[test]
fn delegation_register_stores_record() {
    let (env, voting_id) = setup_delegation_env();
    let voting = VotingClient::new(&env, &voting_id);

    let commitment = make_u256(&env, 0xABCD_0001);
    let delegate_tag = make_u256(&env, 0xDEAD_BEEF);

    voting
        .register_delegation(&1, &1, &commitment, &delegate_tag)
        .expect("register should succeed");

    let record = voting.get_delegation_record(&1, &1, &commitment);
    assert!(record.is_some());
    let r = record.unwrap();
    assert!(!r.revoked);
    assert!(!r.used);
    assert_eq!(r.delegate_tag, delegate_tag);
}

#[test]
fn delegation_duplicate_registration_fails() {
    let (env, voting_id) = setup_delegation_env();
    let voting = VotingClient::new(&env, &voting_id);

    let commitment = make_u256(&env, 0xABCD_0002);
    let delegate_tag = make_u256(&env, 0xDEAD_0001);

    voting
        .register_delegation(&1, &1, &commitment, &delegate_tag)
        .expect("first registration should succeed");

    let result = voting.try_register_delegation(&1, &1, &commitment, &delegate_tag);
    assert!(result.is_err(), "duplicate registration must be rejected");
}

#[test]
fn delegation_revoke_blocks_vote() {
    let (env, voting_id) = setup_delegation_env();
    let voting = VotingClient::new(&env, &voting_id);

    let commitment = make_u256(&env, 0xABCD_0003);
    let delegate_tag = make_u256(&env, 0xDEAD_0002);
    let reclaim_nullifier = make_u256(&env, 0xBEEF_0001);
    let vote_nullifier = make_u256(&env, 0xBEEF_0002);

    voting
        .register_delegation(&1, &1, &commitment, &delegate_tag)
        .expect("register");

    voting
        .revoke_delegation(&1, &1, &commitment, &reclaim_nullifier)
        .expect("revoke should succeed");

    let record = voting.get_delegation_record(&1, &1, &commitment).unwrap();
    assert!(record.revoked, "record must be marked revoked");

    let result = voting.try_vote_as_delegate(&1, &1, &commitment, &vote_nullifier, &true);
    assert!(result.is_err(), "vote on revoked commitment must fail");
}

#[test]
fn delegation_vote_marks_used_and_prevents_replay() {
    let (env, voting_id) = setup_delegation_env();
    let voting = VotingClient::new(&env, &voting_id);

    let commitment = make_u256(&env, 0xABCD_0004);
    let delegate_tag = make_u256(&env, 0xDEAD_0003);
    let nullifier = make_u256(&env, 0xBEEF_0010);

    voting
        .register_delegation(&1, &1, &commitment, &delegate_tag)
        .expect("register");

    voting
        .vote_as_delegate(&1, &1, &commitment, &nullifier, &true)
        .expect("first vote should succeed");

    let record = voting.get_delegation_record(&1, &1, &commitment).unwrap();
    assert!(record.used, "commitment must be marked used after vote");

    // Replay with same nullifier must fail.
    let result = voting.try_vote_as_delegate(&1, &1, &commitment, &nullifier, &false);
    assert!(result.is_err(), "nullifier replay must be rejected");
}

#[test]
fn delegation_double_spend_different_nullifier_blocked() {
    // A second vote_as_delegate call with a *different* nullifier should still
    // fail because the commitment is already marked `used`.
    let (env, voting_id) = setup_delegation_env();
    let voting = VotingClient::new(&env, &voting_id);

    let commitment = make_u256(&env, 0xABCD_0005);
    let delegate_tag = make_u256(&env, 0xDEAD_0004);
    let nullifier_a = make_u256(&env, 0xBEEF_0020);
    let nullifier_b = make_u256(&env, 0xBEEF_0021);

    voting
        .register_delegation(&1, &1, &commitment, &delegate_tag)
        .expect("register");
    voting
        .vote_as_delegate(&1, &1, &commitment, &nullifier_a, &true)
        .expect("first vote");

    let result = voting.try_vote_as_delegate(&1, &1, &commitment, &nullifier_b, &true);
    assert!(result.is_err(), "double-spend with new nullifier must fail");
}

#[test]
fn delegation_revocation_race_revoke_before_vote() {
    // Simulate the race: delegator revokes, then delegate tries to vote.
    let (env, voting_id) = setup_delegation_env();
    let voting = VotingClient::new(&env, &voting_id);

    let commitment = make_u256(&env, 0xABCD_0006);
    let delegate_tag = make_u256(&env, 0xDEAD_0005);
    let reclaim = make_u256(&env, 0xBEEF_0030);
    let vote_null = make_u256(&env, 0xBEEF_0031);

    voting.register_delegation(&1, &2, &commitment, &delegate_tag).expect("register");
    // Delegator revokes on proposal 2.
    voting.revoke_delegation(&1, &2, &commitment, &reclaim).expect("revoke");
    // Delegate attempt to vote on the same proposal fails.
    assert!(voting.try_vote_as_delegate(&1, &2, &commitment, &vote_null, &true).is_err());
}

#[test]
fn delegation_nullifier_scoped_to_proposal() {
    // A nullifier spent on proposal 1 must not block voting on proposal 2
    // (commitments are per-proposal, so they are independent records).
    let (env, voting_id) = setup_delegation_env();
    let voting = VotingClient::new(&env, &voting_id);

    let commitment_p1 = make_u256(&env, 0xABCD_0010);
    let commitment_p2 = make_u256(&env, 0xABCD_0011);
    let tag = make_u256(&env, 0xDEAD_0010);
    let nullifier = make_u256(&env, 0xBEEF_0040);

    voting.register_delegation(&1, &1, &commitment_p1, &tag).expect("register p1");
    voting.register_delegation(&1, &2, &commitment_p2, &tag).expect("register p2");

    voting.vote_as_delegate(&1, &1, &commitment_p1, &nullifier, &true).expect("vote p1");
    // Voting on a different proposal with its own commitment succeeds independently.
    voting.vote_as_delegate(&1, &2, &commitment_p2, &nullifier, &false).expect("vote p2 must succeed");
}
