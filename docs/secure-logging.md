# Secure Logging with PII Redaction

## Overview
This document describes the PII redaction and secure logging system, the
log-retention policy, and the CI enforcement rules for sensitive-field logging.

## Accessibility Target (frontend)

WCAG 2.2 AA is the project-wide accessibility target. See
`docs/ACCESSIBILITY.md` for the full policy, documented exceptions, and
keyboard-navigation requirements.

## Log-Retention Policy

### Application Logs
| Environment  | Retention | Storage         | Notes                                      |
|--------------|-----------|-----------------|-------------------------------------------|
| Production   | 30 days   | Rotating files  | Compressed after 24 h; deleted at day 30  |
| Staging      | 14 days   | Rotating files  | Same rotation as production               |
| Development  | No limit  | stdout / files  | Never shipped; not subject to retention   |

Logs are **append-only** during the retention window. No entry may be mutated
or deleted before the retention period expires. After expiry, logs are
destroyed and cannot be recovered.

**Enforcement:** A cron job or log-shipping agent (e.g. Loki, Fluentd) must
be configured to enforce these TTLs. The application itself does not delete
log files; that responsibility belongs to the infrastructure layer.

### Audit Logs
Audit log entries (produced by `appendAudit()`) are retained for **90 days**
and are subject to the same append-only constraint. They must not contain raw
PII — the `redactBody()` and `redactPii()` helpers are applied before every
write.

### In-Memory Bounds
The in-process audit store is capped at 10 000 entries (`MAX_AUDIT_LOG_SIZE`).
Excess entries are evicted from the head (oldest first). Persistent audit
storage must be wired separately for production.

## Redaction Policy

### Field-Based Redaction
The following fields are automatically redacted:
- proof, nullifier, commitment, root, signature
- secret, password, jwt, token, privateKey / private_key
- seed, mnemonic, authorization, cookie, credential
- choice, voteChoice, walletAddress, voterPublicKey (vote anonymity fields)

### Pattern-Based Redaction
- Stellar Address (G…): truncated to first 4 + last 4 chars
- Stellar Secret (S…): fully replaced with `[STELLAR_SECRET]`
- IPv4 Addresses: replaced with `[IP:<8-hex-hash>]` (deterministic pseudonym)
- 64-hex Transaction Hashes: replaced with `[TX:<8-hex>…]`
- IPFS CIDs (Qm… / bafy…): replaced with `[IPFS:<8-char>…]`

Pattern-based redaction runs on **every** string value, regardless of field
name or log level. It cannot be disabled in production.

### Extended Corpus (CI-verified)
The redaction test suite (`backend/test/logger.redaction.test.ts`) verifies
the following value types never appear in log output:
- Stellar public keys and secret keys
- IPv4 addresses
- 64-hex transaction and nullifier hashes
- IPFS CIDs
- ZK proof bytes (hex-encoded proof components)
- Wallet IDs (Stellar pubkey format)
- PII embedded in memo / free-text fields

### Log-Level Redaction
Field-name redaction is never relaxed in production (`IS_PRODUCTION` guard).
In development, the `detailedLevels: ["debug"]` policy relaxes field-name
exclusion so developers can inspect values, but pattern-based redaction still
runs on every string.

## CI Enforcement

A lint rule (`no-console` in `backend/.eslintrc` / lint.yml) blocks
`console.log` in `backend/src`. Use the structured `log()` or `createLogger()`
helpers instead, which apply redaction automatically.

New code that writes sensitive fields (nullifiers, proofs, wallet addresses,
IPs) directly to a logger without going through `redact()` will be caught by
the canary test suite in CI.

## Configuration

Environment Variables:
- LOG_LEVEL: Minimum log level (default: info)
- NODE_ENV: Environment (default: development)
- SERVICE_NAME: Service name (default: relayer)
- LOG_SAMPLE_RATE: Trace sampling rate in [0, 1] (default: 1)

## Correlation IDs

Every HTTP request gets a correlation ID (`ctx`) and a W3C trace ID
(`traceId`, propagated via the `traceparent` header). The request logging
middleware runs the downstream chain inside an AsyncLocalStorage context, so
every log call made by routes, services, or async work spawned from the
request automatically carries the same `ctx` and `traceId` fields.

- Correlation context: `runWithContext({ ctx, traceId, path, method }, fn)`
- Read active context: `getRequestContext()`

## Usage

```ts
import { logger } from "../services/logger.js";
logger.info("user_vote_cast", { dao: daoId }); // voter address never logged
```

Error Logging:
```ts
try {
  // ...
} catch (error) {
  logger.error("operation_failed", { error: error.message });
}
```

## Testing
```
cd backend && npm test -- logger.redaction
```

## GDPR Compliance
- PII is automatically redacted before any log write
- Stellar addresses are partially redacted; secrets are fully removed
- IP addresses are replaced with a deterministic hash (not reversible)
- No sensitive data reaches production logs
