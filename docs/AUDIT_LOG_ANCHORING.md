# Audit log anchoring

The audit log is a SHA-256 hash chain (`backend/src/services/audit.ts`). On its
own it only detects careless edits: anyone who can write to the database can
recompute every hash. The relayer therefore publishes the chain head outside the
database and checks the database against it.

## Setup

1. Create a Stellar account used for nothing else, and fund it (base reserve,
   one data entry and transaction fees).
2. Set `AUDIT_ANCHOR_SECRET_KEY` to its secret. Keep the secret in the secret
   manager, not in the database or its backups.
3. Set `HORIZON_URL` and `NETWORK_PASSPHRASE` to the **same** network.
4. Optional: `AUDIT_ANCHOR_INTERVAL_MS` (default one hour).

Use one anchor account per database.

## What runs

At startup and then once per interval:

1. Read the recent anchors from Horizon.
2. Verify the hash chain, then compare it with the anchors.
3. Record the result in `audit_verifications`.
4. If everything agrees and the head has moved, publish a new anchor. A mismatch
   is never anchored over, so it keeps alerting until someone resolves it.

An anchor is a `ManageData` operation named `zkvote_audit_head` whose 48-byte
value is the head's row id (u64), row timestamp in ms (u64) and hash (32 bytes).

Without `AUDIT_ANCHOR_SECRET_KEY` the chain is still verified on schedule, but
a full rewrite cannot be detected.

## Alerts

| Alert | Meaning |
|---|---|
| `ZKVoteAuditChainBroken` | Chain broken, or database disagrees with an anchor |
| `ZKVoteAuditAnchorStale` | No confirmed anchor cycle for 3 hours. Raise the threshold if the interval is longer than that |

The log events are `audit_chain_broken`, `audit_anchor_unavailable` and
`audit_anchor_publish_failed`.

## Trust model

| Attacker has | Outcome |
|---|---|
| Database write access | Any change to an anchored row, or removal of a row younger than the retention window, is detected on the next cycle |
| Database and anchor secret | Can publish false anchors, but cannot remove earlier ones from ledger history. An auditor comparing all anchors finds the contradiction |
| Control of the relayer process | Can suppress checks. Run an independent verifier or alert on the stale-anchor metric |

Limits:

- Rows written since the last anchor can be altered undetectably.
- Horizon is trusted to report operations faithfully; use your own if required.
- Testnet and futurenet resets erase anchors.

## Retention

Anchors are ledger history. The data entry holds only the latest one; older ones
remain as operations, for as long as your Horizon provider retains history. For
long-term evidence, use a full-history Horizon or export the account's
operations periodically.

Database rows are archived after `AUDIT_LOG_RETENTION_DAYS`. A missing row whose
anchor is older than that window is treated as archived. Keep the archive files
if you need to re-verify archived history against old anchors.
