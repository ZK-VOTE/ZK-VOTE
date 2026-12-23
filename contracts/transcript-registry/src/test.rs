#![allow(unused_imports)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    Address, Bytes, BytesN, Env, String,
};

fn hash_pair(env: &Env, left: &BytesN<32>, right: &BytesN<32>) -> BytesN<32> {
    let mut input = Bytes::from_array(env, &left.to_array());
    input.append(&Bytes::from_array(env, &right.to_array()));
    env.crypto().sha256(&input).into()
}

fn setup_env() -> (Env, Address, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let governance = Address::generate(&env);
    let registry = env.register(TranscriptRegistry, (governance.clone(),));
    (env, registry, governance)
}

#[test]
fn test_register_transcript_success() {
    let (env, registry, _governance) = setup_env();
    let client = TranscriptRegistryClient::new(&env, &registry);

    let circuit_id = String::from_str(&env, "vote_v1");
    let vk_hash = BytesN::from_array(&env, &[2u8; 32]);
    let powers_of_tau_hash = BytesN::from_array(&env, &[4u8; 32]);
    let final_zkey_hash = BytesN::from_array(&env, &[5u8; 32]);
    let beacon_hash = BytesN::from_array(&env, &[3u8; 32]);
    let contributors = MIN_MPC_CONTRIBUTORS;

    let mut chain_tip = BytesN::from_array(&env, &[0u8; 32]);
    for step in 1..=contributors {
        let contribution_hash = BytesN::from_array(&env, &[step as u8 + 10; 32]);
        let new_hash = hash_pair(&env, &chain_tip, &contribution_hash);
        let contributor_tag = BytesN::from_array(&env, &[step as u8; 32]);
        client.record_contribution(
            &circuit_id,
            &chain_tip,
            &contribution_hash,
            &new_hash,
            &contributor_tag,
            &step,
        );
        chain_tip = new_hash;
    }
    let beacon_bound_tip = hash_pair(&env, &chain_tip, &beacon_hash);
    let parameter_hashes = hash_pair(&env, &powers_of_tau_hash, &final_zkey_hash);
    let artifacts_hash = hash_pair(&env, &parameter_hashes, &vk_hash);
    let transcript_hash = hash_pair(&env, &beacon_bound_tip, &artifacts_hash);

    client.register_transcript(
        &circuit_id,
        &transcript_hash,
        &vk_hash,
        &powers_of_tau_hash,
        &final_zkey_hash,
        &contributors,
        &beacon_hash,
    );

    let transcript = client.get_transcript(&transcript_hash);
    assert_eq!(transcript.circuit_id, circuit_id);
    assert_eq!(transcript.transcript_hash, transcript_hash);
    assert_eq!(transcript.vk_hash, vk_hash);
    assert_eq!(transcript.powers_of_tau_hash, powers_of_tau_hash);
    assert_eq!(transcript.final_zkey_hash, final_zkey_hash);
    assert_eq!(transcript.contributors_count, MIN_MPC_CONTRIBUTORS);
    assert!(transcript.verified);

    assert!(client.is_vk_attested(&vk_hash));
    assert!(client.verify_attestation(&transcript_hash, &vk_hash));

    // Non-existent VK is not attested
    let fake_vk = BytesN::from_array(&env, &[9u8; 32]);
    assert!(!client.is_vk_attested(&fake_vk));
    assert!(!client.verify_attestation(&transcript_hash, &fake_vk));
}

#[test]
#[should_panic(expected = "Error(Contract, #7)")]
fn test_register_transcript_rejects_artifact_hash_substitution() {
    let (env, registry, _) = setup_env();
    let client = TranscriptRegistryClient::new(&env, &registry);
    let circuit_id = String::from_str(&env, "vote_v1");
    let vk_hash = BytesN::from_array(&env, &[2u8; 32]);
    let powers_of_tau_hash = BytesN::from_array(&env, &[4u8; 32]);
    let final_zkey_hash = BytesN::from_array(&env, &[5u8; 32]);
    let beacon_hash = BytesN::from_array(&env, &[3u8; 32]);

    let mut chain_tip = BytesN::from_array(&env, &[0u8; 32]);
    for step in 1..=MIN_MPC_CONTRIBUTORS {
        let contribution_hash = BytesN::from_array(&env, &[step as u8 + 10; 32]);
        let new_hash = hash_pair(&env, &chain_tip, &contribution_hash);
        let contributor_tag = BytesN::from_array(&env, &[step as u8; 32]);
        client.record_contribution(
            &circuit_id,
            &chain_tip,
            &contribution_hash,
            &new_hash,
            &contributor_tag,
            &step,
        );
        chain_tip = new_hash;
    }

    let beacon_bound_tip = hash_pair(&env, &chain_tip, &beacon_hash);
    let parameter_hashes = hash_pair(&env, &powers_of_tau_hash, &final_zkey_hash);
    let artifacts_hash = hash_pair(&env, &parameter_hashes, &vk_hash);
    let transcript_hash = hash_pair(&env, &beacon_bound_tip, &artifacts_hash);
    let substituted_zkey_hash = BytesN::from_array(&env, &[6u8; 32]);

    client.register_transcript(
        &circuit_id,
        &transcript_hash,
        &vk_hash,
        &powers_of_tau_hash,
        &substituted_zkey_hash,
        &MIN_MPC_CONTRIBUTORS,
        &beacon_hash,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #4)")]
fn test_rejects_insufficient_contributors() {
    let (env, registry, _governance) = setup_env();
    let client = TranscriptRegistryClient::new(&env, &registry);

    let circuit_id = String::from_str(&env, "vote_v1");
    let transcript_hash = BytesN::from_array(&env, &[1u8; 32]);
    let vk_hash = BytesN::from_array(&env, &[2u8; 32]);
    let powers_of_tau_hash = BytesN::from_array(&env, &[4u8; 32]);
    let final_zkey_hash = BytesN::from_array(&env, &[5u8; 32]);
    let beacon_hash = BytesN::from_array(&env, &[3u8; 32]);

    // Fewer than the configured minimum must fail.
    client.register_transcript(
        &circuit_id,
        &transcript_hash,
        &vk_hash,
        &powers_of_tau_hash,
        &final_zkey_hash,
        &2u32,
        &beacon_hash,
    );
}

#[test]
fn test_record_contribution_chain() {
    let (env, registry, _governance) = setup_env();
    let client = TranscriptRegistryClient::new(&env, &registry);

    let circuit_id = String::from_str(&env, "vote_v1");
    let step0 = BytesN::from_array(&env, &[0u8; 32]);
    let contribution1 = BytesN::from_array(&env, &[11u8; 32]);
    let step1 = hash_pair(&env, &step0, &contribution1);
    let contribution2 = BytesN::from_array(&env, &[22u8; 32]);
    let step2 = hash_pair(&env, &step1, &contribution2);
    let tag1 = BytesN::from_array(&env, &[10u8; 32]);
    let tag2 = BytesN::from_array(&env, &[20u8; 32]);

    client.record_contribution(&circuit_id, &step0, &contribution1, &step1, &tag1, &1);
    client.record_contribution(&circuit_id, &step1, &contribution2, &step2, &tag2, &2);
}

#[test]
#[should_panic(expected = "Error(Contract, #10)")]
fn test_record_contribution_rejects_duplicate_contributor() {
    let (env, registry, _) = setup_env();
    let client = TranscriptRegistryClient::new(&env, &registry);
    let circuit_id = String::from_str(&env, "vote_v1");
    let zero = BytesN::from_array(&env, &[0u8; 32]);
    let contribution1 = BytesN::from_array(&env, &[11u8; 32]);
    let step1 = hash_pair(&env, &zero, &contribution1);
    let contributor_tag = BytesN::from_array(&env, &[10u8; 32]);
    client.record_contribution(&circuit_id, &zero, &contribution1, &step1, &contributor_tag, &1);

    let contribution2 = BytesN::from_array(&env, &[22u8; 32]);
    let step2 = hash_pair(&env, &step1, &contribution2);
    client.record_contribution(
        &circuit_id,
        &step1,
        &contribution2,
        &step2,
        &contributor_tag,
        &2,
    );
}

#[test]
#[should_panic(expected = "Error(Contract, #9)")]
fn test_record_contribution_rejects_skipped_step() {
    let (env, registry, _governance) = setup_env();
    let client = TranscriptRegistryClient::new(&env, &registry);
    let circuit_id = String::from_str(&env, "vote_v1");
    let zero = BytesN::from_array(&env, &[0u8; 32]);
    let contribution_hash = BytesN::from_array(&env, &[1u8; 32]);
    let new_hash = hash_pair(&env, &zero, &contribution_hash);
    let contributor_tag = BytesN::from_array(&env, &[2u8; 32]);

    client.record_contribution(
        &circuit_id,
        &zero,
        &contribution_hash,
        &new_hash,
        &contributor_tag,
        &2,
    );
}
