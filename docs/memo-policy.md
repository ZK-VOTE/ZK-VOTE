# Transaction memo privacy policy

Stellar memos are written to the public ledger and cannot be changed or deleted. The relayer therefore treats every memo as published data.

## Allowed forms

| Form | Field | Rule |
|---|---|---|
| Text memo | `memo` | UTF-8, at most 28 bytes (Stellar `MEMO_TEXT`). Measured in bytes, not characters. Over-length memos are rejected, never truncated. |
| Hash memo | `memoHash` | Exactly 64 hex characters, decoded to a 32-byte `MEMO_HASH`. Publishes only a commitment. |

`memo` and `memoHash` are mutually exclusive. A batch (`POST /pay/batch`) requires every op to carry the same memo, because Stellar allows one memo per transaction.

## Denylist

Text memos are rejected if they contain:

- a fragment of a Stellar account, secret, contract or muxed address (20 or more base32 characters; a full address is already over the byte limit);
- an email address;
- a phone-like number (10 or more consecutive digits, or a leading `+` followed by digits);
- a control character (always rejected, even with an override).

The denylist is a best-effort guard, not PII detection. Use a hash memo for anything sensitive.

## Override

A denylist match can be waived for one op by sending:

```json
"memoPolicyOverride": { "reason": "customer receipt reference" }
```

`reason` must be 10 to 200 characters. Each use writes a `memo_policy_override` audit row containing the memo's byte length and the reason. The memo text itself is not stored.

The override never waives the byte limit or the control-character rule.

## Hash reference

When a correlation ID is needed, compute SHA-256 of the reference and send it as `memoHash`. The ledger then shows only the hash. The payment UI does this when "Publish only a hash of this reference" is checked; the plain text is hashed in the browser and never sent.

Trade-off: a hash cannot be reversed to the reference, but it can be confirmed by anyone who already knows the reference. Use a random high-entropy reference when the value must stay private.

## Where it is enforced

- `backend/src/validation/memo-policy.ts`: the policy.
- `backend/src/validation/schemas.ts`: `paymentOpSchema` and `payBatchRequestSchema`.
- `backend/src/services/payments.ts`: `toStellarMemo` attaches the memo to the transaction before signing. Previously the single-payment memo was attached after `build()` and silently dropped, and batch memos were never attached.
- `backend/src/routes/pay.ts`: override audit logging.
- `frontend/src/components/PayPanel.tsx`: warning text and hash toggle.
