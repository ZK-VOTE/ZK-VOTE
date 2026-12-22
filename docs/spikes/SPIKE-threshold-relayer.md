# Spike: Relayer single-key compromise vs 2-of-3 quorum

## Question

Does one stolen signing credential suffice to authorize a relayer payment before
and after enabling threshold mode?

## Test model

The deterministic Stellar SDK test builds transactions with a real transaction
hash and uses Ed25519 signatures verified by Stellar SDK. It does not set
`RELAYER_TEST_MODE=true` and does not contact Horizon, Vault, or a Dockerized
production-like backend.

- **Before:** `LocalKeypairSigner` signs with one Stellar key; the resulting
  single signature verifies and is sufficient under the legacy single-signer
  account model.
- **After:** `ThresholdRelayerSigner` verifies signatures from distinct
  participants. One successful participant plus two unavailable custodians
  fails without attaching any signature. Two valid participants produce two
  verifiable signatures. Wrong-source and invalid signatures fail closed.
- **Concurrency:** 100 independently built transactions are signed concurrently;
  each transaction retains exactly its own two valid signatures.
- **Deployment defense in depth:** the production-configured coordinator checks
  the Horizon account's live thresholds and active signer set before asking any
  custodian to sign. A missing Horizon response or changed signer configuration
  blocks signing.

## Run

The backend's `test:threshold` script executes this targeted suite outside the
serial test-mode suite. Vault adapter tests separately mock Transit HTTP and
verify the 32-byte hash request, signed response, TLS requirement, and token
file permissions.

## Result and limitations

The local SDK spike passes. It demonstrates the cryptographic/API behavior, not
an end-to-end real-Docker topology, live Vault quorum, deployed Stellar signer
weights, or production Horizon history. This implementation is Stellar-native
multisignature over three independently held Ed25519 keys; it is not Shamir
sharing or a FROST DKG. Mainnet activation requires a reviewed, authorized
on-chain weight transition and a live testnet rehearsal through three separate
Vault/HSM custodians. Current repository migration parity is independently
broken (SQLite/PostgreSQL migration history drift); this change adds no key
material persistence or new SQL migration.
