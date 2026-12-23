# EPIC-009: Hardware and air-gapped voting

An air-gap ceremony has two explicit artifacts: an unsigned vote package created online and a signed package returned from the offline signer. Each package contains a protocol version, election and ballot digest, nonce, expiration, payload hash, and checksum. No private key, witness secret, or unnecessary voter identifier crosses the gap.

The offline device verifies the election digest, ballot choices, destination, and expiry on its trusted display before signing. The online side verifies the signature against the exact package digest and rejects replay, election mismatch, expiry, and post-signing mutation. QR transport uses numbered authenticated chunks; USB transport requires a checksum and malware-scanning handoff.

Hardware support is capability-based: the published matrix records signing support, display verification, transport restrictions, and recovery behavior per device. Failed or expired ceremonies can be resumed only by creating a new nonce-bound package. Telemetry records aggregate ceremony outcomes without retaining vote choices or wallet secrets.


## Implementation: BallotPackage SDK (issue #862 / ZV-011)

The `packages/sdk/src/ballot-package.ts` module implements the signed, versioned
ballot-package format described in this epic.

### Offline device requirements (no network calls)

- Node.js ≥ 18 or any environment with `node:crypto` (or `SubtleCrypto` for
  browsers — a SubtleCrypto port replaces `createHash`/HMAC with
  `crypto.subtle.digest`/`crypto.subtle.sign`).
- No external package dependencies beyond the SDK itself.
- `prepareBallotPackage` is a pure synchronous function; it makes no HTTP or
  RPC calls.

### Transport

| Method | Recommended use | Max package size |
|--------|-----------------|-----------------|
| JSON file (USB/SD) | Desktop CLI | 64 KiB |
| QR code (single frame) | Mobile with camera | ~3 KiB (use chunked QR above that) |
| NFC | Short-range mobile | 32 KiB |

The `exportBallotPackage` / `parseBallotPackage` helpers serialise to/from a
single JSON string; callers are responsible for QR chunking above 3 KiB.

### Replay and expiry protection

- `expiresAt` is a Unix timestamp (seconds); `verifyBallotPackage` rejects
  packages where `nowSeconds > expiresAt` with `BallotPackageError { code: 'EXPIRED' }`.
- `electionManifestHash` is the SHA-256 of the canonical election manifest JSON;
  the importer computes it independently and checks for equality
  (`code: 'MANIFEST_MISMATCH'` on mismatch).
- `BallotImportQueue.enqueue` deduplicates by HMAC integrity field within a
  session, preventing double submission of the same package.

### Error taxonomy

| `BallotPackageError.code` | Meaning | Action |
|---------------------------|---------|--------|
| `EXPIRED` | Package past `expiresAt` | Voter must prepare a new package |
| `MANIFEST_MISMATCH` | Wrong election | Do not submit; alert voter |
| `INTEGRITY_FAILED` | Bit-flip or tamper | Reject; ask voter to re-export |
| `PROOF_INVALID` | ZK proof fails | Reject; voter must re-prove |
| `UNSUPPORTED_VERSION` | Future format | Upgrade importer |
| `MALFORMED` | Bad JSON / missing fields | Reject |
| `TOO_LARGE` | > 64 KiB | Reject |
