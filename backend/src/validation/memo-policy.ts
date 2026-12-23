/**
 * Transaction memo privacy policy.
 *
 * A Stellar text memo is written to the public, immutable ledger. This module
 * is the single source of truth for which memos the relayer accepts:
 *
 *  - text memos: UTF-8, at most MEMO_TEXT_MAX_BYTES bytes (Stellar MEMO_TEXT).
 *    Over-length memos are rejected, never truncated.
 *  - hash memos: 64 hex characters, decoded to a 32-byte MEMO_HASH. Callers
 *    use these when a correlation ID is needed without publishing it.
 *  - denylist: text that looks like a Stellar address, an email address, or a
 *    phone number, and control characters. Matches are rejected unless the
 *    caller supplies an audited override.
 *
 * The denylist is a best-effort guard, not PII detection. Every check is a
 * linear-time scan with bounded quantifiers, so cost is O(bytes of memo).
 */

export const MEMO_TEXT_MAX_BYTES = 28;
export const MEMO_HASH_HEX_LENGTH = 64;
export const MEMO_OVERRIDE_MIN_REASON_LENGTH = 10;

const HASH_HEX = /^[0-9a-fA-F]{64}$/;

/**
 * A fragment of a Stellar account, secret, contract or muxed address. A full
 * address (56+ chars) never fits in 28 bytes, so the risk is a truncated one:
 * 20+ base32 characters starting G/S/C/M and containing a digit.
 */
const ADDRESS_PATTERN = /\b(?=[A-Z]{0,27}[2-7])[GSCM][A-Z2-7]{19,}/;
const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/;
/** A run of 10+ digits, or a leading "+" followed by 7+ digits or separators. */
const PHONE_PATTERN = /\d{10,}|\+\d[\d\s().-]{6,}/;
const CONTROL_CHARACTER = /\p{Cc}/u;

export type MemoRejectionCode =
  | "memo_too_long"
  | "memo_control_character"
  | "memo_personal_or_address_data"
  | "memo_hash_invalid";

export type MemoCheck =
  | { ok: true }
  | { ok: false; code: MemoRejectionCode; message: string };

/** Byte length of a text memo in UTF-8, the unit Stellar enforces. */
export function memoByteLength(memo: string): number {
  return Buffer.byteLength(memo, "utf8");
}

/** Returns the denylist category a memo matches, or null when it is clean. */
export function findUnsafeMemoContent(memo: string): string | null {
  if (ADDRESS_PATTERN.test(memo)) return "a Stellar address";
  if (EMAIL_PATTERN.test(memo)) return "an email address";
  if (PHONE_PATTERN.test(memo)) return "a phone number";
  return null;
}

/**
 * Validate a text memo against the policy.
 * @param memo Candidate text memo.
 * @param overridden True when the caller supplied an audited override; this
 *   waives only the denylist, never the byte limit or control-character rule.
 */
export function validateTextMemo(memo: string, overridden: boolean): MemoCheck {
  if (memoByteLength(memo) > MEMO_TEXT_MAX_BYTES) {
    return {
      ok: false,
      code: "memo_too_long",
      message: `Memo must be ${MEMO_TEXT_MAX_BYTES} bytes or fewer (UTF-8); it is never truncated`,
    };
  }
  if (CONTROL_CHARACTER.test(memo)) {
    return { ok: false, code: "memo_control_character", message: "Memo must not contain control characters" };
  }
  const category = findUnsafeMemoContent(memo);
  if (category && !overridden) {
    return {
      ok: false,
      code: "memo_personal_or_address_data",
      message: `Memo appears to contain ${category}. Memos are public and permanent; use a hash memo instead or supply memoPolicyOverride`,
    };
  }
  return { ok: true };
}

/** Validate a hash memo: exactly 64 hex characters (32 bytes). */
export function validateHashMemo(hex: string): MemoCheck {
  if (!HASH_HEX.test(hex)) {
    return { ok: false, code: "memo_hash_invalid", message: "Memo hash must be 64 hex characters" };
  }
  return { ok: true };
}

/** The memo fields of one payment op, as the policy sees them. */
export interface MemoFields {
  memo?: string;
  memoHash?: string;
}

/** True when two ops carry the same memo; Stellar allows one memo per transaction. */
export function sameMemo(a: MemoFields, b: MemoFields): boolean {
  return (a.memo ?? null) === (b.memo ?? null) && (a.memoHash ?? null) === (b.memoHash ?? null);
}
