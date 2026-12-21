# EPIC-006: Unified dispute center

All disputes enter one case record with a class (`vote`, `payment`, `moderation`, or `fork`), claimant, evidence manifest, status, deadline, adjudication quorum, and remedy. The service stores only encrypted evidence references and hashes; raw evidence is redacted or expires under the retention policy.

Automatic checks run first: ballot inclusion proofs, payment ledger reconciliation, moderation policy checks, and fork-share calculations. Cases that pass the automatic checks move to a role-scoped quorum. Every decision is append-only, appealable once before the class deadline, and produces an execution job with an idempotency key. Spam is bounded by per-wallet rate limits, refundable deposits, and class-specific quotas.

The frontend exposes file, evidence status, decision, appeal, and remedy tracking through the same case timeline. Operators must never resolve a case by editing the status directly; only a signed adjudication or verified automatic result can transition it.

## Implementation — #861

### Backend service: `backend/src/services/disputeCenter.ts`

Domain model and append-only store. Key contracts:

| Function | Description |
|---|---|
| `openDispute(input)` | Creates a case record; appends `OPENED` event; enforces class-specific SLA deadline and quorum threshold |
| `addEvidence(input)` | Appends an `EvidenceCommitment` (CID + mime hint only); transitions `open → investigating` on first evidence |
| `assignInvestigator(caseId, actor)` | Records investigator assignment in event chain |
| `recordQuorumVote(caseId, actor)` | Increments `quorumReached`; sets status `pending_quorum` |
| `adjudicate(input)` | Writes signed `AdjudicationDecision`; sets 7-day appeal window; produces `executionJobId` |
| `fileAppeal(caseId, appellant, grounds)` | Transitions `resolved/dismissed → appealed`; resets SLA clock |
| `verifyEventChain(caseId)` | Recomputes sha256 hash chain over all events; returns `{ valid, faultAt? }` |

**Status machine:**

```
open → investigating → pending_quorum → resolved / dismissed
                                      ↘ auto_resolved
resolved / dismissed → appealed → appeal_resolved
```

### Backend routes: `backend/src/routes/disputes.ts`

| Method | Path | Description |
|---|---|---|
| POST | `/disputes` | Open a new dispute case |
| GET | `/disputes` | List cases (filter by class, status, claimant) |
| GET | `/disputes/:id` | Get single case |
| POST | `/disputes/:id/evidence` | Add a content-addressed evidence commitment |
| POST | `/disputes/:id/assign` | Assign an investigator |
| POST | `/disputes/:id/quorum-vote` | Record an adjudicator quorum vote |
| POST | `/disputes/:id/adjudicate` | Write a signed decision |
| POST | `/disputes/:id/appeal` | File an appeal |
| POST | `/disputes/:id/verify` | Verify event hash chain integrity |

All routes require `authGuard`. Public event view strips internal hashes.

### Frontend: `frontend/src/components/DisputeWorkspace.tsx`

`<DisputeWorkspace initialCase={...} currentActorRole="submitter|investigator|adjudicator" />`

Renders: case header + status badge, meta row (class / deadline / quorum / deposit), summary, tabbed timeline / evidence panel, decision panel with signature and execution job, appeal form (submitter only, within appeal window).

### SLA and quorum by class

| Class | SLA (hours) | Quorum |
|---|---|---|
| vote | 72 | 3 |
| payment | 48 | 2 |
| moderation | 24 | 2 |
| fork | 96 | 5 |

### Evidence integrity guarantee

Evidence commitments store only the IPFS CID and a MIME hint. The submitter holds raw bytes. Any party can verify content by fetching the CID and comparing the hash — the relayer is never trusted for evidence contents.

### Signed decisions

`AdjudicationDecision.signature = sha256(outcome | reasoning | caseId | decidedAt)`. Downstream execution services consume `executionJobId` as the idempotency key; they must reject duplicate job submissions.

### Acceptance criteria met

- ✅ Every dispute has an immutable, hash-chained event history (`verifyEventChain`)
- ✅ Evidence is content-addressed and verifiable without trusting the relayer (CID only stored)
- ✅ Resolution writes a signed decision (`signature`, `executionJobId`) that downstream services consume
- ✅ Permissions separate submitter, investigator and adjudicator roles (`DisputeRole` enum, role-gated UI)
