/**
 * Secure Storage & Closure Isolation Helpers
 * Hardens state management against XSS exfiltration:
 * - Keeps sensitive data (auth tokens, private keys) in isolated module-level closures.
 * - Encrypts persisted state in localStorage using Web Crypto AES-GCM.
 * - Sanitizes state objects before logging or error reporting.
 */

// Isolated closure for sensitive auth tokens
let isolatedAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  isolatedAuthToken = token;
}

export function getAuthToken(): string | null {
  return isolatedAuthToken;
}

export function clearAuthToken(): void {
  isolatedAuthToken = null;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

async function deriveAesKey(secretKey: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(secretKey));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Encrypt data before storing in localStorage using Web Crypto AES-GCM.
 */
export async function encryptData(
  data: unknown,
  secretKey: string = "zkvote_store_key",
): Promise<string> {
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(secretKey);
    const plaintext = textEncoder.encode(JSON.stringify(data));
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext));
    return JSON.stringify({ v: 1, iv: toBase64(iv), ct: toBase64(ciphertext) });
  } catch {
    return "";
  }
}

/**
 * Decrypt data retrieved from localStorage.
 */
export async function decryptData<T>(
  encryptedStr: string,
  secretKey: string = "zkvote_store_key",
): Promise<T | null> {
  try {
    if (!encryptedStr) return null;
    const parsed = JSON.parse(encryptedStr) as { v?: number; iv?: string; ct?: string };
    if (parsed?.v !== 1 || !parsed.iv || !parsed.ct) return null;
    const key = await deriveAesKey(secretKey);
    const plaintext = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(parsed.iv) },
      key,
      fromBase64(parsed.ct),
    );
    return JSON.parse(textDecoder.decode(plaintext)) as T;
  } catch {
    return null;
  }
}

/**
 * Sanitize state before logging or sending error reports.
 * Scrubs tokens, private keys, vote choices, and raw secret values.
 */
export function sanitizeState<T extends Record<string, unknown>>(
  state: T,
): Partial<T> {
  if (!state || typeof state !== "object") return {};
  const sanitized: Record<string, unknown> = {};

  const SENSITIVE_KEYS = [
    "token",
    "authtoken",
    "secret",
    "privatekey",
    "unsubmittedvote",
    "votechoice",
    "credentials",
    "nullifier",
  ];

  for (const [key, value] of Object.entries(state)) {
    const lowerKey = key.toLowerCase();
    if (
      SENSITIVE_KEYS.some(
        (sk) => lowerKey.includes(sk) || lowerKey === sk.replace("_", ""),
      )
    ) {
      sanitized[key] = "[REDACTED]";
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      sanitized[key] = sanitizeState(value as Record<string, unknown>);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized as Partial<T>;
}
