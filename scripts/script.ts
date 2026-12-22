diff --git a/contracts/iln_governance/src/lib.rs b/contracts/iln_governance/src/lib.rs
index d3fbe2a..6a61083 100644
--- a/contracts/iln_governance/src/lib.rs
+++ b/contracts/iln_governance/src/lib.rs
@@ -2378,6 +2378,12 @@ pub fn set_execution_delay(
         }
 
         if proposal.status == ProposalStatus::Passed {
+            // Issue #977: a legacy `Passed` proposal whose delay never started
+            // begins a full timelock now instead of executing.
+            if Self::start_missing_timelock(&env, &mut proposal)? {
+                return Ok(());
+            }
+
             let current_ledger = env.ledger().sequence();
             if current_ledger < Self::effective_eta_ledger(&env, proposal_id, &proposal) {
                 return Err(GovernanceError::TimelockNotExpired);
@@ -3178,8 +3184,12 @@ pub fn has_voted(env: Env, voter: Address, proposal_id: u64) -> bool {
     /// lengthen a queued proposal's delay but never shorten it. Proposals
     /// queued by a pre-#982 build have no snapshot (unknown queue ledger) and
     /// fail closed to `eta_ledger + current delay`.
+    ///
+    /// Issue #977: "current delay" is the *effective* delay. Once the veto is
+    /// retired, a stored delay of 0 counts as the production floor here just
+    /// as it does when queueing.
     fn effective_eta_ledger(env: &Env, proposal_id: u64, proposal: &GovernanceProposal) -> u32 {
-        let current_delay = Self::execution_delay(env);
+        let current_delay = Self::effective_execution_delay(env);
         let policy: Option<ProposalTimelockPolicy> = env
             .storage()
             .persistent()
@@ -3198,6 +3208,69 @@ pub fn has_voted(env: Env, voter: Address, proposal_id: u64) -> bool {
         }
     }
 
+    /// Issue #977: start the timelock of a legacy `Passed` proposal that never
+    /// had one (`eta_ledger == 0` and no queue record).
+    ///
+    /// `0 + delay` is a ledger long in the past, so such a proposal would skip
+    /// the timelock entirely. Returns `true` when the timelock was started by
+    /// this call; the caller must return `Ok` without executing so the new eta
+    /// is persisted. This happens at most once per proposal, and never while
+    /// the effective delay is 0 (veto live, no delay configured).
+    fn start_missing_timelock(
+        env: &Env,
+        proposal: &mut GovernanceProposal,
+    ) -> Result<bool, GovernanceError> {
+        let delay = Self::effective_execution_delay(env);
+        if proposal.eta_ledger != 0 || delay == 0 {
+            return Ok(false);
+        }
+        let policy_key = StorageKey::ProposalTimelockPolicy(proposal.id);
+        let existing: Option<ProposalTimelockPolicy> = env.storage().persistent().get(&policy_key);
+        if existing.as_ref().is_some_and(|p| p.queued) {
+            return Ok(false);
+        }
+
+        let version = Self::timelock_policy_version(env);
+        let queued_ledger = env.ledger().sequence();
+        let eta = queued_ledger
+            .checked_add(delay)
+            .ok_or(GovernanceError::InvalidTimelock)?;
+        let (created_version, created_delay, created_veto_enabled) = match existing {
+            Some(p) => (p.created_version, p.created_delay, p.created_veto_enabled),
+            None => (version, delay, Self::veto_enabled(env)),
+        };
+        env.storage().persistent().set(
+            &policy_key,
+            &ProposalTimelockPolicy {
+                created_version,
+                created_delay,
+                created_veto_enabled,
+                queued: true,
+                queued_version: version,
+                queued_ledger,
+                applied_delay: delay,
+            },
+        );
+
+        // Issue #983: a later delay reduction must not overtake this proposal.
+        let max_scheduled: u32 = env
+            .storage()
+            .instance()
+            .get(&StorageKey::MaxScheduledEta)
+            .unwrap_or(0_u32);
+        if eta > max_scheduled {
+            env.storage()
+                .instance()
+                .set(&StorageKey::MaxScheduledEta, &eta);
+        }
+
+        proposal.eta_ledger = eta;
+        env.storage()
+            .persistent()
+            .set(&StorageKey::Proposal(proposal.id), &*proposal);
+        Ok(true)
+    }
+
     /// Issue #531: invoke a cross-contract call and report whether it
     /// succeeded, instead of letting a trapped/failed call silently mark the
     /// proposal `Executed`. Uses `try_invoke_contract` so a callee panic or
diff --git a/contracts/iln_governance/src/test.rs b/contracts/iln_governance/src/test.rs
index 7b07b94..ec8a1db 100644
--- a/contracts/iln_governance/src/test.rs
+++ b/contracts/iln_governance/src/test.rs
@@ -4060,6 +4060,106 @@ fn test_legacy_queued_proposal_fails_closed_to_eta_plus_delay() {
     assert_eq!(t.contract.get_proposal(&id).status, ProposalStatus::Executed);
 }
 
+// ── Issue #977: no zero-delay execution across the veto sunset ───────────────
+
+/// Recreate state left by a pre-#981 build: the veto is already retired, no
+/// execution delay was ever stored, and the proposal has no policy snapshot.
+fn retire_veto_with_legacy_zero_delay(t: &GovTestEnv, id: u64) {
+    t.env.as_contract(&t.contract.address, || {
+        let instance = t.env.storage().instance();
+        instance.set(&StorageKey::VetoPowerEnabled, &false);
+        instance.remove(&StorageKey::ExecutionDelay);
+        t.env
+            .storage()
+            .persistent()
+            .remove(&StorageKey::ProposalTimelockPolicy(id));
+    });
+}
+
+/// Clear the stored eta, as on a `Passed` proposal that predates the timelock.
+fn clear_eta(t: &GovTestEnv, id: u64) {
+    let mut proposal = t.contract.get_proposal(&id);
+    proposal.eta_ledger = 0;
+    t.env.as_contract(&t.contract.address, || {
+        let storage = t.env.storage().persistent();
+        storage.set(&StorageKey::Proposal(id), &proposal);
+        storage.remove(&StorageKey::ProposalTimelockPolicy(id));
+    });
+}
+
+fn assert_executes_only_after(t: &GovTestEnv, id: u64, delay: u32) {
+    advance_env_ledgers(&t.env, delay - 1);
+    assert_eq!(
+        t.contract.try_execute_proposal(&id),
+        Err(Ok(GovernanceError::TimelockNotExpired))
+    );
+    assert_eq!(t.contract.get_proposal(&id).status, ProposalStatus::Passed);
+    advance_env_ledgers(&t.env, 1);
+    t.contract.execute_proposal(&id);
+    assert_eq!(t.contract.get_proposal(&id).status, ProposalStatus::Executed);
+}
+
+/// Veto already retired with a stored delay of 0: a legacy `Passed` proposal
+/// must still wait the full floor instead of executing at once.
+#[test]
+fn test_legacy_zero_delay_after_veto_sunset_still_waits_floor() {
+    let t = setup();
+    let id = pass_and_queue(&t);
+    retire_veto_with_legacy_zero_delay(&t, id);
+    assert_eq!(t.contract.get_execution_delay(), 0);
+
+    assert_executes_only_after(&t, id, MIN_ACTIVE_TIMELOCK_LEDGERS);
+}
+
+/// `eta_ledger == 0` means the delay never started. Adding the delay to 0
+/// gives a ledger long past, so the first call must start the timelock.
+#[test]
+fn test_legacy_zero_eta_after_veto_sunset_starts_full_timelock() {
+    let t = setup();
+    let id = pass_and_queue(&t);
+    retire_veto_with_legacy_zero_delay(&t, id);
+    clear_eta(&t, id);
+    advance_env_ledgers(&t.env, MIN_ACTIVE_TIMELOCK_LEDGERS * 2);
+
+    t.contract.execute_proposal(&id);
+    let now = t.env.ledger().sequence();
+    let proposal = t.contract.get_proposal(&id);
+    assert_eq!(proposal.status, ProposalStatus::Passed);
+    assert_eq!(proposal.eta_ledger, now + MIN_ACTIVE_TIMELOCK_LEDGERS);
+    assert_eq!(t.contract.get_max_scheduled_eta(), proposal.eta_ledger);
+    let policy = t.contract.get_proposal_timelock_policy(&id).unwrap();
+    assert!(policy.queued);
+    assert_eq!(policy.queued_ledger, now);
+    assert_eq!(policy.applied_delay, MIN_ACTIVE_TIMELOCK_LEDGERS);
+
+    assert_executes_only_after(&t, id, MIN_ACTIVE_TIMELOCK_LEDGERS);
+}
+
+/// The same legacy proposal must not skip a delay configured before sunset.
+#[test]
+fn test_legacy_zero_eta_before_veto_sunset_honours_configured_delay() {
+    let t = setup();
+    let id = pass_and_queue(&t);
+    clear_eta(&t, id);
+    t.contract.set_execution_delay(&t.admin, &50);
+    advance_env_ledgers(&t.env, 500);
+
+    t.contract.execute_proposal(&id);
+    assert_eq!(t.contract.get_proposal(&id).status, ProposalStatus::Passed);
+    assert_executes_only_after(&t, id, 50);
+}
+
+/// Unchanged early-phase behavior: veto live and delay 0 adds no wait.
+#[test]
+fn test_legacy_zero_eta_with_veto_and_zero_delay_is_unchanged() {
+    let t = setup();
+    let id = pass_and_queue(&t);
+    clear_eta(&t, id);
+
+    t.contract.execute_proposal(&id);
+    assert_eq!(t.contract.get_proposal(&id).status, ProposalStatus::Executed);
+}
+
 #[test]
 fn test_policy_update_emits_event() {
     let t = setup();
diff --git a/docs/adr/ADR-005-governance-timelock.md b/docs/adr/ADR-005-governance-timelock.md
index f4c024c..04bf581 100644
--- a/docs/adr/ADR-005-governance-timelock.md
+++ b/docs/adr/ADR-005-governance-timelock.md
@@ -50,8 +50,8 @@ While v1 initially launched without an execution delay, ADR-012 Phase 3 establis
 4. **Veto-Disable Authorization and Reason Recording (Issue #990):**
    Permanent disablement of admin veto power (`disable_veto_power` / `disable_veto_power_with_reason`) records caller authorization, ledger sequence, and reason hash in `VetoDisableRecord`, prevents redundant disable calls (`VetoPowerAlreadyDisabled`), and emits structured `VetoDisableRecorded` events.
 
-5. **Legacy Zero-Delay Migration (Issue #992):**
-   A stored delay of `0` (never set) and `Passed` proposals with `eta_ledger == 0` predate the timelock. Once veto power is retired the effective delay is clamped to `MIN_PRODUCTION_EXECUTION_DELAY_LEDGERS` (`get_effective_execution_delay`), `migrate_legacy_execution_delay` (admin, idempotent) persists the floor with an audit record, and a legacy `Passed` proposal must be re-stamped with `rebase_legacy_proposal_eta` (permissionless, can only postpone) before it can execute. A computed eta that wraps onto `0` is moved to `1` so it can never be mistaken for the legacy sentinel.
+5. **Legacy Zero-Delay State (Issues #992, #977):**
+   A stored delay of `0` (never set) and `Passed` proposals with `eta_ledger == 0` predate the timelock. Once veto power is retired the effective delay is clamped to `MIN_PRODUCTION_EXECUTION_DELAY_LEDGERS`, both when a proposal is queued and when its eta is checked at execution. A legacy `Passed` proposal with no eta cannot execute on its first `execute_proposal` call: that call starts a full timelock, and a second call executes it after the new eta.
 6. **Proposer Identity Binding (Issue #998):**
    `create_proposal` stores the proposer under `ProposalProposer(id)`. `execute_proposal` (queue and execute) and `veto_proposal` refuse with `ProposerIdentityMismatch` if the stored proposal disagrees; pre-binding proposals are backfilled once.
 7. **Checkpoints Bound to the Snapshot Ledger (Issue #1001):**
@@ -86,11 +86,12 @@ Threat model: [`docs/timelock-threat-model.md`](../timelock-threat-model.md).
 - **Action required:** A timelock must be implemented and activated via a
   governance upgrade before `disable_veto_power()` is called. Failure to do
   so leaves the protocol without any execution delay after full decentralisation.
+  *(Superseded: enforced on-chain, see "Amendment" below.)*
 - The `TimelockNotExpired` error is reserved but unimplemented; contributors
   must not assume it is enforced. *(Superseded: `execute_proposal` now
   enforces `eta_ledger` via the admin-configured `execution_delay`.)*
 
-## Amendment (Issues #981, #982)
+## Amendment (Issues #977, #981, #982)
 
 The "Action required" above is now enforced on-chain rather than left to
 process:
@@ -112,6 +113,12 @@ process:
   current_delay)`. A policy change can lengthen but never shorten an
   in-flight proposal's timelock — in particular, retiring the veto re-applies
   the active timelock to proposals that were queued with a zero delay.
+- **#977 — no zero-delay execution after the veto sunset.** The execution-time
+  eta check uses the effective delay, so a contract whose veto was retired by
+  an older build with a stored delay of `0` still applies the 17,280-ledger
+  floor. Legacy `Passed` proposals with `eta_ledger == 0` start a full timelock
+  on the next `execute_proposal` call. A zero delay remains allowed only while
+  the veto is enabled.
 
 Rollout, recovery and upgrade notes:
 [docs/governance-timelock-policy.md](../governance-timelock-policy.md).
diff --git a/docs/governance-timelock-policy.md b/docs/governance-timelock-policy.md
index 64d9fd6..1682211 100644
--- a/docs/governance-timelock-policy.md
+++ b/docs/governance-timelock-policy.md
@@ -90,8 +90,14 @@ the baseline is the "before" column.
   snapshot at queue time.
 - Proposals already `Passed` before the upgrade have no recorded queue ledger
   and fail closed to `eta_ledger + current_delay`. With the default delay of 0
-  this is identical to the old behavior; with a non-zero delay they wait one
-  extra delay period.
+  and the veto enabled this is identical to the old behavior; with a non-zero
+  delay they wait one extra delay period.
+- If the veto was already retired, a stored delay below the floor counts as
+  `MIN_ACTIVE_TIMELOCK_LEDGERS` at execution as well as at queueing (#977).
+- A `Passed` proposal with `eta_ledger == 0` and no queue record never had a
+  timelock. When the effective delay is non-zero, the next `execute_proposal`
+  call starts one and returns `Ok` with the proposal still `Passed`; call again
+  after the new `eta_ledger` to execute it (#977).
 - No changes to `GovernanceProposal`'s layout, existing events, or error codes
   1–28.
 
@@ -127,3 +133,7 @@ the baseline is the "before" column.
   `test_legacy_proposal_without_snapshot_is_queued_under_current_policy`,
   `test_legacy_queued_proposal_fails_closed_to_eta_plus_delay`,
   `test_policy_update_emits_event`.
+- #977: `test_legacy_zero_delay_after_veto_sunset_still_waits_floor`,
+  `test_legacy_zero_eta_after_veto_sunset_starts_full_timelock`,
+  `test_legacy_zero_eta_before_veto_sunset_honours_configured_delay`,
+  `test_legacy_zero_eta_with_veto_and_zero_delay_is_unchanged`.
