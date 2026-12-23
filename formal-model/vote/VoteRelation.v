From Coq Require Import Arith.PeanoNat Lists.List Lia.
Import ListNotations.

(**
  Application-level relation corresponding to circuits/vote_template.circom.

  This file deliberately does not axiomatize a proof of Poseidon, Circom's
  compiler, R1CS satisfaction, Groth16, or Soroban's pairing host function.
  Poseidon and Merkle membership are parameters so that the logical wiring
  obligations can be stated without pretending those cryptographic relations
  have been proved here. See formal-model/VOTE-CIRCUIT-COVERAGE.md.
*)
Module VoteRelation.

Definition fr_modulus : nat :=
  21888242871839275222246405745257275088548364400416034343698204186575808495617.
Definition word32_modulus : nat := 2 ^ 32.
Definition vote_depth : nat := 18.
Definition commitment_domain_tag : nat :=
  19666041591797403834655481403982443037438503980743793537655983658411276515161.

Record public_inputs := {
  root : nat;
  nullifier : nat;
  dao_id : nat;
  proposal_id : nat;
  vote_choice : nat;
  num_candidates : nat
}.

Record private_witness := {
  secret : nat;
  salt : nat;
  blinding_factor : nat;
  path_elements : list nat;
  path_indices : list nat
}.

Parameter poseidon4 : nat -> nat -> nat -> nat -> nat.
Parameter poseidon3 : nat -> nat -> nat -> nat.
Parameter merkle_member : nat -> list nat -> list nat -> nat -> Prop.

Definition in_fr (x : nat) : Prop := x < fr_modulus.
Definition bit (x : nat) : Prop := x = 0 \/ x = 1.
Definition path_bits_valid (indices : list nat) : Prop := Forall bit indices.
Definition path_values_in_fr (values : list nat) : Prop := Forall in_fr values.

Definition vote_relation (p : public_inputs) (w : private_witness) : Prop :=
  in_fr (root p) /\
  in_fr (nullifier p) /\
  in_fr (dao_id p) /\
  in_fr (proposal_id p) /\
  in_fr (vote_choice p) /\
  in_fr (num_candidates p) /\
  in_fr (secret w) /\
  in_fr (salt w) /\
  in_fr (blinding_factor w) /\
  path_values_in_fr (path_elements w) /\
  length (path_elements w) = vote_depth /\
  length (path_indices w) = vote_depth /\
  0 < nullifier p /\
  vote_choice p < word32_modulus /\
  num_candidates p < word32_modulus /\
  vote_choice p < num_candidates p /\
  path_bits_valid (path_indices w) /\
  nullifier p = poseidon3 (secret w) (dao_id p) (proposal_id p) /\
  merkle_member
    (poseidon4 commitment_domain_tag (secret w) (salt w) (blinding_factor w))
    (path_elements w) (path_indices w) (root p).

Theorem vote_choice_range_sound p w :
  vote_relation p w -> vote_choice p < num_candidates p.
Proof. unfold vote_relation; tauto. Qed.

Theorem invalid_vote_choice_rejected p w :
  num_candidates p <= vote_choice p -> ~ vote_relation p w.
Proof. unfold vote_relation; intuition lia. Qed.

Theorem candidate_values_fit_u32 p w :
  vote_relation p w ->
  vote_choice p < word32_modulus /\ num_candidates p < word32_modulus.
Proof.
  unfold vote_relation; tauto.
Qed.

Theorem nullifier_nonzero p w :
  vote_relation p w -> nullifier p <> 0.
Proof.
  unfold vote_relation.
  intros H Hzero.
  intuition lia.
Qed.

Theorem nullifier_is_bound_to_election p w :
  vote_relation p w ->
  nullifier p = poseidon3 (secret w) (dao_id p) (proposal_id p).
Proof.
  unfold vote_relation; tauto.
Qed.

Theorem mismatched_nullifier_rejected p w :
  nullifier p <> poseidon3 (secret w) (dao_id p) (proposal_id p) ->
  ~ vote_relation p w.
Proof. unfold vote_relation; intuition. Qed.

Theorem eligibility_requires_membership p w :
  vote_relation p w ->
  merkle_member
    (poseidon4 commitment_domain_tag (secret w) (salt w) (blinding_factor w))
    (path_elements w) (path_indices w) (root p).
Proof.
  unfold vote_relation; tauto.
Qed.

Theorem ineligible_witness_rejected p w :
  ~ merkle_member
    (poseidon4 commitment_domain_tag (secret w) (salt w) (blinding_factor w))
    (path_elements w) (path_indices w) (root p) ->
  ~ vote_relation p w.
Proof. unfold vote_relation; intuition. Qed.

Theorem merkle_path_indices_are_boolean p w :
  vote_relation p w -> path_bits_valid (path_indices w).
Proof.
  unfold vote_relation; tauto.
Qed.

(**
  Duplicate prevention is a protocol/storage property, not a circuit
  constraint. The contract's election-scoped nullifier set is modeled as a
  precondition here; the circuit relation alone cannot establish uniqueness.
*)
Definition protocol_accepts (p : public_inputs) (w : private_witness)
    (used_votes : list (nat * nat * nat)) : Prop :=
  vote_relation p w /\
  ~ In (dao_id p, proposal_id p, nullifier p) used_votes.

Theorem accepted_nullifier_not_previously_used p w used :
  protocol_accepts p w used ->
  ~ In (dao_id p, proposal_id p, nullifier p) used.
Proof. intros [_ Hunused]; exact Hunused. Qed.

Theorem duplicate_vote_rejected p w used :
  In (dao_id p, proposal_id p, nullifier p) used ->
  ~ protocol_accepts p w used.
Proof. intros Hin [_ Hunused]; contradiction. Qed.

Definition valid_modeled_instance (p : public_inputs) : Prop :=
  exists w, vote_relation p w.

Theorem modeled_completeness_is_witness_relative p w :
  vote_relation p w -> valid_modeled_instance p.
Proof. intros H; exists w; exact H. Qed.

End VoteRelation.