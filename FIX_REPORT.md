# P1 Remediation Report — Proposal Data Availability

## Scope and status

This branch adds a backward-compatible DA commitment API to the voting contract, persistent share storage, bounded sampling/reconstruction, a fail-closed vote precondition, DA endpoints, frontend creation/read paths, Kysely migration tracking, tenant scoping, metrics/alerts, an empirical test suite, and CI gates.

**Status: partially remediated; not production-ready as Celestia DA.** The current share format, erasure coding, and binary Merkle proof are a local prototype. They are not Celestia shares or Namespaced Merkle Tree proofs, and no Celestia header/consensus light client is present. The contract binds a root, but does not prove that the root was published to Celestia. The acceptance criterion “Celestia light-client availability proof” remains open and must be satisfied before representing this fix as a production Celestia integration.

## Blast radius

- Proposal metadata upload response now includes `daRoot`, `namespace`, and `contentHash`; upload fails if durable share persistence fails.
- Frontend proposal creation calls the DA-aware Soroban entrypoint. Existing `create_proposal` remains available for legacy clients.
- With `DA_REQUIRED` enabled (default), backend vote submission requires the Soroban commitment and a successful sample/reconstruction check. Proposals created by old contract deployments without `get_proposal_da` will fail the precondition; upgrade the voting contract and coordinate rollout before enabling the new backend.
- Proposal metadata can be reconstructed from persisted shares after IPFS/Pinata content is removed. Share storage currently uses the backend SQLite volume, so it remains in the same operational failure domain as the backend.
- DA endpoint bodies are limited to 100 KiB; the expected proposal metadata is within this bound.
- SQLite migration adds tenant-scoped DA tables and auditable null backfills. DA u64 values/identifiers use decimal `TEXT` representation to avoid JavaScript number precision loss.

## Log and hash audit

The repository has no checked-in `access.log` artifact or evidence of deployed log retention/configuration. Runtime request logging is structured application output, not an `access.log` file: it records method/path/status/context and, unless disabled, only request body key names. IP values are omitted by default; `LOG_CLIENT_IP=hash` stores a truncated SHA-256, while `plain` exposes the address and should not be enabled without a retention review. DA roots/CIDs can appear in request paths and are public content identifiers.

Vote submission logs the Soroban transaction/Horizon hash on success and logs dao/proposal identifiers on simulation and submission paths. No remote Horizon provider logs or production access logs were available to inspect in this code-only remediation. Before deployment, run a retention/access audit on Fly stdout, log drains, and the configured Horizon/RPC provider; search for `txHash`, `request_start`, `request_end`, `/vote`, CIDs, and client IP fields. Do not claim production log purging based only on repository source.

## Verification performed

- Backend `typecheck`/build and `migrate:parity` validate TypeScript and synchronous/Kysely schema agreement.
- `test:empirical` runs direct `tsx --test` suites without `RELAYER_TEST_MODE`, including proof/reconstruction, Pinata-eviction simulation, tenant isolation, and 100 parallel verifier calls.
- Rust voting tests cover DA commitment storage/readback.
- Frontend type-check/build covers DA-aware proposal creation and on-chain root display path.
- Docker topology test runs the empirical DA suite in an isolated Docker container with a temporary SQLite volume.
- `wasm32v1-none`, `snarkjs@0.7.5`, and `@stellar/stellar-sdk@15.1.0` are pinned and checked in CI.

## Required follow-up before production sign-off

1. Replace the prototype share encoding/provider with a Celestia light-node integration that verifies trusted headers and NMT inclusion proofs, and test against a real Celestia devnet/testnet.
2. Replicate DA shares outside the backend SQLite failure domain and prove recovery after backend volume loss.
3. Deploy the new voting WASM, verify the on-chain `get_proposal_da` method, then enable `DA_REQUIRED`; explicitly decide how legacy active proposals are handled.
4. Exercise 100 concurrent requests through the deployed proxy/relayer/RPC/DA topology (including Horizon throttling and the actual container CPU/memory limits), not just an in-process verifier.
5. Perform the production log-retention and Horizon-provider audit described above; retain access/Horizon hash findings with timestamps and provider evidence.
