# Supply-Chain & Dependency Policy Runbook (ZV-87 / SPIKE-125)

## 1. Dependency Classification & Review
- All packages are classified in `backend/src/services/dependency-policy.json` under `patch-safe`, `proof-sensitive`, or `ceremony-linked`.
- Any PR modifying `ceremony-linked` or `proof-sensitive` dependencies requires `supply-chain/sign-off` from a maintainer and a ceremony/parity verification plan.

## 2. CI & Build Hygiene
- **Immutable installs**: Dockerfiles and CI workflows must use `npm ci` (never `npm install`).
- **SHA-pinned Actions**: Third-party GitHub Actions in `.github/workflows/` must be pinned to full 40-character commit SHAs.
- **Node Engine**: All `package.json` manifests and Dockerfiles target Node `>=20.0.0`.
- **SBOM**: Generated on release via `node scripts/generate-sbom.mjs` and audited with `npm audit --audit-level=high` and `cargo audit`.

## 3. Signing-Key Rotation (`sign-wasm.sh` / `sign-circuits.sh`)
1. Generate a new offline signing keypair and publish the new public key fingerprint in the release manifest.
2. Re-sign current WASM and circuit artifacts (`scripts/sign-wasm.sh`, `scripts/sign-circuits.sh`) and verify signatures before publishing.
3. Revoke the superseded key after the grace window and record the rotation in the security changelog.
