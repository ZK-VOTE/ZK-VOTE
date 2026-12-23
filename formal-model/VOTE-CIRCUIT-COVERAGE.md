# Vote Circuit Formal Coverage and Limitations

**Status:** Coq model and CI gate added; proof execution has not been run in this change.

## Relation inputs and mapping

`VoteRelation.v` models the six public inputs from `circuits/vote.circom` in
their declared order: `root`, `nullifier`, `daoId`, `proposalId`, `voteChoice`,
`numCandidates`. The private witness contains `secret`, `salt`,
`blindingFactor`, `pathElements`, and `pathIndices` from
`circuits/vote_template.circom`.

| Circom signals / relation | Coq representation | Current coverage |
|---|---|---|
| BN254 scalar field signal domain | `in_fr` and `fr_modulus` | Predicate only; no Coq finite-field implementation |
| 32-bit `voteChoice`, `numCandidates` | `< 2^32` predicates | Proved relative to the modeled relation; circuit guards are `Num2Bits(32)` |
| Candidate selection | `voteChoice < numCandidates` | Proved as a relation consequence; circuit guard is `LessThan(32)` plus explicit input decompositions |
| Non-zero nullifier | `0 < nullifier` | Proved from the relation; circuit uses `IsZero` output constrained to zero and the contract independently rejects zero |
| Nullifier/election binding | `nullifier = Poseidon(secret, daoId, proposalId)` | Equality wiring represented; Poseidon semantics are a parameter |
| Commitment and eligibility | `Poseidon(DOMAIN_TAG, secret, salt, blindingFactor)` followed by Merkle membership at `root` | Relation represented; Poseidon and Merkle membership semantics are parameters |
| Merkle direction bits | `Forall bit pathIndices` | Proved from the relation; Circom constrains each path index with `x(x-1)=0` |
| Duplicate vote prevention | Protocol acceptance requires nullifier absent from election-scoped used set | Explicitly modeled as a protocol precondition, not a circuit property |

## Theorems and completeness boundary

The checked propositions are deliberately limited to consequences of the
defined `vote_relation`: candidate ordering and 32-bit ranges, nullifier
non-zero and election binding, Merkle membership, and boolean path indices.
`modeled_completeness_is_witness_relative` says that an already-satisfying
modeled witness establishes existence for that same modeled public instance.
It is **not** an existence theorem for every protocol-valid vote, and does not
prove that Circom can construct a witness for every intended vote.

These proofs are mathematical proofs about the Coq predicate only. They are
not a machine-checked proof of the Circom compiler output, the R1CS relation,
Poseidon, the BN254 field implementation, Groth16, the verification key, or the
Soroban host pairing function. In particular, Coq's `nat` predicate does not
implement modular BN254 field arithmetic.

## Correspondence guard

`scripts/ci/check-vote-circuit-correspondence.mjs` verifies the declared
public-input order and source fragments for the named signal/constraint
connections, requires a compiled `vote.r1cs`, and emits SHA-256 values for the
wrapper, template, Coq model, R1CS, and generated witness WASM. CI retains
those artifacts for review.
This guards obvious drift and makes the precise inputs reviewable. The hashes
do not establish semantic equivalence and the script does not parse or prove
the R1CS constraints. A change to `vote.circom`, `vote_template.circom`,
`merkle_tree.circom`, or their hash/comparator dependencies requires review of
this mapping and the Coq model.

## Underconstraint review performed from source

The vote template now explicitly range-constrains the two 32-bit comparator
inputs and rejects a zero nullifier, matching the contract's nullifier policy.
Merkle path direction bits are already boolean-constrained; root and nullifier
outputs are equality-bound to the Merkle and Poseidon components; all
commitment hash inputs are assigned. This is a source review, not a review of a
generated R1CS or witness-uniqueness analysis. Unreviewed includes and compiler
semantics remain outside the conclusion.

## Cryptographic and deployment assumptions / external work

- Poseidon collision/preimage resistance and exact Circom/on-chain parameter
  parity are assumed, not proved here.
- Merkle membership is represented by a predicate; its hash implementation,
  empty-tree convention, and on-chain root history are not proved by Coq.
- The contract's election-scoped nullifier storage enforces uniqueness only
  when the deployed contract code and state are the expected ones.
- Groth16 knowledge soundness, trusted-setup integrity, subgroup checks, point
  encodings, field serialization, and Soroban host pairing behavior are not
  proved by this application-relation model.
- The change adds circuit constraints. Existing proving/verification artifacts
  and deployed verification keys must not be assumed compatible. A versioned
  circuit build, trusted setup / ceremony review, exact VK comparison, contract
  registration, and testnet verification are required before rollout. Those
  external artifacts and deployment evidence are not present in this change.
- CI invokes `coqc` and compiles the circuit, but this implementation workflow
  intentionally did not execute either gate.