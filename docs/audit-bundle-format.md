# Election audit bundle format (`zkvote-audit-bundle` v1)

An audit bundle is a directory an observer can verify offline with `node scripts/audit/verify-bundle.mjs <bundle-dir>`. It does not trust the relayer.

## Export (administrators only)

```bash
ZKVOTE_MASTER_KEY=... node scripts/audit/export-bundle.mjs <daoId> <proposalId> <out-dir>
```

This calls `GET /audit/bundles/:daoId/:proposalId`, which requires the `x-master-key` header. `ZKVOTE_RELAYER_URL` defaults to `http://localhost:3001`. The relayer answers `404` for an unknown proposal and `409` when the tally is not on-chain yet or the indexed votes do not match the tally.

## Verify

```bash
node scripts/audit/verify-bundle.mjs <out-dir> --vk-sha256 <hex>
```

`--vk-sha256` should be a value obtained independently of the bundle. Without it the verifier uses the pin in `manifest.json`, which only shows the bundle is self-consistent; the report says which was used (`vkPin`).

## Encoding

- Every JSON file is **canonical**: keys sorted at every level, no insignificant whitespace, UTF-8, no trailing newline. The verifier rejects any file whose bytes differ from its canonical re-encoding.
- A component hash is the SHA-256 of the file's bytes, in lowercase hex.
- Numbers that can exceed 2^53 (nullifiers, accumulators, field values) are decimal strings.

## Files

| File | Contents |
|---|---|
| `manifest.json` | `format`, `version`, `daoId`, `proposalId`, `components` (file name to SHA-256), `bundleSha256`, `vkSha256` |
| `proposal.json` | `daoId`, `proposalId`, `contractId`, `networkPassphrase`, `onChain` (the proposal as stored on-chain) |
| `membership-roots.json` | `{ roots: [{ ledger, root }] }`, membership-tree root history |
| `nullifiers.json` | `{ nullifiers: [decimal] }`, in chain order |
| `commitments.json` | `{ entries: [{ nullifier, ledger, txHash }] }`, one per accepted vote, same order. Never contains a vote choice |
| `tally.json` | `yes`, `no`, `numVotes`, `finalNullifierAccumulator`, `vk` (contract encoding), `proof` (`a`, `b`, `c` hex) |
| `events.json` | `fromLedger`, `toLedger`, `events: [{ ledger, txHash, type, payload, prevHash, hash }]`, `headHash`. Includes archived events; `choice` is removed from vote payloads |
| `audit-head.json` | `{ headHash, rows }`, the audit-log chain at export time |

`bundleSha256` is the SHA-256 of the component hashes concatenated in the file order above (alphabetical).

## Event hash chain

`prevHash` of the first event is 64 zeros. Each event's `hash` is:

```
SHA-256( prevHash || canonicalJson({ ledger, txHash, type, payload }) )
```

`headHash` equals the last event's `hash`, or 64 zeros when there are no events.

## Nullifier accumulator

Mirrors `accumulate_nullifier` in `contracts/voting`: starting from 0, each nullifier `n` updates `acc = SHA-256(be32(acc) || be32(n))`, where `be32` is a 32-byte big-endian encoding. The final value must equal `tally.finalNullifierAccumulator`.

## Groth16 public signals

The tally proof is checked against the signals in the order the contract uses (`contracts/voting/src/lib.rs`, `verify_tally_proof_data`):

`[daoId, proposalId, numVotes, yes, no, finalNullifierAccumulator]`

Byte encodings follow `scripts/utils/convert-vk-to-hex.js`: G1 is `x || y`; G2 is `x_c1 || x_c0 || y_c1 || y_c0`.

## Verification checks

The verifier runs these in order and stops at the first failure. Each failure reports a check name and a reason.

1. `manifest`: format, version, and component list.
2. `component:<file>`: the file parses, is canonical, and hashes to its manifest value.
3. `bundle-hash`: `bundleSha256` matches the component hashes.
4. `proposal`: `daoId` and `proposalId` match the manifest.
5. `vk-pin`: `sha256(canonicalJson(tally.vk))` equals `vkSha256`.
6. `nullifier-set`: recomputed accumulator equals the tally value.
7. `commitments`: one commitment per nullifier, in the same order.
8. `tally-counts`: `yes + no = numVotes = nullifier count`.
9. `events`: ledgers are non-decreasing and inside the range; each hash chains; `headHash` matches.
10. `events-nullifiers`: the nullifier list equals the `vote_cast` events.
11. `membership-roots`: the root history equals the membership events.
12. `audit-chain`: every audit row hash is recomputed and chains from `genesis` to `headHash`.
13. `tally-proof`: Groth16 verification with snarkjs.

Exit codes: `0` all checks passed; `1` a check failed (JSON report on stdout); `2` usage error or the bundle could not be read.

## Limitations of v1

- The verifier proves internal consistency and the tally proof. To show the bundle matches the chain, compare `events`, `vk` and `proof` against an independent node.
- `audit-head.json` carries the whole audit log, including request parameters and hashed token and IP identifiers. Review it before sharing a bundle outside the organisation.
- The voting contract requires the accumulator to be below the BN254 scalar field, so elections whose SHA-256 accumulator exceeds it cannot publish a tally, and therefore cannot be exported.
- Events that the relayer never indexed cannot be exported; the vote count check refuses the bundle.
