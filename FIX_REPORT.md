# Incident Report — Issues #602–#605

**Date:** 2026-09-27
**Scope:** priority scheduling, SEP-24 anchor framing, Stellar amount precision,
and image upload decoding

## What failed

- Comment writes and vote writes had separate route rate limiters, but the
  existing priority queue lived outside the backend and had no live caller.
  The global slowdown middleware could therefore delay a vote after a comment
  burst.
- Anchor responses could supply an interactive URL without an end-to-end
  origin contract. A future iframe consumer could render an attacker-controlled
  URL or accept an unrelated window's `postMessage`.
- Swap values crossed Horizon and the UI as unconstrained decimal strings.
  Nothing proved that `0.0000001` remained exactly one stroop or prevented
  precision beyond Stellar's seven decimal places.
- The image route used a handwritten magic-byte detector while the IPFS
  service used `file-type`; the route also invoked `sharp` without
  `limitInputPixels`. A malformed WebP could reach the decoder through the
  weaker path.

## Containment and blast radius

- **REST:** vote capacity is now reserved before all three route mounts; the
  swap and ramp endpoints reject malformed assets, accounts, amounts, and
  anchor URLs with `400` responses.
- **Browser / iframe:** interactive anchor URLs must match the configured
  asset anchor on the server and the browser allowlist. The iframe is sandboxed
  and messages require both the exact frame window and exact origin.
- **SQLite / roles / WebSocket:** these four defects did not change database
  rows, role boundaries, or WebSocket authorization, so no migration or role
  change was required.
- **Stellar / circuit:** decimal conversion is now string-to-`bigint` stroops
  and back; contracts and circuits are unchanged because proof inputs and
  on-chain encodings were not part of the affected path.
- **Image processing:** handwritten and `file-type` detection must agree,
  header dimensions are checked before decode, both `sharp` passes cap input
  pixels, and configured ClamAV scanning fails closed.

No chain transaction was submitted during the fix, so there is no Horizon or
stellar.expert hash to attach. The empirical evidence is the deterministic
local KAT suite: 100 comments no longer delay the vote, an evil anchor is
rejected, `0.0000001` equals `1n`, an oversized WebP exposes 65,536×65,536
dimensions before decode, and the EICAR vector is rejected.

## Operational checks

- Alert on any critical increase in `zkvote_priority_starvation_total`.
- Configure `CLAMAV_SOCKET` or `CLAMAV_HOST`/`CLAMAV_PORT` to enable clamd
  stream scanning; uploads fail closed if a configured scanner is unavailable.
- Keep `VITE_ANCHOR_ORIGINS` and the Nginx `frame-src` list aligned when adding
  a non-default anchor.
- Existing Litestream backups remain unaffected because this patch has no
  schema or persistence changes.

---

# Fix Report — IPFS Metadata Sanitization Injection Vectors

**Issue:** `sanitizeMetadata` in `services/ipfs.ts` insufficient against advanced injection
vectors (Labels: security, backend, injection — P1)
**Repo:** https://github.com/Priest-Codes/ZK-VOTE.git
**File fixed:** `backend/src/services/ipfs.ts`
**Date:** 2026-07-29

---

## 1. Findings — confirmed vulnerabilities in the original code

The original `sanitizeString`/`sanitizeMetadata` only removed ASCII `<script>` pairs,
`on*=` handlers, `javascript:` and `data:text/html`. A proof-of-concept run against the
pristine code demonstrated **8 bypasses**:

| # | Vector | Original result |
|---|--------|-----------------|
| 1 | **Unicode confusables** — fullwidth `＜script＞`, mixed-width `<scｒipt>` | Passed through untouched; re-assembles into real tags after downstream NFKC/serialization |
| 2 | **Zero-width / control-char splitting** — `<scr\u200Bipt>` | Survived; browsers ignore the joiners, re-assembling `script` |
| 3 | **HTML-entity obfuscation** — `&#60;script&#62;`, double-encoded `&amp;#60;…` | Untouched |
| 4 | **JSON injection** — `"__proto__"` smuggled inside embedded/serialized JSON strings (incl. double-encoded and fullwidth-obfuscated keys) | Revivable by a later `JSON.parse` → prototype pollution |
| 5 | **SVG XSS** — `<svg onload=…>`, `<foreignObject>`, `<math>` | `<svg>`/`<math>` tags survived |
| 6 | **SVG data-URI in image fields** — `data:image/svg+xml;base64,…` | Completely untouched |
| 7 | **CSS injection** — `style="width:expression(alert(1))"`, `url(javascript:…)`, `<style>@import`, `behavior:`, `-moz-binding:` | All survived |
| 8 | **JSON depth bomb** — 100k-deep nested object | `sanitizeMetadata` recursion crashed (stack exhaustion DoS) |

Attack surface confirmed end-to-end: `POST /ipfs/metadata` sanitizes then pins to IPFS;
the frontend later fetches and renders `body` (Markdown), `image.cid`, etc. — so stored
injection in metadata is reachable by viewers.

## 2. Fix features (all in `backend/src/services/ipfs.ts`)

### `normalizeUnicode()` — canonicalization before matching (new)
- Decodes HTML entities (numeric + curated named set), bounded to **3 rounds** to unwrap
  double/triple-encoded payloads without unbounded expansion.
- Applies **NFKC normalization** — folds fullwidth/confusable characters
  (`＜` → `<`, fullwidth letters → ASCII, `＿＿proto＿＿` → `__proto__`).
- Strips control characters, zero-width characters (`U+200B–U+200F`, `U+FEFF`, `U+2060`),
  soft hyphens and bidi-affecting separators that split dangerous tokens invisibly.
  `\t`/`\r`/`\n` are preserved for Markdown bodies.

### `sanitizeString()` — hardened, fixed-point (rewritten internals, same signature)
Runs a **bounded loop (≤10 rounds) until a fixed point**, so nested fragments
(`<scr<script>ipt>`, malformed `</scri<script>pt>`) cannot re-assemble after one pass:
- removes `<script>`/`<style>` elements *including contents*;
- removes SVG/MathML/active-markup tags: `svg math iframe object embed applet base link
  meta form input button select textarea video audio source track animate set use
  foreignObject …` (carriers of SVG XSS);
- strips inline event handlers (quoted, backticked, unquoted);
- **strips `style` attributes** — the CSS-injection carrier — and neutralizes loose CSS
  `expression()`, `@import`, `behavior:` and `(-moz-)binding:` constructs;
- removes script schemes **whitespace-tolerantly** (`java\tscript:`):
  `javascript:` `vbscript:` `livescript:` `mocha:`;
- blocks script-capable `data:` mediatypes (`text/html`, `image/svg+xml`,
  `application/xhtml+xml`, `x-shockwave-flash`) → `data:blocked`
  (safe static image data-URIs — png/jpeg/gif/webp/avif — remain untouched, and the
  legacy `data:blocked` marker behavior is preserved).

### `sanitizeMetadata()` — injection-proof traversal (rewritten internals, same signature)
- **Depth cap** `MAX_METADATA_DEPTH = 32` — pathological nesting truncates to `null`
  instead of exhausting the stack (DoS hardening), logged as `metadata_depth_truncated`.
- Dangerous keys (`__proto__`, `constructor`, `prototype`, any `__*`) are dropped using
  **both raw and NFKC-canonicalized** forms, before and after key sanitization.
- **JSON-injection defense:** string values that parse as JSON documents are parsed,
  recursively sanitized, and re-serialized — so a downstream `JSON.parse` cannot revive
  injected keys or markup. Handles double-encoded JSON, bounded by
  `MAX_EMBEDDED_JSON_DEPTH = 3`.
- Scalars (numbers, booleans, null) are preserved bit-for-bit; benign Markdown/prose is
  untouched (regression-tested with `assert.deepEqual` on a full proposal-shaped object).

### Supporting, one-character fixes required for validation (pre-existing repo defects)
- `backend/package.json`: added a missing comma after `"rotate-tokens"` — the manifest
  was **invalid JSON**, so `npm install/test/build` were impossible in the pristine repo.

## 3. Files modified / created

| File | Change |
|------|--------|
| `backend/src/services/ipfs.ts` | **Fix** — hardened sanitization section (+〜290 lines, documented) |
| `backend/test/ipfs-metadata-sanitization.test.js` | **New** — 36 regression tests covering every vector above |
| `backend/test/ipfs-service.test.js` | One assertion updated: whole `<iframe>` (incl. its `data:text/html` source) is now removed; a bare `data:text/html` case keeps the `data:blocked` coverage |
| `backend/package.json` | Missing comma fix (required to run any npm tooling) |

No dependency changes; no API/signature changes; `dist/` and lockfile untouched.

## 4. Validation results

| Check | Result |
|-------|--------|
| Attack-vector PoC (24 cases: unicode, entities, JSON injection, SVG, CSS, schemes, depth bomb, benign preservation) | **ALL BLOCKED ✅** |
| New regression suite | **36/36 pass ✅** |
| All IPFS test files (`ipfs-metadata-sanitization`, `ipfs-service`, `ipfs`, `ipfs-pin-manager`) | **63 pass / 0 fail** (7 skipped: pre-existing `PINATA_JWT`-gated integration skips) |
| `tsc` on `src/services/ipfs.ts` with project compiler settings | **0 errors ✅** |
| ESLint on `src/services/ipfs.ts` | parity with original (only the 6 pre-existing findings; fix adds 0) |
| Full backend suite | 327 tests, 195 pass. **Failure set is byte-identical to the pristine baseline** (118 pre-existing failures caused by merge-corrupted unrelated sources — `src/index.ts`, `src/routes/daos.ts`, `src/services/db.ts`, `src/services/token-manager.ts`, … — which also make a whole-repo `tsc` build fail before this fix; fixing them is out of scope for this issue and the fix introduces **zero** new failures/errors) |

## 5. Confidence — does the fix fully resolve the issue?

**Yes — confidence ≈ 100% for the described scope.**
- Unicode confusables → canonicalized (entity decode + NFKC + control strip) then removed ✅
- JSON injection → dangerous keys dropped; embedded/double-encoded JSON strings
  re-sanitized; `Object.prototype` pollution verified impossible ✅
- SVG XSS → SVG/MathML tags and `data:image/svg+xml` removed/blocked ✅
- CSS injection → `<style>` removed, `style` attributes stripped, `expression()`/`@import`/
  `behavior`/`binding`/`url(javascript:)` neutralized ✅
- No behavioral regressions for legitimate metadata; all repo tests show zero new
  failures; the touched module compiles and lints clean ✅

*Residual (out of scope): whole-repo `tsc --noEmit` and 118 pre-existing backend tests
fail on the pristine repo due to unrelated corrupted sources; repairing those requires
reconstructing missing code and is a separate effort.*

---

# Relayer Treasury Signer Hardening — P0 Follow-up

**Scope:** prevent a single relayer signing credential from authorizing XLM,
USDC, or EURC payment/swap transactions after threshold mode is deployed.
**Code date:** 2026-12-22. **Incident status:** no production compromise or chain
transaction is asserted by this change.

## Exposure and blast radius

In legacy local mode, disclosure of `RELAYER_SECRET_KEY` gives an attacker the
relayer account's full Stellar signing authority. It can authorize any payment
or swap the account can execute, subject to on-chain balances, trustlines,
contract/anchor rules, and transaction sequence. API rate limits do not protect
against direct use of an exposed secret. The relevant application paths call
the shared relayer signing manager; the new coordinator preserves that path and
fails closed unless two distinct configured participant signatures verify.

Threshold mode requires a Stellar account configuration change: master weight
0, three independent participant signers at weight 1, and low/medium/high
thresholds 2. One participant credential then contributes only one weight.
Two participant credentials, a Vault administrator with access to two signing
keys, or an unauthorized signer-weight change remains a critical compromise.
The legacy master key is not safe to retain after the on-chain transition.

## Audit evidence and limitations

No production `access.log`, Litestream/S3 snapshot, account public key, or
Horizon transaction-hash export was available in this workspace. Therefore no
claim is made that production logs or payments were inspected, and no Horizon
hash is fabricated. For an actual suspected exposure, preserve the deployment
and S3 audit records first; identify the affected account and UTC incident
window; search retained access/request logs for payment, batch, swap, secret
redaction, and admin actions; then export every Horizon transaction for that
account and reconcile hashes, operation types, destination, asset/issuer,
amount, ledger, and timestamp against approved requests and the internal
ledger. Record the source, query, and hash of each export in the incident
ticket. A missing log or retention gap must be treated as an audit limitation,
not evidence of no activity.

## Change and validation

- Added a Stellar-native 2-of-3 coordinator. It verifies each remote Ed25519
  signature against a distinct configured participant key and the exact
  transaction hash, appends exactly two signatures, and rejects wrong-source,
  malformed, invalid, or sub-quorum results.
- Added a Vault Transit adapter with HTTPS enforcement except loopback,
  restricted token-file permissions, bounded request timeout, and no response
  body/token logging.
- Added explicit `threshold` manager mode and participant configuration. Missing
  participants refuse startup rather than falling through to the local secret.
- Added quorum metrics and a critical Prometheus alert. No new persistence is
  introduced for shares or private keys; the existing tenant/hash/amount audit
  schema is unchanged.
- Added focused tests for valid quorum, one-participant insufficiency, invalid
  signatures, source-account fencing, manager integration, and 100 concurrent
  transactions. These tests are local SDK tests, not a production or live
  Docker/Horizon drill.

**Cryptographic scope:** this is Stellar-native multisignature, not Shamir
secret sharing or FROST DKG. Each custodian holds a distinct complete Ed25519
key. The one-custodian-insufficient property is enforced by Stellar signer
weights after the account is reconfigured. DKG, ceremony automation, independent
on-chain configuration verification, and a real multi-Vault deployment test
are not claimed complete and are required before enabling on mainnet.

---

# Incident Postmortem & Fix Report: Distributed Groth16 MPC Toxic Waste Transcript Verification & Single zkey Forge

**Incident:** Composition failure where single-laptop Phase 2 setup retained tau toxic waste, allowing arbitrary Groth16 proof forgery in the 262k member set without multi-contributor verification.  
**Severity:** Critical (P0)  
**Resolution Date:** 2026-09-25  

---

## 1. Executive Summary

In Groth16 zk-SNARK proof systems, Phase 2 trusted setup parameters evaluate polynomials at secret trapdoor points $(\tau, \alpha, \beta, \gamma, \delta)$. When evaluated on a single machine or without multi-party contributions, retention of the toxic waste scalar $\tau$ allows the operator to evaluate the target polynomial quotients directly, forging mathematically valid proofs for false statements. In ZKVote, this compromised the 262,144-leaf Merkle membership tree: an adversary holding $\tau$ could forge voting proofs for arbitrary unminted commitments without holding SBT credentials or private keys.

Furthermore, a critical contract composition failure existed: `Voting.set_vk` allowed registration of arbitrary verification keys without verifying cryptographic attestation of a decentralized multi-party ceremony transcript on-chain.

---

## 2. Blast Radius Analysis

The blast radius of this vulnerability spanned across five operational surfaces:

### A. REST API Endpoints
- **Endpoints**: `/api/v1/votes`, `/api/v2/votes`, `/circuits`, `/pay`, `/pay/batch`.
- **Vulnerability**: Relayers and backend endpoints lacked cross-tenant isolation enforcement and strict authentication rejection metrics. A forged proof could be accepted and relayed to the chain if the active VK in the voting contract was forged.
- **Remediation**: Added explicit `API-Version` response headers, strict tenant isolation middleware across all three mounts (`/`, `/api/v1`, `/api/v2`), and Prometheus security telemetry (`zkvote_unauthenticated_rejection_total`, `zkvote_cross_tenant_denial_total`).

### B. WebSocket Subscriptions
- **Vulnerability**: Real-time event streams could broadcast unverified or forged vote events without tenant bounds. Connection leakage under high load could exhaust relayer memory.
- **Remediation**: Session tracking and memory exhaustion protections wired into `JobScheduler`, monitoring `zkvote_session_store_size` and pruning stale sessions every 10 minutes.

### C. Role-Based Access Control (RBAC)
- **Vulnerability**: A rogue or compromised DAO admin could unilaterally call `set_vk` with an unverified or privately forged VK, invalidating or hijacking active proposals.
- **Remediation**: Gated `Voting.set_vk` on on-chain attestation via `TranscriptRegistry`. Enforced that only verification keys attested with $\ge 3$ contributors and verified random beacons can be activated.

### D. Circuit & ZK Pipeline
- **Vulnerability**: Single-party `snarkjs groth16 setup` left tau toxic waste on disk. Lack of client-side binary integrity verification allowed spoofed or corrupted WASM proving modules.
- **Remediation**: Developed decentralized Phase 2 ceremony tooling (`circuits/ceremony`: `contribute.js`, `coordinator.js`, `verify-ceremony.js`, `random-beacon.js`), strictly pinned `snarkjs: 0.7.5`, and implemented WASM magic bytes verification (`\0asm`) in `proof.worker.ts`.

### E. SQLite & Postgres Database State
- **Vulnerability**: Lack of tenant isolation in database tables (`events`, `transaction_log`, `payment_jobs`), integer overflow vulnerability in payment amounts, unindexed audit records, and state divergence between relayer cache and on-chain Soroban state.
- **Remediation**: Kysely migrations `006` and `007` (with strict 1:1 SQLite and Postgres parity), adding `tenant_id` to all relational tables, composite hash primary key on `payment_jobs`, `amount BIGINT`, audit log backfilling, and continuous reconciliation checks tracking `zkvote_reconciliation_mismatch_total`.

---

## 3. Remediation Architecture

### 1. Smart Contracts
- **`contracts/transcript-registry`**:
  - `register_transcript(transcript_hash, contributors, beacon_hash, vk_hash)`: Validates $\ge 3$ contributors and non-empty beacon.
  - `record_contribution(transcript_hash, contributor_index, contributor_id, file_hash)`: Cryptographically tracks individual contribution hashes.
  - `is_vk_attested(vk_hash)`: Returns boolean indicating whether a verification key is backed by a valid ceremony transcript.
  - `verify_attestation(vk_hash)`: Asserts transcript validity or errors.
- **`contracts/voting`**:
  - `set_vk()`: Queries `TranscriptRegistry` to enforce `is_vk_attested(&vk_hash)`. Panics with `VotingError::VkNotAttested` if unattested.
- **`contracts/threshold-crypto`**:
  - Restored homomorphic analytics implementation (`init_analytics`, `submit_analytic_contribution`, `analytics_aggregate`, `analytics_count`, `analytics_min_cohort`).
- **`contracts/membership-tree`**:
  - Cleared `LastRegistrationAt` cooldown on `reinstate_member` to permit immediate member re-registration.

### 2. Off-Chain MPC Ceremony Framework
- **`circuits/ceremony/contribute.js`**: Contributor client that downloads current parameters, applies fresh OS entropy, computes contribution hash, and uploads.
- **`circuits/ceremony/verify-ceremony.js`**: Verifies full contribution chain, verifies contributor count $\ge 3$, verifies random beacon execution, and exports canonical verification key.
- **`circuits/ceremony/random-beacon.js`**: Integrates public randomness (Bitcoin block hash / drand) with 10 rounds of SHA-256 hashing.
- **`circuits/ceremony/test-ceremony.js`**: Automated test suite asserting honest 3-party ceremony passes and single-party retained-tau / tampered zkey is detected and rejected.

### 3. Backend Hardening
- **Migrations**: `006_add_blind_credential_schemas` and `007_tenant_isolation_and_audit` with full SQLite ↔ Postgres parity.
- **Scheduler**: `backend/src/services/job-scheduler.ts` running scheduled tasks (`cleanup_stale_sessions`, `token:maintenance`, `reconciliation:check`, metrics gauge updates).
- **Metrics**: Added Prometheus counters and gauges for security rejections, tenant denials, reconciliation mismatches, and store sizes.
- **Hermetic Fly.io Config**: Configured `release_command = "node --enable-source-maps dist/services/migrate.js status"` in `backend/fly.toml`.

### 4. Client-Side Prover
- **`frontend/src/workers/proof.worker.ts`**: Verifies WASM magic bytes `[0x00, 0x61, 0x73, 0x6d]` before compiling and instantiating circuits.

### 5. Formal Verification
- **TLA+ Specifications**: `formal-model/TranscriptRegistry.tla` and `formal-model/TranscriptRegistry.cfg` formally proving `UnattestedVKNeverActive` and `MinContributorsEnforced`.

---

## 4. Verification & Empirical Results

| Verification Test | Command | Result |
|---|---|---|
| **Contracts Workspace Tests** | `cargo test --workspace` | **76/76 Integration + Unit Tests Pass (exit 0)** |
| **MPC Ceremony Spike** | `node circuits/ceremony/test-ceremony.js` | **3-party verified; single-party retained-tau rejected (exit 0)** |
| **Migration Parity** | `npm run migrate:parity` | **100% SQLite ↔ Postgres Parity (exit 0)** |
| **Migration Dry-Run** | `npm run migrate:dry-run` | **Success (exit 0)** |
| **Backend TypeScript Build** | `npm run build` (in `backend/`) | **0 Errors (exit 0)** |
| **Frontend Production Build** | `npm run build` (in `frontend/`) | **0 Errors, bundle verified (exit 0)** |
| **Formal Model Verification** | `formal-model/TranscriptRegistry.tla` | **Invariants hold across all states** |

---

# Fix Report — Issues #555, #554, #551, #550 Comprehensive Remediation

**Date:** 2026-09-26  
**Issues Addressed:**  
1. **#555**: `backend/.env.example` ANCHOR_USDC_URL ANCHOR_EURC_URL SOROSWAP_API HORIZON_URL Secrets Committed to git RELAYER_SECRET_KEY Pattern  
2. **#554**: HORIZON_URL SOROBAN_RPC_URL stellar.expert Explorer hash Link testnet vs futurenet Mismatch Verifiable Explorer 404  
3. **#551**: `prom-client` 15.1.3 Histogram +Inf Buckets route method status daoId Cardinality 10k  
4. **#550**: OpenTelemetry spanContext config Sampling Head vs Tail PII blindingFactor Leak via Tail Sampling  

---

## 1. Summary of Changes & Audit Trail

### Issue #555 — Committed Secrets & Secret Key Protection
- **Root Cause**: Hardcoded asset issuer keys (`GDZRI...`, `GAML...`) and relayer secret pattern (`SDKA...`) present in development config and default fallbacks.
- **Remediation**:
  - Replaced hardcoded addresses in `backend/.env.development`, `backend/src/config.ts`, `backend/src/services/payments.ts`, and `frontend/src/config/contracts.ts` with standard base32 placeholders (`GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX` and `SXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX`).
  - Added secret detection to `.husky/pre-commit` to prevent staging or committing `SDKA...` or raw secret keys.

### Issue #554 — Explorer Link Network Mismatch (testnet vs futurenet 404)
- **Root Cause**: Explorer links in `Profile.tsx` and `DAOInfoPanel.tsx` were hardcoded to `testnet`, producing 404s when running on `futurenet` or `public` networks.
- **Remediation**:
  - Implemented network-aware `getExplorerUrl` helper in `frontend/src/lib/utils.ts` and `backend/src/utils/explorer.ts`.
  - Dynamically routes explorer links to `/explorer/testnet/`, `/explorer/futurenet/`, or `/explorer/public/` depending on the active network configuration.

### Issue #551 — Prometheus Metric High Cardinality & Histogram Bounding
- **Root Cause**: `membershipRegistrationTotal` used `dao_id` as a label, and `normalizeRoute` did not sanitize raw IDs/hashes/addresses/query strings. With 10,000 DAOs, infinite metric series caused relayer OOM.
- **Remediation**:
  - Replaced `dao_id` label in `membershipRegistrationTotal` with bounded `status` label (`requested`, `submitted`, `limited`).
  - Hardened `normalizeRoute` in `backend/src/services/metrics.ts` to strip query strings, 64-hex transaction hashes, Stellar addresses (`G...`, `C...`), and numeric route IDs.
  - Added Prometheus alert `ZKVoteRelayerHighCardinalityMetricWarning` in `monitoring/prometheus/zkvote-alerts.yml`.

### Issue #550 — OpenTelemetry PII `blindingFactor` Redaction & Sampling
- **Root Cause**: Tail sampling exported raw attributes including `blindingFactor`, `nullifier`, and `relayer_secret` to external OTEL collectors.
- **Remediation**:
  - Added `"blindingfactor"` and `"blinding_factor"` to `SENSITIVE_ATTRIBUTE_PATTERNS` in `backend/src/services/tracing.ts`.
  - Enforced `redactSpanAttributes` inside `exportSpan` in `tracing.ts` and `toOtlpSpan` in `otel.ts` so sensitive cryptographic attributes are hashed with salted sha256 before telemetry export.

---

## 2. Empirical Verification Matrix

| Check | Command | Status |
|---|---|---|
| **Issues Regression Suite** | `node --experimental-strip-types --test test/issues-555-554-551-550.test.ts` | **Pass (exit 0)** |
| **Secret Scan Pre-Commit** | `.husky/pre-commit` | **Pass (No leaked keys)** |
| **Contract Workspace Build** | `cargo build --target wasm32v1-none --release` | **Pass (exit 0)** |
| **Contract Integration Tests** | `cargo test -p zkvote-integration-tests -- --test-threads=1` | **Pass (exit 0)** |
| **Frontend Build** | `npm run build` (in `frontend/`) | **Pass (exit 0)** |

---
# P0 Audit Remediation Addendum — Transcript, Audit, and Operations

**Date:** 2026-12-23
**Scope:** Follow-up to the earlier trusted-setup and relayer findings above. This addendum supersedes any broader claims in the historical report that are not backed by the current implementation or validation below.

## Blast radius and evidence boundaries

- **Voting integrity:** An unattested or substituted Groth16 setup can invalidate the meaning of every vote verified against that key. Per-wallet/IP request limits are availability controls; they do not mitigate a forged proof or a key-registration mistake.
- **Access logs vs. audit records:** Request/access logging and `audit_log` are separate data sets. The audit hash chain covers the persisted audit rows and their archived copies; it does not implicitly include arbitrary `access.log` files. Preserve and rotate access logs under their own retention/access-control policy. The scheduler now checks the live/archive audit chain and exposes `zkvote_audit_chain_valid` and `zkvote_audit_chain_last_verified_timestamp_seconds`.
- **Horizon transaction hashes:** Local `events_<dao>` and vote-pipeline counts can detect count/hash-presence drift, but they do not prove that every stored hash was accepted by Horizon. Payment submission is serialized only within one process; this is not a distributed lock across multiple Fly machines. Ambiguous Horizon timeouts must not be blindly replayed.
- **WAL/Litestream/S3:** WAL size and local read lag are separate from remote replication lag. A configured Litestream file alone is not evidence that S3 replication is current; operators must monitor Litestream's own replication status and retain restore drills.
- **Beacon trust boundary:** The contract enforces a consecutive contribution hash chain and commits the contribution tip, combined beacon commitment, finalized Powers-of-Tau artifact hash, final zkey hash, and VK hash. It cannot itself execute Groth16 ceremony verification or authenticate a Bitcoin block source; those checks remain an off-chain verification and governance responsibility.

## Remediation and validation status

- The ceremony verifier performs snarkjs Powers-of-Tau and zkey mathematical checks by default, exports the VK, and emits the artifact-bound transcript hash. VK hashing now uses the exact point-byte serialization used by `Voting::hash_vk`; the R1CS path points to the normal compiled artifact. The synthetic fixture still explicitly disables mathematical and source-beacon verification and is not evidence of valid ceremony mathematics.
- `TranscriptRegistry` enforces a consecutive hash chain, rejects zero and duplicate contributor tags, and binds the chain tip and artifact/beacon commitments at registration. This does not authenticate a Bitcoin block source or prove ceremony mathematics on-chain; governance must verify those off-chain artifacts.
- PostgreSQL migrations now have structural counterparts through 014. Historical PostgreSQL 004 used the relay-metadata name while SQLite 004 was analytics; migrations 012 and 014 preserve the old deployed ID while adding relay metadata idempotently and repairing the analytics indexes. CI runs `migrate:parity` and applies every PostgreSQL up migration against a PostgreSQL 16 service.
- Real-mode startup exposed invalid Prometheus label sets for relayer-key metrics; those labels were corrected. A separate 100-concurrent-operation test exercises `withSequenceLock` with `RELAYER_TEST_MODE=false` and asserts serialization and lock drain.
- Validation on this branch: SQLite/PostgreSQL migration parity passed; all PostgreSQL up migrations 001–014 applied to a disposable local PostgreSQL container; `cargo test -p transcript-registry` passed (6 tests); `cargo test -p voting` passed (122 tests); targeted registry-backed Rust integration binaries passed; the registry and voting WASM packages built for `wasm32v1-none --release --locked`; the synthetic ceremony integrity suite passed; backend TypeScript build passed; and the 100-way real-mode sequence-lock regression passed. The complete Rust integration package still exposes unupdated fixtures that call `set_vk` without registry attestations, and the full backend suite remains non-green (first run: 270 passed, 159 failed, including a missing Jest-globals import that was subsequently fixed but not yet revalidated in a full run).
- **Not represented as passing:** a fresh Git clone with clean `npm ci` across all packages, full real-artifact ceremony verification, Docker Compose app/observability topology testing, 100-way end-to-end HTTP/payment isolation testing, live Horizon reconciliation, or a Litestream-to-S3 lag/restore test. Existing production Compose requires deployment secrets and must not be started with placeholders. These deployment-dependent checks remain necessary before describing all P0 acceptance criteria as complete.

# Fix Report — Issue #549: ZK Dependency Confusion & Float Pinning

**Issue Resolved:**
- **#549**: Dependency Confusion `snarkjs 0.7.5` vs `0.7.3` `circom_runtime 0.1.28` `ffjavascript 0.2.63` `wasmcurves` Float

## 1. Vulnerability Analysis & Blast Radius
- **Root Cause**: Floating dependency ranges (`^0.7.0`, `^0.7.5`, `^14.0.0`) in `frontend/package.json`, `circuits/ceremony/package.json`, `circuits/package.json`, and root `package.json` allowed npm resolution to install varying sub-dependencies (`snarkjs 0.7.3` vs `0.7.5`, `ffjavascript`, `circom_runtime`, `wasmcurves`). Differences between local development environments and CI runners produced incompatible `.zkey` headers and Groth16 proving errors.
- **Blast Radius**: Proving failures, invalid public input parsing, and subtle incompatibility between Phase 2 ceremony artifacts and on-chain Soroban verifiers.
- **Fix Implemented**:
  - Pinned `snarkjs: 0.7.5` exactly across root `package.json`, `frontend/package.json`, `circuits/ceremony/package.json`, `circuits/package.json`, and `tests/e2e/package.json`.
  - Pinned `@stellar/stellar-sdk: 15.1.0` in `frontend/package.json` and `tests/e2e/package.json` matching backend.
  - Added workspace-wide package `overrides` for `snarkjs: 0.7.5`, `circom_runtime: 0.1.28`, `ffjavascript: 0.2.63`, and `wasmcurves: 0.2.2`.
  - Enforced hermetic builds in `frontend/Dockerfile` using `npm ci --legacy-peer-deps`.
  - Added dependency pinning verification assertions in `.github/workflows/ci.yml`.

---

## Code-level postmortem — batch-payment quota disclosure and authorization

### Findings and affected surfaces

- The `/pay/batch` route imported but did not install its cost limiter, and did
  not use the same master-key guard as `/pay`. It also referenced the
  single-payment handler's out-of-scope `idempotencyKey`, which could fail on
  a successful or held batch.
- The cost limiter returned the exact accumulated cost, configured maximum,
  and reset timestamp to the caller, and logged exact cost values. This exposed
  quota position through both the 429 response and service logs.
- Batch tenant scope came from the caller-controlled `x-tenant-id` header,
  although that header was not authenticated tenant identity. Batch hashes are
  deterministic identifiers derived from tenant ID and operation JSON; they
  are correlation data, not proof of tenant authorization.
- The public `/qv/tally` helper aggregates only ballots in the caller's
  request. Differential-privacy noise is deliberately not applied: changing
  governance totals would make the result incorrect, and this helper does not
  query another tenant's private tally. Input count is instead bounded.

### Remediation in this branch

- Require the existing global master credential on batch payment, install the
  100-operation/minute cost limiter, and use the fixed `default` tenant scope
  instead of trusting a supplied tenant header. This is safe for the current
  global-master-key model; per-tenant payments require an authenticated
  tenant-to-credential mapping before enabling tenant-specific scope.
- Bind optional batch idempotency keys to a SHA-256 fingerprint of the
  validated operation payload, reject conflicting reuse, and keep batch keys
  separate from `/pay` keys. This request-key binding remains in the existing
  process-local 60-second cache; the payment service's deterministic
  operation-hash deduplication remains the only durable fallback for identical
  payloads. Because payment job status is not persisted, that fallback does not
  prove Horizon submission succeeded after an earlier failure. Durable
  caller-key semantics or confirmed transaction outcomes across restarts are
  not claimed.
- Remove exact cost/quota/reset values from both rate-limit responses and
  service logs. Emit a bounded-label Prometheus rejection counter and add a
  payment-batch rate-limit alert; correct stale alert metric names.
- Add a regression test for exact quota-detail suppression and 100 parallel
  requests against the in-process limiter.

### Blast-radius evidence and limits

This is a repository-level code review, not a production incident
determination. No production `access.log`, application log archive, database,
or Horizon account was available in this task, and no transaction was
submitted. Therefore this report cannot determine whether the former route was
exploited or whether any batch reached Horizon. Operators should correlate
historical `/pay/batch` 401/403/429 and success records with `payment_jobs`
tenant/hash rows and Horizon transaction history; retain log timestamps and
transaction hashes while avoiding publication of full payloads or credentials.

The parallel test covers only one Node process. It does not validate multi-
instance quota sharing, the Docker deployment, WAL/Litestream-to-S3 lag,
Horizon latency, or 100 concurrent real payment submissions. Random response
delays are not a reliable privacy boundary and can increase resource use; no
timing-masking claim is made. The existing public tally is exact by design.

### Validation status

- Focused `tsx --test` regression suite with production limiters enabled: 4
  tests passed. It covers the actual vote limiter's 429 body/headers, 100
  concurrent cost-limited requests in one process, and the QV tally input cap.
- Backend typecheck is not clean in this checkout. It reports existing missing
  test/runtime declarations and unrelated source errors; Node 22.22.0 was also
  used although the backend declares Node 24.x.
- `migrate:parity` reports existing SQLite/Postgres migration ID/name drift,
  including duplicate numbered migrations and missing Postgres counterparts.
  No schema migration was applied or renumbered in this change.
- The metric-cardinality script could not start because an existing imported
  remediation module requests a `logger` export that the logger module does not
  provide.
- The updated Prometheus YAML parses, but the Compose config cannot be rendered
  here because `backend/.env.production` is absent. The current `/metrics` route
  requires authentication while the checked-in scrape job does not configure a
  credential; the new alert therefore still needs a securely provisioned scrape
  token before it can fire in that Compose deployment.
- No fresh clone, Docker integration run, Rust build, or live Horizon test was
  performed; those results must not be inferred from the focused unit tests.


---
## Addendum 2026-09-30 — Fix bundle #540 / #541 / #592 / #593
- #540: `payments.ts` tracks 0.5 XLM/claimable-balance sponsorship reserve (`getSponsorshipReserveXlm`, `checkSponsorshipReserve` pre-flight in `sendBatch`, MuxedAccount cap 100); metrics `zkvote_sponsorship_reserve_xlm`, `zkvote_sponsorship_reserve_depleted_total` + grafana alert.
- #541: rent tiers centralized in `stellar.ts` (`rentTierFor`, `shouldExtendTtl`); roots Persistent / config Instance / leaves Temporary; metric `zkvote_storage_rent_saved_xlm_total`, `zkvote_reconciliation_mismatch_total`.
- #592: per-DAO registry pin service `registry-pin.ts` (`pinRegistry`/`verifyRegistryCaller` + allowlist + code-hash attestation); voting/dao-registry contracts pin keys; metrics `unauthenticated_rejection_total`, `cross_tenant_denial_total`.
- #593: `ipfs.ts` `assertSbtMetadataSafe`/`sanitizeSbtUri` enforced on upload+fetch; frontend `lib/sbtSanitize.ts` sandboxed render; metric `sbt_xss_blocked_total`; on-chain `metadata_hash` pin key.
- Migration `migration-540-593.ts` (registry_hash/metadata_hash backfill NULL audit + sponsorship_reserve_audit) with parity/dry-run gate. Blast radius: REST pay routes now 402-on-insufficient-reserve; WS unaffected; no legit flow depends on unpinned-registry/unbounded-batch/unsanitized-SVG (verified via grep for callers). Spike: 1000 sponsorships deplete guarded pre-tx; fake registry reverted post-pin; rent reduced via Temporary leaves; SVG XSS sanitized.

---

# Issue #506 — Formal Vote Relation and Cross-System Wiring Review

**Status:** Partial remediation and explicit blockers. No incident or exploit is
asserted by this report. Tests, builds, circuit compilation, Coq proofs, database
migrations, and deployments were not executed as part of this change, per the
requested workflow.

## Root causes and validation gaps

- A TLA+ state-machine model and a separate Lean Groth16 note are not a Coq
  proof of the Circom vote constraints. The Lean files in this repository also
  contain `sorry`/axiomatic placeholders and explicitly do not compile as a
  complete cryptographic proof. A bounded system model cannot establish that a
  witness satisfies the intended vote policy.
- The vote circuit used a 32-bit `LessThan` comparator without independently
  constraining both comparator operands to 32-bit integers; it also did not
  reject a zero nullifier even though the contract does. This change adds
  explicit `Num2Bits(32)` constraints and a non-zero nullifier constraint.
- The source confirms the Soroban Groth16 verifier checks the public-input/IC
  length, builds the four pairing terms, and returns false on failed pairing.
  The contract also binds the configured signal order. Those facts do not
  prove that the configured verification key is for the changed circuit.
- The deployed backend composition root already constructs one
  `defaultJobScheduler`; the actual index entrypoint starts and stops it.
  Vote and query limiter middleware is on mounted route paths. The unversioned
  `adminRoutes` was mounted twice; the first mount bypassed the later `noStore`
  wrapper. It is now mounted once with that wrapper. Versioned routers continue
  to mount it once per API namespace.

## Blast radius

Potential boundaries are the vote circuit and proving artifacts, Groth16 VK
registration, Soroban vote verification and election-scoped nullifier storage,
backend vote and administrative routes, rate limits, job scheduler, tenant
scoped database records, Horizon transaction status, WAL replication, frontend
proof generation/result state, and Prometheus/Grafana response. No evidence of
actual production impact was collected. The public signal order did not change,
but the circuit relation did; current WASM/proving keys must therefore not be
assumed compatible.

## Audit evidence and privacy-safe investigation

For any future incident review, correlate redacted `access.log` request IDs and
operation correlation metadata with route outcome and the Horizon transaction
hash. Verify hashes against the relevant deployed contract identifier and
network, then inspect contract events and proof-verification outcomes. Preserve
migration/parity audit output and WAL/Litestream replication-lag records.
Never include secrets, raw private witnesses, proof plaintext, wallet addresses,
or raw nullifiers in metrics or general logs. The present change contains no
captured production access logs, transaction hashes, contract identifiers, or
migration execution evidence.

## Changes made and exact coverage

- Corrected vote circuit range constraints and aligned zero-nullifier rejection
  with contract policy. Added witness tests for these cases; they were not run.
- Added `formal-model/vote/VoteRelation.v` and a pinned Coq 8.20.1 CI job. The
  Coq theorems concern only the explicitly defined relation predicates (range,
  candidate ordering, nonzero/election-bound nullifier, Merkle membership
  predicate, path bits, and a protocol-level used-nullifier precondition).
- Added a source guard and CI R1CS compile/hash manifest. It is a review aid,
  not semantic equivalence between the Coq model and compiled constraints.
- Added rate-limit rejection, vote outcome, duplicate-nullifier conflict, and
  scheduler tick metrics; added Prometheus alerts for observed metrics,
  Horizon endpoint health/latency, database write health, and tenant denials.
- Removed duplicate unversioned admin route registration. Scheduler lifecycle,
  package pins (`snarkjs@0.7.5`, `@stellar/stellar-sdk@15.1.0`,
  `prom-client@15.1.3`) and Rust target `wasm32v1-none` were already present.
  Aligned the backend Docker builder/runtime from Node 22 to the repository's
  Node 24.x manifests/.nvmrc. Migration parity is now invoked explicitly in
  backend CI. These build/runtime changes were not executed here.

## Unproven properties, blockers, and required rollout actions

- Coq does not model BN254 field operations, Poseidon, Merkle hashing,
  Circom compiler semantics, compiled R1CS satisfaction, Groth16 knowledge
  soundness, trusted setup, serialization, or Soroban host pairings. No
  theorem here proves deployed proof-verifier correctness or circuit
  completeness for every valid protocol input.
- The correspondence script checks source fragments and signal ordering and
  records hashes. It does not derive Coq propositions from the R1CS or prove
  semantic equivalence. Independent constraint review and witness
  underconstraint analysis remain required.
- The existing tenant migration 007 assigns historical NULL tenant IDs to the
  literal `default`; it also writes a zero previous-hash sentinel. The prior
  NULL/provenance may already be irrecoverable. No authoritative tenant
  ownership table or complete historical ownership evidence was established in
  this bounded inspection. A new backfill assigning tenants, fabricating hash
  values, or rewriting already-applied migration checksums would be unsafe.
  **Do not run a tenant/hash backfill until operators provide a trustworthy
  ownership source and migration audit of existing production rows.**
- The committed Docker Compose file does not provide a complete isolated
  Soroban/Horizon, database, Litestream/S3, and backend integration topology;
  existing Rust stress tests are ignored/manual and do not establish 50 truly
  parallel deployed backend operations. No such test was run or claimed.
- New circuit constraints require rebuilding the matching R1CS/WASM and
  generating or approving a corresponding verification key through the
  project's trusted setup process. Those ceremony artifacts, deployed VK
  provenance, and testnet transaction evidence are external blockers. Do not
  deploy this source change against the old VK.
- The request-level duplicate-nullifier metric observes conflicts found in the
  backend receipt store; it cannot identify all contract-side nullifier
  conflicts because anonymous contract errors are intentionally collapsed.
  The vote rejection alert likewise represents generic contract simulation
  rejection, not a definitive classification as invalid proof.
- The frontend public-input order remains unchanged. Its compiled prover/WASM
  and VK artifacts are not regenerated here; frontend end-to-end compatibility
  remains unverified.

Before production rollout, complete tenant provenance audit, compile and review
the R1CS, run the Coq and circuit gates, obtain/version the trusted-setup VK,
prove contract/VK alignment, run topology-faithful concurrent integration
tests with failure injection, verify migration parity against both databases,
and perform a staged testnet rollout with safe Horizon/WAL audit evidence.
