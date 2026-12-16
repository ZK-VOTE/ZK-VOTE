/**
 * Privacy scrubber for error events (#1091).
 *
 * Applied to every string and nested value before an event leaves the browser.
 * Keys whose names indicate vote data, proof material or secrets are replaced
 * wholesale. Strings are scanned for Stellar addresses (reduced to a 4-character
 * suffix) and long encoded blobs (proof bytes, signatures, XDR).
 *
 * Cost: O(s) time for s total characters in the event, since every regex is
 * linear (fixed character classes, no nested quantifiers). Depth is capped so
 * a cyclic or very deep payload cannot exhaust the stack.
 */

const SENSITIVE_KEY =
  /proof|nullifier|secret|blinding|vote|choice|signature|xdr|seed|mnemonic|private|witness|commitment/i;
const STELLAR_ADDRESS = /\b([GMSC])[A-Z2-7]{51,64}([A-Z2-7]{4})\b/g;
// 64 covers hex-encoded 32-byte values (nullifiers, commitments, hashes).
const ENCODED_BLOB = /[A-Za-z0-9+/_-]{64,}={0,2}/g;
// Field elements written in decimal can be shorter than the blob threshold.
const LONG_NUMBER = /\d{30,}/g;
const VOTE_ASSIGNMENT =
  /\b((?:vote|choice)[A-Za-z_]{0,16}["']?\s{0,4}[:=]\s{0,4}["']?)[A-Za-z0-9]+/gi;
const MAX_DEPTH = 8;
const REDACTED = "[redacted]";

export function scrubString(value: string): string {
  return value
    .replace(
      STELLAR_ADDRESS,
      (_m, first: string, last: string) => `${first}…${last}`,
    )
    .replace(ENCODED_BLOB, "[blob]")
    .replace(LONG_NUMBER, "[number]")
    .replace(VOTE_ASSIGNMENT, `$1${REDACTED}`);
}

export function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return "[truncated]";
  if (typeof value === "string") return scrubString(value);
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, depth + 1));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value)) {
      out[key] = SENSITIVE_KEY.test(key) ? REDACTED : scrubValue(v, depth + 1);
    }
    return out;
  }
  return value;
}
