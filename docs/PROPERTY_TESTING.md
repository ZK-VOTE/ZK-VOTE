# Soroban contract property/invariant testing plan (#1087)

Status: scaffolding. This PR wires CI/nightly budgets and fixes the invariant
catalogue; the proptest harnesses per crate are intentionally **not** added
here (dependency installs and new test files are out of scope for this
change). Follow-up PRs add `proptest` dev-dependencies plus
`contracts/<crate>/tests/property.rs` suites that consume the budgets below.

## Invariants to model

Randomized state-machine testing generates operation sequences against an
in-memory model and asserts the contract state after every step. The catalogue
below is the contract set the harnesses must cover.

### Voting (`contracts/voting`)

- **Tally conservation**: for every (dao, proposal), the sum of per-option
  tallies never exceeds the total weight of members whose nullifier is spent;
  no tally decreases; finalized tallies are frozen.
- **No double vote / nullifier uniqueness**: a nullifier (dao, proposal,
  nullifier) can mark at most one ballot; replaying the same proof, a
  different proof with the same nullifier, or a nullifier from another
  proposal must all be rejected.
- **No vote after close**: submissions after `proposal.close_ledger` (or the
  equivalent deadline state) are rejected; generated sequences must include
  attempts that straddle the boundary.
- **Pause/halt blocks mutations**: when a halt tier (ZV-114) or pause flag is
  set, every mutating entry point returns an error and the storage diff is
  empty; reads stay available.
- **Invalid transitions**: proposal lifecycle states advance only along the
  declared transition table (draft → active → closed → tallied); any
  non-edge transition attempt is rejected, including regressions to earlier
  states.
- **Auth surface**: state-changing entry points require the expected
  `require_auth` callers (the historical `set_vk_for_depth` regression is the
  motivating case); generated callers that are not the expected identity must
  fail without a storage diff.

### Membership / SBT (`contracts/membership-sbt`, `contracts/membership-tree`)

- Commitment registration and revocation are idempotent per member; a
  commitment cannot be registered twice, and revocation followed by
  reinstatement restores exactly the prior membership view.
- Merkle-tree invariants: leaf count is monotonic between explicit rebuilds,
  every level's length halves as expected, and the published root matches a
  locally recomputed root for arbitrary insertion orders.
- Transfer/watch flows cannot produce membership state that the on-chain
  guard rejects (per-member cooldown mirrors the relayer-side rate limit).

### Token (`contracts/token`)

- Balance conservation: for arbitrary transfer sequences, the sum of balances
  plus minted/burned amounts is invariant; transfers never move more than a
  balance; approvals never authorize more than granted at any point.
- Pause blocks transfers/mints/burns with an empty storage diff.

## Harness conventions

- Use `proptest` per crate (`contracts/<crate>/tests/property.rs`); model the
  state machine in plain Rust so the same model can later back `cargo-fuzz`
  targets and the formal-verification work owned by #506.
- Print a **reproducible seed** on failure (`PROPTEST_SEED`) and rely on
  proptest shrinking to reach a minimal counterexample; persist regressions
  under `contracts/<crate>/proptest-regressions/` so reruns replay them (the
  nova-aggregator suite already follows this convention).
- Keep generated cases bounded per run; budgets are environment-driven (see
  below) so the same suite serves CI and nightly.

## Budgets wired in this change

- CI (`.github/workflows/ci.yml`, Rust Contracts job): bounded property runs
  for the voting, membership-sbt and token crates with
  `PROPTEST_CASES=256` and a fixed `PROPTEST_SEED` for reproducibility. Until
  the per-crate suites land, these invocations match zero tests and stay
  green; the wiring is the deliverable here.
- Nightly (`.github/workflows/nightly-stress.yml`): the same crates with a
  larger budget (`PROPTEST_CASES=10000`) and nightly-only seed sweep.
- Backend/fast-check suites (`npm run test:property`) keep their existing
  bounded CI budget and fixed `FAST_CHECK_SEED`; nightly stress already runs
  them with the same larger-case convention.
