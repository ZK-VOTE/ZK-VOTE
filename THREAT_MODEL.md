# Threat Model (DaoVote)

Scope: current multi-tenant Soroban contracts (registry, membership-sbt, membership-tree, voting), JS relay, and Circom/Groth16 stack. Focus on relay/admin adversaries; users interact via a relayer to preserve anonymity.

## Actors & Trust

- **Users (members)**: generate secrets locally; rely on relay for submission; do not trust relay with identity.
- **Relay (honest-but-curious)**: sees request metadata but is expected not to tamper; cannot access user wallet keys.
- **Relay (malicious)**: may drop/delay/reorder/alter submissions; holds its own key to sign transactions.
- **Contract admin (per DAO)**: can set VK, manage membership (via SBT/tree), and create proposals; not trusted with anonymity or vote integrity beyond defined controls.
- **Chain validators**: assumed honest in execution; P25 host functions enforce cryptography.
- **Financial abuse actor (NEW - SPIKE-147)**: attempts wash payments, structuring, mule convergence, or rapid cycling through `/pay`, `/pay/batch`, `/ramp` endpoints to launder funds, farm rewards, or evade thresholds. Operates at metadata level (payment timing, amounts, destinations) without accessing vote linkage.
- **KYC data leakage actor (NEW - SPIKE-146)**: attempts to deanonymize voters by correlating anchor KYC data (from `/ramp` flows) with voting activity. Targets over-collected identity data, verbose anchor responses, or cross-subsystem joins (ramp identity ↔ ballot commitments).

## What Relays Learn / Can Do

- **Can learn**: IP/headers/timing, daoId/proposalId/choice/nullifier/root/commitment/proof (from POST body), relayer account balance. Nullifier is per (dao, proposal), so a relay can link retries for the same vote but not map to a member without off-chain identifiers.
- **Cannot learn**: member identity or secret; which leaf in tree corresponds to the proof; voter’s wallet address (relay pays fees).
- **Can do (malicious)**: drop or delay submissions; replay the same payload (contract rejects reused nullifier); submit malformed tx to cause failure; front-run ordering of votes (tally unaffected because votes are additive); censor specific nullifiers by withholding.
- **Cannot do (malicious)**: forge a different vote/choice without an updated proof (pairing check fails); bypass root/nullifier checks; cast votes without valid proof; read on-chain secrets (none stored).

## What Contract Admins Learn / Can Do

- **Can learn**: proposal metadata, tallies, events (nullifier values are public on-chain), membership state they already manage. No access to secrets.
- **Can do**: set/rotate VK for their DAO; create proposals; mint/revoke/reinstate SBTs via membership contracts; initialize tree params per DAO; emit events; pause new proposals by withholding VK; choose vote mode (Fixed/Trailing) when creating proposals.
- **Cannot do**: see voter identities; override votes or edit tallies (no admin entrypoint); accept proofs without proper VK/root/nullifier checks; change VK for an existing proposal (vk_hash is snapshotted and enforced); bypass nullifier replay protection.
- Nullifier domain separation: circuit expects `nullifier = H(secret, dao_id, proposal_id)`; on-chain storage keyed by `(dao_id, proposal_id, nullifier)` to prevent reuse across proposals/DAOs. Election identity is `(dao_id, proposal_id)` — never a flat global `NullifierUsed(hash)` map (issue #64). Legacy global entries, if any, migrate via `migrate_nullifier`. Backend nullifier queries must include both election IDs (`GET /nullifier/:daoId/:proposalId/:nullifier`).

## Code Alignment Checks (current repo)

- `contracts/voting/src/lib.rs`: no admin override path; nullifier checked first; VK hash snapshotted per proposal; root checks enforce snapshot/trailing rules; proof verification bound to public signals (dao/proposal/root/nullifier/choice/commitment); set_vk gated by registry admin.
- `contracts/membership-*`: SBT gating and tree registration restrict membership actions to admin + members per DAO; no entrypoints expose commitments or secrets beyond events with roots/nullifiers.
- Backend: relay receives full vote payload and logs processing lines; does not require user keys; health/ready endpoints expose relayer address/contract IDs only when auth is provided; input validation guards hex/field bounds/all-zero proofs.

## Assumptions & Residual Risks

- Users trust that relay will not log/link IPs to nullifiers; current code logs processing messages and returns detailed simulation errors (could correlate attempts).
- Censorship is possible by a malicious relay (dropping votes) or admin (revoking members, withholding VK); anonymity remains but availability can be impacted.
- Nullifiers are public on-chain; reuse across proposals/DAOs is prevented but nullifier values can be correlated by observers for the same proposal (expected).
- **Nullifier Collision Risk (Issue #531)**: Current nullifier formula `Poseidon(secret, daoId, proposalId)` assumes `daoId` values are never reused. If a DAO is deleted and a new DAO reuses the same `daoId`, nullifier collisions could occur. Mitigation: (1) Avoid deleting DAOs, (2) Use large random daoId values, (3) Future fix will add epoch parameter. See `ISSUE_531_NULLIFIER_EPOCH_ANALYSIS.md` for detailed solution.
- Timing/ordering leakage: observers (including relay) can see when votes land; no batching/cover traffic today.
- Admin can select vote_mode to broaden eligibility (Trailing) or limit (Fixed); this is intentional but should be documented per proposal.

## Root History Eviction (MAX_ROOTS = 30)

The membership-tree contract maintains a FIFO history of the last 30 Merkle roots per DAO. When membership changes occur (adds/removes), old roots are evicted.

**Operational Impact:**

- **Fixed mode**: Proposals store `eligible_root` at creation. If this root is evicted before all members vote, the `root_ok` check may fail even for eligible members. However, Fixed mode stores the root value directly in the proposal, so this primarily affects the contract's ability to verify the root is still in history.
- **Trailing mode**: Proofs must use a root from the current history (last 30). Members who cached proofs with old roots will be unable to vote once their root is evicted.

**Guidance for DAOs:**

- DAOs with frequent membership changes (>30 changes during a proposal's voting period) may strand some voters.
- Consider proposal duration vs. expected membership change rate.
- Frontend should warn when root age approaches the eviction threshold and show the current anonymity set size to contextualize the risk.
- For high-activity DAOs, consider shorter voting windows or coordinating membership changes.

## Fixed Mode Revocation Semantics (Intentional Behavior)

In **Fixed mode**, a proposal's eligible root is snapshotted at proposal creation time. This has an important security implication:

**Behavior**: A member who is revoked (SBT burned, commitment removed from tree) AFTER a Fixed-mode proposal is created can still vote on that proposal if:

1. They cached a valid ZK proof generated before revocation
2. The proof uses the `eligible_root` stored in the proposal
3. Their nullifier hasn't been used

**Rationale**: This is intentional for voter privacy. If revoked members couldn't vote on already-open proposals, the admin could determine who has/hasn't voted by timing revocations. The Fixed mode snapshot provides a consistent eligibility boundary.

**Contrast with Trailing Mode**: In Trailing mode, the contract also checks `min_root` (the root at which the member was added). This ensures revoked members cannot vote even on older proposals, because their `min_root` will be invalidated when they're removed. Trailing mode provides stronger revocation guarantees at the cost of some privacy (admin can influence eligibility mid-proposal by revoking members).

**Frontend disclosure (issue #347)**: The frontend surfaces these revocation semantics to users — the vote-mode picker when creating a proposal, a revocation-semantics explainer in the vote dialog, and an eligibility preview on the proposal page — so the "documented per proposal" guidance above is reflected in the product UI.

## BN254 Public Signal Constraints

All public signals passed to Groth16 verification **must** be less than the BN254 scalar field modulus (Fr):

```
r = 21888242871839275222246405745257275088548364400416034343698204186575808495617
  = 0x30644e72e131a029b85045b68181585d2833e84879b9709143e1f593f0000001
```

**Why This Matters:**

When public signals are converted to field elements (`Fr::from(x)`), values ≥ r are reduced modulo r. This creates a critical vulnerability:

- If `nullifier = r + 1` is submitted, it's stored as `r + 1` in storage but verifies as `1` in the pairing check
- An attacker could submit `nullifier = 1` for a second vote - different storage key but same proof verification
- This bypasses double-vote protection

**Validation in Contracts:**

Both voting and comments contracts validate **all** public signals using the shared `zkvote_groth16::assert_in_field()` helper:

```rust
// contracts/zkvote-groth16/src/lib.rs
pub fn assert_in_field(env: &Env, value: &U256) {
    if !is_in_field(env, value) {
        panic_with_error!(env, Groth16Error::SignalNotInField);
    }
}
```

**Vote Circuit Public Signals (6 total, in verifier order):**

1. `root` - Merkle tree root, must be < r
2. `nullifier` - Must be non-zero AND < r
3. `dao_id` - DAO identifier (u64, always < r)
4. `proposal_id` - Proposal identifier (u64, always < r)
5. `vote_choice` - Candidate index; constrained to 32 bits and `< num_candidates`
6. `num_candidates` - Candidate count; constrained to 32 bits and bound to the election configuration

The canonical public-input order is `[root, nullifier, daoId, proposalId,
voteChoice, numCandidates]`. `voteChoice` is not generally boolean for a
multi-candidate proposal. The circuit also constrains the 32-bit integer ranges
of `voteChoice` and `numCandidates`; the contract independently validates the
proof signals and election values.

## Verification boundaries for circuit soundness

The verification layers have distinct responsibilities:

| Layer | Responsibility | Not established by this layer |
|---|---|---|
| TLA+ | System transitions, state invariants, protocol/liveness model | Circom arithmetic constraint soundness |
| Coq | Explicit properties of the modeled vote relation | Equivalence to compiled R1CS, Poseidon, or Groth16 |
| Circom/R1CS | Compiled circuit constraints and signal layout | Intended policy correctness from compilation alone |
| Groth16 | Proof verification against a specific VK and public inputs | That the circuit relation matches policy |
| Soroban | On-chain proof, state, and authorization enforcement | Correct deployment/VK provenance without artifact verification |
| Integration tests | Exercised end-to-end topology and failure behavior | Unbounded mathematical correctness |
| Monitoring | Operational detection | Prevention or formal proof |

See `formal-model/VOTE-CIRCUIT-COVERAGE.md` for exact Coq coverage, source
mapping, and limitations. Existing TLA+ results must not be described as proof
of the vote circuit's constraints.

**Backend Validation:**

The backend also validates field bounds before submitting to the contract. See `backend/src/validation/schemas.ts` for Zod schemas that check hex string length and prevent all-zero proofs.

**Frontend Validation:**

Use the validation helpers in `frontend/src/types/index.ts`:

```typescript
import {
  assertValidFieldElement,
  assertValidNullifier,
  BN254_FR_MODULUS,
} from "@/types";

// Validates value < BN254_FR_MODULUS
assertValidFieldElement(root, "root");

// Validates non-zero AND < BN254_FR_MODULUS
assertValidNullifier(nullifier);
```

## Coercion Resistance (#96)

**Threat:** A coercer forces a voter to reveal their identity secret and vote for a specific candidate. With deterministic credentials the coercer can then verify the voter complied.

**Mitigation — Fake (Panic) Credentials:**
The client exposes `generateFakeZKCredentials()` (`frontend/src/lib/zk.ts`). This produces a structurally valid credential pair (random secret + salt → Poseidon commitment) that the voter can "reveal" to the coercer. The resulting ZK proof passes the circuit but is rejected on-chain because the fake commitment is not in the membership Merkle tree.

**Properties:**

- The coercer cannot distinguish a fake credential from a real one without access to the membership tree.
- The voter's real credential (derived deterministically from their wallet signature) remains usable after the coercion ends.
- Re-voting: because nullifiers are per `(dao_id, proposal_id)`, a voter who submitted a coerced vote with a _real_ credential cannot vote again. Full JCJ coercion resistance requires a separate re-voting window; this implementation covers the fake-credential generation step only.

**Residual Risks:**

- If the coercer holds the voter's wallet, they can derive the real credential directly — fake credentials only help when the coercer asks the voter to "sign and show" rather than holding the device.
- Full re-voting protection (latest vote overrides earlier) requires on-chain support not yet implemented.
- A voter who panics and uses a fake credential still loses their effective vote (the nullifier slot for real credentials remains open, but they must re-vote with the real credential before the deadline).

**Planned — Full JCJ Integration:**

- Registrar-side filtering to strip fake-commitment votes from the tally.
- Re-voting window so the real vote can override a coerced submission.
- "Panic mode" UI button in `VoteModal` to switch to fake credentials before signing.

## Vote-to-Earn Claim & Sybil Bounds (GrantFox Impact: Core feature)

Scope addition: `contracts/rewards`, `circuits/claim.circom`, `backend/src/routes/claim.ts` (`POST /api/v1/claim`), frontend `Claim` flow via `zkproof.ts`/`claimQueries.ts`.

### Architecture choice: thin rewards crate vs token extension

Requirement allowed "extend token or thin rewards crate — document choice". We chose **thin rewards crate** (`contracts/rewards`):

- **Isolation**: Token (SEP-41) upgrade risk avoided; rewards is a minimal treasury ledger (`Treasury(dao_id)`, `RewardAmount(dao_id)`) with no mint/transfer override.
- **Verifiability**: Single `claim()` entrypoint with 5 public signals `[root, voteNullifier, claimNullifier, daoId, proposalId]`; easier to audit than a token with mixed concerns.
- **Composability**: Can back any asset (native XLM, SEP-41, off-chain settlement) via `ClaimEvent`; if a DAO wants on-token mint, deployer can wire `ClaimEvent` → token `mint` off-chain or copy this module into `contracts/token`.
- See `contracts/rewards/src/lib.rs` header and `contracts/rewards/README.md`.

### Claim circuit (vote-family) & double-claim resistance

`circuits/claim.circom` (depth 18, same as vote) proves:

1. `commitment = Poseidon(secret, salt)` is in Merkle tree at `root` (private path, public root).
2. `voteNullifier = Poseidon(secret, daoId, proposalId)` — identical derivation to `vote.circom`; on-chain must be **used** (`voting.is_nullifier_used`).
3. `claimNullifier = Poseidon(secret, daoId, proposalId, CLAIM_TAG)` — **domain-separated** from vote nullifier.
   - `CLAIM_TAG = 427020085613` = `0x636c61696d` = ascii("claim"), Poseidon arity 4 vs vote arity 3.
   - Publicly stored as `ClaimNullifier(dao_id, proposal_id, claimNullifier) -> bool`; second claim with same `claimNullifier` panics `ClaimNullifierUsed` (error #5).
   - Unlinkability: observer sees both nullifiers on-chain but cannot correlate them without `secret`; Poseidon is a random oracle over BN254 Fr.
4. No vote choice — reward is per-voter, not per-choice (prevents bribery via amount correlation).

Public signals (5): `root`, `voteNullifier`, `claimNullifier`, `daoId`, `proposalId`; IC length 6. All validated `< r` and non-zero before any state read (mod-reduction attack prevention). Proof verification: `e(-A,B)*e(alpha,beta)*e(vk_x,gamma)*e(C,delta)=1` via `zkvote_groth16::verify_groth16`.

**On-chain gate (`rewards::claim`)**:

```
assert_in_field(root, voteNullifier, claimNullifier);
require !is_claimed(claimNullifier);
require voting.is_nullifier_used(voteNullifier); // only voters
require root_valid per VoteMode (Fixed: == eligible_root, Trailing: root_ok && idx >= earliest && idx >= min_valid);
require treasury >= reward;
verify Groth16([root, voteNullifier, claimNullifier, daoId, proposalId]);
mark claimed, debit treasury, increment counts, emit ClaimEvent
```

Any failure reverts; replay of `claimNullifier` always fails even with fresh proof (storage key collision).

### Sybil bounds

Grants require explicit Sybil mitigation for rewards; we enforce a **layered defense** (on-chain caps + policy gates + relayer limits). No single layer is sufficient.

#### 1. SBT-age gating (policy + optional on-chain window)

- **Threat**: Attacker mints many SBTs immediately before proposal, votes, claims.
- **Mitigation**:
  - _Policy_: DAO `membership_open = false` by default; admin vets members. For open DAOs, frontend + docs require **SBT age ≥ 7 days** before `proposal.created_at` to be eligible for rewards. Relayer can be configured to check `registry.get_dao` + `membership_sbt` mint timestamp (if available) and reject claims from fresh SBTs with `Sybil: SBT too recent`.
  - _Future on-chain_: `membership_sbt` stores `MintedAt(dao_id, address) -> timestamp`; `rewards::claim` would require `now - minted_at >= MIN_SBT_AGE`. Not yet active to avoid breaking existing DAOs without timestamps; documented as next hardening.
- **Residual**: If DAO keeps `membership_open = true` and `MIN_SBT_AGE = 0`, Sybil is higher — admin is advised to close membership or fund small pools (see funding caps).

#### 2. Quadratic / funding caps (on-chain)

Rewards are **flat per voter** (not per token weight) to avoid whale amplification, but flat rewards are Sybil-vulnerable; we bound total exposure:

- `MAX_REWARD_PER_CLAIM = 10_000 * 1e7` (10k tokens, 7 decimals) — enforced in `set_reward`.
- `MAX_FUNDING_CAP = 1_000_000_000 * 1e7` (1B tokens) — enforced in `fund_treasury`; cumulative `Treasury(dao_id)` cannot exceed cap.
- `DEFAULT_REWARD = 100 * 1e7` — used if `RewardAmount` not set; keeps default low.
- Per-proposal accounting: `ClaimedCount(dao_id, proposal_id)` and `TotalClaimed(dao_id)` allow off-chain monitoring of Sybil spikes; admin can pause funding (stop `fund_treasury`) if claim rate anomalous.
- **QV variant** (documented for future): If DAO wants stake-weighted rewards, replace flat reward with `reward = sqrt(stake) * base` and fund cap `Σ sqrt(stake) * base ≤ cap`; current flat version is equivalent to QV with `stake = 1` per SBT (one-person-one-vote).

Funding caps are **per DAO** — compromise of one DAO treasury does not affect others.

#### 3. Relayer anonymity + rate limits

- `POST /api/v1/claim` sits behind `claimLimiter` (10/min/IP, hashed IP via SHA256), same as `voteLimiter`; prevents burst Sybil via single IP.
- Relayer never requires voter `Address` or wallet signature for claims; only `daoId, proposalId, voteNullifier, claimNullifier, root, proof`. No linkage to on-chain account in request logs (logs use `daoId/proposalId` only, proof redacted).
- Simulation errors are coarse-grained (`Reward already claimed`, `Vote not found`) to avoid leaking which nullifier was used.

#### 4. Funding caps vs Sybil profit

With flat reward `R` and cap `C`, attacker needs `N = floor(C / R)` Sybil identities to drain pool. With `C = 1e6 * 1e7`, `R = 100 * 1e7`, `N = 10,000`. At `R=10` (smaller rewards), `N=100,000`. Combined with SBT-age + admin vetting, cost to create 10k vetted SBTs exceeds reward.

Admin guidance per DAO (documented for frontend tooltip):

- For high-value pools (>1M), set `membership_open=false` and vet members manually.
- For open pools, set `R ≤ 50` and `C ≤ 100k * R`; monitor `ClaimedCount`.
- Consider shortening proposal lifetime if membership churn >30 roots (eviction risk; see Root History).

### Anonymity preservation (claim)

- Commitment remains private (computed inside circuit).
- Vote and claim nullifiers are unlinkable without `secret`; contract checks vote nullifier **used** but does not link claimer address.
- Relayer route `/api/v1/claim` uses same anonymity set as `/vote` (relayer key pays fee); no `require_auth` on claimer.
- No additional PII in `ClaimEvent` beyond nullifiers (already public for votes).

### Code alignment — claim

- `circuits/claim.circom`: Poseidon(4) with `CLAIM_TAG`, root === merkleProof.root, voteNullifier === Poseidon3, claimNullifier === Poseidon4.
- `contracts/rewards/src/lib.rs`: field checks first, `ClaimNullifierUsed` before cross-contract call, `NotVoted` via `is_nullifier_used`, root checks mirror `voting` (Fixed/Trailing), `TreasuryInsufficient` before proof verify, `VerifyOverride` for tests.
- `backend/src/routes/claim.ts`: `POST /api/v1/claim` + alias `/claim`, `GET /api/v1/claim/status/*`, `GET /api/v1/claim/treasury/*`; validates BN254 fields, rejects all-zero proof, generic error mode respects `RELAYER_GENERIC_ERRORS`.
- `frontend/src/lib/zkproof.ts`: `generateClaimProof`, `calculateClaimNullifier`, `calculateVoteNullifier`.
- `frontend/src/components/ClaimRewards.tsx` + `frontend/src/queries/claimQueries.ts` use `relayerFetch("/api/v1/claim", ...)`.

## Privacy-Preserving Analytics (#306)

Scope addition: on-chain homomorphic accumulation in `contracts/threshold-crypto`
(`submit_analytic_contribution`, `analytics_aggregate`, `analytics_min_cohort`,
`init_analytics`), backend service `backend/src/services/privacy-analytics.ts`

- `backend/src/routes/analytics.ts`, migration `004_add_privacy_analytics`, and
  frontend `AnalyticsPanel` (`frontend/src/components/AnalyticsPanel.tsx`,
  `analyticsCrypto.ts`, `frontend/src/queries/analyticsQueries.ts`).

**Goal**: compute turnout / participation aggregates (e.g. how many members
contributed to a round) **without leaking which member contributed** to indexers or
observers, and without revealing any single contribution.

### Cryptographic design

Analytics use an **ElGamal ciphertext over BN254 G1**. Each contributor submits
`(c1, c2) = (r·G, m·G + r·Y)` where `m ∈ {0,1}` is their contributed value
(1 = participated), `Y` is the DAO's joint public key, and `r` is fresh
per submission.

- **Homomorphic accumulation (off-chain, tested)**: contributions are summed via
  point addition so the stored value is always the _sum_
  `(Σ c1, Σ c2) = (R·G, (Σm)·G + R·Y)`. Any single intermediate sum is a valid
  encryption of the running total, never a contributor's own ciphertext, so an
  indexer reading the aggregate at any time learns nothing about any individual
  `m_i`. See `homomorphicAdd` / `thresholdDecryptAggregate` in
  `backend/src/services/privacy-analytics.ts`.
- **On-chain register (tested, real host crypto)**: the threshold-crypto contract
  holds the _aggregate only_ and accumulates with the Soroban `bn254_g1_add` host
  function. It never stores per-contributor plaintext. A contributor may submit at
  most once per `(dao_id, round_id)`.
- **Threshold decrypt of aggregate only**: there is no key enabling plaintext
  recovery of any single contribution. Decryption recovers only `Σm` after enough
  key shares combine, and only once the **privacy budget** is met.

### Privacy budget (`min_cohort`)

Before any aggregate may be decrypted, at least `minimum_cohort` contributions
must be present (configured via `init_analytics`, checked in the contract's
`analytics_aggregate` gate). This prevents an observer from decrypting an
aggregate of one or two contributions and thereby singling out a voter. Counts
(`analytics_count`) are public — they do not reveal identities.

### Threat note

- **Indexer/observer learns**: only `Σm` after cohort is met (and only via
  threshold-decryption). Aggregate counts are public. No per-voter `m_i`.
- **Cannot learn**: which contributor submitted what; the value of any single
  contribution; the timely aggregate while below `min_cohort`.
- **Contract admin**: can set/rotate the joint key and the cohort, but gains no
  plaintext linkage to a member unless a full threshold of shares colludes.
- **Threshold collusion**: the standard risk applies — if `t` of `n` share-holders
  collude, they can decrypt the _aggregate_. This leaks only `Σm`, not per-voter
  values, so the exposure is bounded to overall turnout.
- **Double-counting**: prevented per contributor per round on-chain; off-chain the
  service replaces a prior round's row on re-submission for the same DAO.
- **Residual**: the ElGamal discrete-log lookup for `Σm` (solving `x` where
  `x·G = Σm·G`) assumes `Σm` is small (bounded by cohort / DAO size), which holds
  because contributions are single-bit; the scheme deliberately does not try to
  hide the _total count_ from a threshold decryptor, only from indexers without a
  threshold. On-chain and off-chain homomorphic surfaces are independently tested
  against the same BN254 primitives.

## Next Hardening Steps

- Relay: structured logging with redaction; configurable log retention; coarser error responses; optional cover traffic/backoff to reduce correlation; explicit anti-censorship monitoring (missing votes vs submissions).
- Contracts: coarse error codes to avoid fine-grained leakage; optional per-contract versioning + upgrade events; ensure membership/admin checks stay isolated.
- Ops: monitor relayer availability; document user guidance (do not mix identifiable transactions around anonymous voting).

## Post-Quantum Risk Assessment & Hybrid Defense Model (Issue #115)

### Quantum Threat Vectors to ZKVote Primitives

Quantum computing presents two distinct threat paradigms for cryptographic systems:

1. **Shor's Algorithm ($O(n^3)$ Polynomial Time Breakdown)**:
   - **Target**: Discrete Logarithm Problem (DLP) over elliptic curves (BN254 curve, pairing-based Groth16 zk-SNARKs).
   - **Impact**: Shor's algorithm completely breaks BN254 curve discrete logarithm and pairing security.
   - **System Property at Risk**: **Long-Term Vote Privacy & Voter Anonymity**. An adversary with a quantum computer can solve the discrete log of published Groth16 proofs or commitment signatures, recovering the underlying voter secrets and opening historical vote choices recorded on-chain.
   - **Soundness Impact**: An attacker could forge Groth16 proofs without possessing valid Merkle membership branches, violating soundness.

2. **Grover's Algorithm ($O(\sqrt{N})$ Quadratic Speedup)**:
   - **Target**: Cryptographic hash functions (Poseidon, SHA-256, SHA3-256).
   - **Impact**: Grover's algorithm reduces preimage and collision resistance strength by half (e.g. 256-bit hash has ~128-bit quantum security).
   - **System Property at Risk**: Minimal risk if output size is $\ge 256$ bits. Poseidon-256 and SHA3-256 maintain 128-bit post-quantum security against Grover's algorithm, which remains practically infeasible to attack.

### System Property Risk Matrix

| System Property                    | Primitive Used                          | Quantum Vulnerability                           | Shor/Grover Risk Level   | Hybrid / PQ Defense               |
| :--------------------------------- | :-------------------------------------- | :---------------------------------------------- | :----------------------- | :-------------------------------- |
| **Vote Choice Confidentiality**    | BN254 Groth16 Proof                     | Broken by Shor's algorithm                      | **CRITICAL (Long-term)** | Hybrid Hash Commitment + STARKs   |
| **Voter Anonymity / Leaf Privacy** | Poseidon Merkle Tree + BN254            | BN254 broken by Shor's; Poseidon ~128-bit PQ    | **HIGH**                 | Post-Quantum SHA3 Merkle Layer    |
| **Double-Voting Prevention**       | Nullifier Hash ($H(secret, dao, prop)$) | Dependent on Poseidon hash collision resistance | **LOW**                  | 256-bit PQ Nullifier ($H_{SHA3}$) |
| **On-chain Tally Soundness**       | Soroban Smart Contract Verification     | Groth16 verifier broken by Shor's               | **HIGH (Future)**        | STARK / FRI Proof Verifier        |

### Hybrid Post-Quantum Commitment Scheme

To protect votes cast today against quantum decryption decades in the future, ZKVote employs a **Hybrid PQ Commitment Layer**:

- Alongside classical BN254 Poseidon commitments, each vote produces a **Quantum-Resistant Hash Commitment** $C_{PQ} = \text{SHA3-256}(secret \parallel salt \parallel dao\_id \parallel proposal\_id)$.
- Information-theoretic hiding / preimage resistance of SHA3-256 is unaffected by Shor's algorithm, ensuring that recorded on-chain vote transcripts cannot be retroactively opened even if BN254 curve discrete log is solved.

### Post-Quantum Migration Strategy

See [`docs/post-quantum-evaluation.md`](docs/post-quantum-evaluation.md) and [`docs/post-quantum-roadmap.md`](docs/post-quantum-roadmap.md) for the STARK circuit evaluation (Cairo/Miden vs Groth16) and multi-phase transition roadmap.

- Coercion resistance: implement re-voting window and registrar tally filter (see #96).
- Tally proofs: add `verify_tally_proof` contract entrypoint and circuit for universal verifiability (see #94).

## Mitigations Applied (#167)

- **Merkle second-preimage attack**: leaves were previously inserted as raw,
  unhashed commitments at tree depth `levels`, making a leaf value and an
  internal-node hash indistinguishable — an attacker who found `C1, C2` with
  `Poseidon(C1, C2) == C_target` could register `C1`/`C2` as members, then
  present `C_target` as a forged leaf. Every leaf is now domain-tagged —
  `leafHash = Poseidon(LEAF_DOMAIN, leaf)`, `LEAF_DOMAIN = 1` — before
  entering the tree, in `circuits/merkle_tree.circom`,
  `frontend/src/lib/merkletree.ts`, and
  `contracts/membership-tree/src/lib.rs`. Verified by
  `test_leaf_is_domain_separated_before_tree_insertion` in
  `contracts/membership-tree/src/test.rs`, which reconstructs the on-chain
  root off-chain using the domain-tagged hash.
- **Groth16 proof malleability**: `(A, B, C)` and `(-A, -B, C)` both satisfy
  the same pairing check; if proof bytes were ever used as a dedup/uniqueness
  key, the two representations would look like distinct submissions.
  `backend/src/services/stellar.ts`'s `canonicalizeProof()` now reduces A's
  Y-coordinate to the lower half of the BN254 base field (negating both A
  and B together, C untouched) before a proof is stored or submitted, so
  both malleable forms of a proof always canonicalize identically.
- **Proof coordinate field-range validation**: `proof.a`/`b`/`c` were
  previously only checked for the all-zeros point at infinity.
  `backend/src/validation/schemas.ts` now also rejects any coordinate that
  isn't a valid BN254 base-field (Fq) element. This is a cheap early
  rejection of malformed input — full curve/subgroup membership
  verification remains the Soroban host's job at proof-verification time
  (unchanged), since a hand-rolled EC membership check without a vetted
  curve library would be a correctness/security risk of its own.

### Explicitly deferred (not addressed by #167)

- **Relayer front-running / proof-to-relayer binding**: resolved by the
  dedicated relayer-binding work described under "Relayer Binding (#361 /
  ZV-029)" below. The binding is enforced off-circuit (caller-supplied
  relayer + `require_auth()` + single-use nullifier), *not* by adding a
  `relayer_address` circuit signal — that earlier approach was abandoned
  because a public signal binds nothing a contract can verify and it broke
  the Groth16 IC length. No new trusted setup was needed.
- **Circuit constraint-count optimization** (tracked separately, #123): a
  multi-week circuit-engineering task independent of the security fixes
  above.

## Relayer Binding (Issue #361 / ZV-029)

**Threat**: A relayer sees a ZK vote proof before submitting it. It can delay
it, drop it, or try to push the same proof through a second channel under a
different relayer identity. The tally is additive, so reordering does not
change the result, but voters care about *which operator* carried their ballot
and about not being deanonymized by attribution.

### Why the old 7th-signal design was abandoned

Closed #361 originally added `relayerAddress` as a 7th public signal to
`circuits/vote.circom`, with the contract passing a zero sentinel for it. That
was wrong for two reasons:

1. **A public signal binds nothing the verifier cannot check.** A Soroban
   contract cannot observe which account invoked it, and `Env::auths()` is
   test-only, so the signal was decorative.
2. **It broke the verification key.** 7 public signals require 8 IC points,
   while the contract's `VOTE_CIRCUIT_IC_LEN` and every call site used 6/7, so
   no VK could be registered and the anonymous path was non-functional.
   `scripts/drift-guard.mjs` now fails the build on any such disagreement.

The signal and its zero sentinel are gone. Public signals stay at 6:
`[root, nullifier, daoId, proposalId, voteChoice, numCandidates]`.

### Enforced design

The relayer is a **caller-supplied `Address`** on the relayer-aware
entrypoints (`vote_with_relayer`, `vote_bls381_with_relayer`,
`cast_votes_with_relayer`). `require_authorized_relayer`:

1. rejects the contract's own address as a sentinel;
2. calls **`relayer.require_auth()`** — the relayer must have signed this
   submission;
3. when a guardian-managed allowlist is configured, requires membership
   (`InvalidRelayerAddress` otherwise). With no allowlist the relayer's own
   auth is still required, so unconfigured deployments work.

### Submission-context attribution (no deanonymization)

`RelayerAttributionEvent` carries `(dao_id, proposal_id, nullifier, relayer,
path)`. It contains **no voter address, secret, salt, blinding factor or
commitment**. The nullifier is already public in `VoteEvent`; attribution
therefore does not link a voter identity to a relayer.

### Why a different relayer cannot submit an intercepted proof

The nullifier is consumed in the checks-effects-interactions phase, before
proof verification. It is scoped to `(dao_id, proposal_id)`. Once relayer A's
submission succeeds, relayer B replaying the same `(proof, nullifier)` fails
with `AlreadySubmitted`. The attribution event records which relayer spent it
first. This is the enforceable form of the binding the 7th signal claimed to
provide.

### Batch parity

`cast_votes_with_relayer` uses the same `require_authorized_relayer` and
`emit_relayer_attribution` helpers as the single-vote path, emitting one
attribution event per ballot. There is no BLS batch entrypoint; the BLS single
path uses the same helpers.

### Rotation

Guardian-only `add_relayer` / `remove_relayer` / `rotate_relayer` manage the
allowlist (`RelayerRotationEvent`). Removing the last member deactivates the
set. `set_require_relayer_on_legacy(true)` opts into refusing the legacy
relayer-less entrypoints; by default they remain callable for backward
compatibility.

### What this prevents / does not prevent

- ✅ A different relayer resubmitting an intercepted proof (`AlreadySubmitted`)
- ✅ Unauthorized relayers submitting when an allowlist is configured
- ✅ Auditable relayer attribution without voter deanonymization
- ❌ Censorship by a relayer that already holds the proof
- ❌ Ordering changes within a single authorized relayer (tally is additive)

### Privacy impact

The relayer address is visible on-chain (it signs the transaction and appears
in the attribution event); relayer addresses were already public from tx
signing. The voter remains known only by the election-scoped nullifier, so
attribution does not deanonymize them.

### Backward compatibility

No circuit change, no new verification key, no trusted setup. Existing
`vote` / `vote_bls381` / `cast_votes` signatures are unchanged; their callers
keep compiling. Clients that want attribution use the `*_with_relayer`
entrypoints. See `RELAYER_BINDING_DESIGN.md` and
`RELAYER_BINDING_IMPLEMENTATION_STATUS.md`.

## Voter Deanonymization at Registration (Issue #122)

**Threat**: during credential/registration flows where a voter submits an
identity commitment tied to an authenticated request (e.g. a signed wallet
challenge), the admin/issuer observes the `(voter_identifier, commitment)`
pair directly. Even though the commitment itself is later used unlinkably
inside the ZK proof (per the "What Relays Learn" section above), the
_registration_ step itself leaks the mapping to whoever operates the
issuer, defeating anonymity for anyone who trusts that operator less than
they trust "the protocol".

**Mitigation (implemented as a primitive, not yet wired into registration
routes)**: `backend/src/services/blindSignature.ts` implements RSA blind
signatures (Chaum, 1983), the "simpler alternative to full OT" the issue
calls out:

1. The voter blinds their commitment with a fresh random blinding factor
   before sending it to the issuer: `blinded = commitment * r^e mod n`.
2. The issuer authenticates the voter (via whatever eligibility check is
   already in place) and signs the _blinded_ value — it never sees the
   real commitment.
3. The voter unblinds the returned signature locally, obtaining a valid
   issuer signature over their original, never-disclosed commitment.
4. The voter can later present `(commitment, signature)` — e.g. alongside
   their Merkle-inclusion / vote proof — to prove eligibility without the
   issuer being able to link it back to the blinded value from step 1.

**Privacy guarantee (formal sketch)**: for a uniformly random blinding
factor `r` coprime to `n`, `r^e mod n` is uniformly distributed over
`Z_n*` (since `x -> x^e mod n` is a bijection on `Z_n*` when
`gcd(e, phi(n)) = 1`, which RSA key generation guarantees). Multiplying the
commitment by a uniform, secret unit therefore yields a blinded value whose
distribution is statistically independent of the commitment itself
("perfect blinding" in the standard RSA blind signature literature). This
is exercised directly by the unlinkability tests in
`backend/test/blind-signature.test.js` (chi-square uniformity test across
fixed vs. varying underlying messages, and 100% collision-free sampling
across repeated blindings of the same message).

**Residual scope / what's left out**: this landing implements and tests
the cryptographic primitive only. Wiring it end-to-end (new registration
HTTP endpoints for the blind/sign exchange, DB schema for issued
credentials, revocation/one-credential-per-voter enforcement without the
issuer learning the commitment, frontend integration) is a materially
larger change with its own migration and abuse-prevention design (e.g.
preventing a single eligible voter from requesting many blind signatures)
and is intentionally out of scope for this PR — see the PR description for
the full list of deferred acceptance criteria.

## Circuit-Registry Governed VK Upgrade with Timelock + Multi-Sig (Issue #297)

**Threat**: DAO admin VK trust is a documented risk. A single admin key can
rotate the verification key at will, potentially replacing it with a malicious
VK that allows forged proofs or invalidates ongoing elections without notice.

**Mitigation — Timelocked VK Proposals with Multi-Sig Quorum**:
The `circuit-registry` contract now enforces a two-phase VK upgrade process
that limits rogue VK swaps:

1. **Proposal Phase**: Any authorized proposer (configurable per DAO) creates a
   VK upgrade proposal specifying the new VK, new WASM hash, timelock duration,
   and required approval quorum. The proposal is stored on-chain with status
   `Pending`.

2. **Approval Phase**: Multiple independent approvers (multi-sig) must each
   submit `approve_vk_upgrade` transactions. The contract tracks approval
   count. The proposal only becomes executable once `approvals >=
required_approvals`.

3. **Timelock Phase**: After quorum is met, the proposal enters a mandatory
   timelock period (`execute_after`). During this period, the proposal can be
   cancelled by the proposer or governance. The timelock provides a safety
   window for DAO members to review the change and for off-chain coordination.

4. **Execution Phase**: After the timelock elapses and quorum is met, any
   authorized executor can call `execute_vk_upgrade`. This atomically updates
   the circuit's VK, WASM hash, and `registered_at` timestamp, and emits
   `VkProposalExecutedEvent`.

5. **Versioned VK History**: The voting contract maintains `VkByVersion`
   mappings, preserving historical VKs. Proposals snapshotted before the
   upgrade continue to verify against their pinned VK version, preventing
   in-flight votes from being invalidated.

6. **Stale Rejection**: The backend and frontend reject stale VK versions
   (ZK-013), ensuring clients cannot accidentally use deprecated verification
   keys.

**Properties**:

- No single admin can unilaterally rotate the VK.
- DAO members have a timelock window to detect and respond to malicious
  proposals.
- Versioned VK storage ensures ongoing elections are not disrupted by
  post-creation VK changes.
- Frontend `CircuitUpgradePanel` displays pending VK proposals with timelock
  countdown and approval progress.

**Code alignment**:

- `contracts/circuit-registry/src/lib.rs`: `propose_vk_upgrade`,
  `approve_vk_upgrade`, `execute_vk_upgrade`, `cancel_vk_upgrade`,
  `get_vk_proposal`, `get_dao_vk_proposal`, `VkProposal`/`VkProposalStatus`
  types, and associated events.
- `contracts/voting/src/lib.rs`: `get_pending_vk_proposal`,
  `is_vk_proposal_ready`, `DaoVkProposal` storage key, `VkProposalStatus`
  enum.
- `backend/src/routes/circuits.ts`: REST endpoints for proposal lifecycle.
- `frontend/src/components/CircuitUpgradePanel.tsx`: UI for pending proposals.

## Groth16 MPC Toxic Waste Transcript Verification & On-Chain TranscriptRegistry Gating

### Threat Analysis: Single-Laptop Setup Toxic Waste & Proof Forgery

Groth16 zk-SNARK security relies strictly on the destruction of the secret trapdoor elements ($\tau, \alpha, \beta, \gamma, \delta$) generated during the structured reference string (SRS) ceremony.
In an unmitigated "single-laptop setup", a single ceremony runner evaluates Phase 2 parameters locally:

- **Toxic Waste Retention**: The operator retains the evaluation scalar $\tau$.
- **Proof Forgery Capability**: Knowing $\tau$, the operator can calculate polynomial quotient evaluations directly without satisfying R1CS constraints.
- **Impact on 262k Merkle Set**: An attacker can fabricate arbitrary Groth16 proofs proving inclusion of arbitrary unminted commitments within the 262,144-leaf anonymity tree without possessing valid secrets or membership SBTs.
- **Composition Failure**: If contracts allow registration of verification keys (`Voting.set_vk`) without verifying cryptographic proof of a multi-contributor ceremony transcript, the entire voting integrity collapses to the honesty of a single setup participant.

### Mitigation Architecture

1. **Multi-Party Computation (MPC) Phase 2 Ceremony**:
   - Requires $\ge 3$ distinct independent participants (`MIN_MPC_CONTRIBUTORS = 3`).
   - 1-of-N Honest Contributor Security: As long as at least ONE contributor generates honest entropy and destroys their local intermediate secrets, the composite toxic waste $\tau = \prod \tau_i$ cannot be recovered.
   - Deterministic contribution chaining: Contribution $i$ must build on contribution $i-1$, cryptographically hashed via SHA-256.
   - Public Random Beacon: A final public entropy beacon (Bitcoin block hash or drand) is iteratively hashed 10 times and applied to the final zkey to seal the parameter sequence against contributor bias.

2. **On-Chain Transcript Registry (`contracts/transcript-registry`)**:
   - Decoupled registry storing ceremony metadata, contributor identity hashes, contribution file hashes, and random beacon proofs.
   - Verification logic verifies contributor count meets or exceeds threshold (`contributors.len() >= MIN_MPC_CONTRIBUTORS`), verifies non-empty beacon hashes, and records the derived VK hash.
   - Emits `TranscriptRegisteredEvent` and `ContributionRecordedEvent`.

3. **Gating `Voting.set_vk` on Transcript Attestation**:
   - `Voting.set_vk` checks `transcript_registry.is_vk_attested(&vk_hash)`.
   - Any attempt to set an unattested verification key fails immediately with `VotingError::VkNotAttested`.
   - Guarantees that neither a rogue DAO admin nor compromised relayer can register an unverified or privately forged zkey.

4. **Client-Side WASM Validation**:
   - The prover Web Worker (`proof.worker.ts`) inspects WASM binary magic bytes (`\0asm`) before execution to reject corrupted or spoofed proving modules.

5. **Formal Verification (TLA+)**:
   - State-machine verification in `formal-model/TranscriptRegistry.tla` formally proves:
     - `UnattestedVKNeverActive`: An unattested verification key can never be set as active in voting.
     - `MinContributorsEnforced`: No transcript with $< 3$ contributors can ever be verified.

---

## Cross-DAO Observer & Secret Reuse Threat Model

### Adversary Profile: Global Cross-DAO Observer
The global observer is an adversary (such as an analytics firm, indexer, or compromised DAO admin) monitoring public state across multiple DAOs on Stellar:
- Reads all on-chain `MembershipTree` commitments: `Poseidon(DOMAIN_TAG, secret, salt, blindingFactor)`.
- Reads all submitted `Voting` nullifiers: `Poseidon(secret, daoId, proposalId)`.
- Observes voting timestamps and tree insertion sequence.

### Attack Vector: Identity Linkage via Shared Preimage
When voters reuse raw `(secret, salt)` pairs across multiple DAOs:
1. **Commitment Unification**: Identical leaf hashes appear in multiple DAO trees. An observer immediately intersects the trees and concludes that the exact same person is a member of DAOs A, B, and C.
2. **Targeted Nullifier Testing**: If a malicious DAO admin acquires or forces exposure of the voter's raw secret in DAO A, the admin can compute `Poseidon(secret, daoId_B, proposalId_B)` to deanonymize the voter's ballot choices in DAO B.
3. **Behavioral Timing Correlation**: Correlating leaf registration and vote submission times across trees with shared credentials deanonymizes complete governance portfolios.

### Mitigations & Cryptographic Guarantees
1. **Strict Per-DAO KDF Standard**:
   `secret_dao = BigInt(SHA-256("zkvote:secret:" || daoId || masterSecret))`
   `salt_dao = BigInt(SHA-256("zkvote:salt:" || daoId || masterSecret))`
   `blinding_dao = BigInt(SHA-256("zkvote:blinding:" || daoId || masterSecret))`
2. **Blast Radius Isolation**:
   Because `secret_dao` is computationally decoupled between distinct `daoId`s under the random oracle model (SHA-256), compromise of any single DAO admin reveals zero information regarding the voter's nullifiers or commitments in any other DAO.
3. **Client-Side Enforcement & Migration**:
   Frontend `derivePerDaoCredentials` derives credentials per DAO automatically, while standalone un-bound generation is marked deprecated. Rotation protocols allow members to register fresh per-DAO commitments without linkability carryover.

## Relayer Treasury-Key Compromise: 2-of-3 Signer Mitigation

### Threat

The legacy local relayer model places a complete Stellar account secret in one
runtime secret (`RELAYER_SECRET_KEY`). An attacker who obtains it can authorize
payments or swaps until the account's signer weights are changed or its funds
are moved. API rate limits and request authentication do not constrain a thief
signing directly with that key.

### Threshold-mode controls

- In `RELAYER_SIGNER_TYPE=threshold`, the backend gathers signatures from three
  distinct Vault Transit/HSM participants and accepts only two valid signatures
  over the exact Stellar transaction hash.
- The Stellar account must have master weight 0, each participant at weight 1,
  and low/medium/high thresholds set to 2. This account configuration is part
  of the security boundary; backend quorum code alone cannot prevent a legacy
  master key from signing if its on-chain weight remains nonzero.
- Each Vault token is mounted from a separate permission-restricted file and
  policy-scoped to one signing key. Remote errors, malformed signatures,
  invalid signatures, wrong source accounts, and unavailable quorum fail
  closed. `zkvote_relayer_threshold_signing_total` and
  `ZKVoteRelayerThresholdQuorumUnavailable` expose quorum failures without
  unbounded metric labels.
- One participant key compromise yields at most one account signer weight and
  is insufficient to authorize a transaction. Compromise of two participant
  credentials, Vault/HSM administration spanning two custodians, or a change to
  account signer weights remains sufficient to drain funds.

### Scope and residual limitation

The implementation coordinates Stellar-native 2-of-3 multisignatures; it does
**not** implement Shamir secret sharing or a FROST DKG. Custodians hold separate
complete Ed25519 keys, not mathematical shares of one key. This is a supported
Stellar authorization threshold and avoids reconstructing a single hot secret,
but DKG ceremony automation and independent on-chain configuration verification
remain operational requirements. Production rollout must confirm the signer
weights on the intended network and remove the old master secret from runtime
and secret storage. No production access-log or Horizon transaction-hash audit
is implied by the code-level tests; incident response must compare retained
access logs and Horizon records for the affected account and time window.

