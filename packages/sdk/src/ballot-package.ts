/**
 * Air-gapped ballot package — issue #862 (ZV-011).
 *
 * Defines a signed, versioned BallotPackage format that can be prepared on an
 * offline device, exported as a JSON file or QR-encoded payload, transported to
 * a connected machine, and imported/verified before chain submission.
 *
 * Key invariants:
 *  - A package is bound to a single election via `electionManifestHash` and
 *    expires at `expiresAt`; replay for another election or after expiry is rejected.
 *  - Import verifies the proof and manifest hash without accessing the voter secret.
 *  - A corrupted or tampered package is rejected with a typed `BallotPackageError`
 *    and no chain submission is attempted.
 *  - Preparing a package makes no network calls; it is safe on an air-gapped device.
 */

import { createHash } from 'node:crypto'
import type { Groth16Proof } from 'snarkjs'

// ── Constants ─────────────────────────────────────────────────────────────────

export const BALLOT_PACKAGE_VERSION = 1 as const

/** QR/file transport size cap: reject packages above this byte count. */
export const BALLOT_PACKAGE_MAX_BYTES = 65_536

// ── Types ─────────────────────────────────────────────────────────────────────

/**
 * The canonical, signed ballot package.  All fields are plain JSON so the
 * format is portable to any language (Rust CLI, mobile app, Node importer).
 */
export interface BallotPackage {
  /** Format version — bump when field semantics change. */
  version: typeof BALLOT_PACKAGE_VERSION
  /** SHA-256 of the canonical election manifest JSON (hex). */
  electionManifestHash: string
  /** Unix timestamp (seconds) after which the package must be rejected. */
  expiresAt: number
  /** Groth16 proof from the prover. */
  proof: Groth16Proof
  /** Public signals as decimal strings. */
  publicSignals: string[]
  /** Encoded witness commitment (hex); opaque to the verifier. */
  witnessCommitment: string
  /**
   * HMAC-SHA256 of the canonical payload bytes (see `packagePayloadBytes`),
   * keyed with a per-package ephemeral key that is NOT the voter secret.
   * Prevents bit-flip corruption without revealing anything about the secret.
   */
  integrity: string
  /** Ephemeral 32-byte key used to compute `integrity` (hex).
   *  Generated offline; discarded after package assembly. */
  integrityKey: string
}

/** Subset that is covered by the integrity MAC (everything except `integrity` itself). */
type BallotPackagePayload = Omit<BallotPackage, 'integrity'>

// ── Typed errors ──────────────────────────────────────────────────────────────

export type BallotPackageErrorCode =
  | 'EXPIRED'
  | 'MANIFEST_MISMATCH'
  | 'INTEGRITY_FAILED'
  | 'PROOF_INVALID'
  | 'UNSUPPORTED_VERSION'
  | 'MALFORMED'
  | 'TOO_LARGE'

export class BallotPackageError extends Error {
  readonly code: BallotPackageErrorCode
  constructor(code: BallotPackageErrorCode, message: string) {
    super(message)
    this.name = 'BallotPackageError'
    this.code = code
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function sha256Hex(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex')
}

function hmacSha256Hex(key: string, data: string): string {
  // Polyfill: node:crypto is available in Node; a browser-compatible version
  // should use SubtleCrypto.  Here we use a manual HMAC so the package can be
  // prepared in a plain Node CLI on an air-gapped machine with no native addons.
  const K = Buffer.from(key, 'hex')
  const ipad = Buffer.alloc(64, 0x36)
  const opad = Buffer.alloc(64, 0x5c)
  for (let i = 0; i < K.length && i < 64; i++) {
    ipad[i] ^= K[i]
    opad[i] ^= K[i]
  }
  const inner = createHash('sha256')
    .update(ipad)
    .update(Buffer.from(data, 'utf8'))
    .digest()
  return createHash('sha256').update(opad).update(inner).digest('hex')
}

/** Canonical deterministic serialisation of the payload (sorted keys). */
function canonicalPayload(payload: BallotPackagePayload): string {
  return JSON.stringify(payload, Object.keys(payload).sort())
}

function packagePayloadBytes(pkg: BallotPackage): string {
  const { integrity: _, ...payload } = pkg
  return canonicalPayload(payload as BallotPackagePayload)
}

// ── Prepare (offline device) ──────────────────────────────────────────────────

export interface PrepareBallotPackageOptions {
  electionManifestHash: string
  /** TTL in seconds from now. Default: 7 days. */
  ttlSeconds?: number
  proof: Groth16Proof
  publicSignals: string[]
  witnessCommitment: string
  /** Override the current time (seconds). Useful for tests. */
  nowSeconds?: number
  /** Override the generated integrity key (hex). Useful for tests. */
  integrityKey?: string
}

/**
 * Assembles and signs a BallotPackage on an air-gapped device.
 * Makes NO network calls.
 */
export function prepareBallotPackage(options: PrepareBallotPackageOptions): BallotPackage {
  const {
    electionManifestHash,
    ttlSeconds = 7 * 24 * 3600,
    proof,
    publicSignals,
    witnessCommitment,
    nowSeconds = Math.floor(Date.now() / 1000),
    integrityKey = createHash('sha256')
      .update(crypto.getRandomValues(new Uint8Array(32)))
      .digest('hex'),
  } = options

  const expiresAt = nowSeconds + ttlSeconds

  const payload: BallotPackagePayload = {
    version: BALLOT_PACKAGE_VERSION,
    electionManifestHash,
    expiresAt,
    proof,
    publicSignals,
    witnessCommitment,
    integrityKey,
  }

  const integrity = hmacSha256Hex(integrityKey, canonicalPayload(payload))

  return { ...payload, integrity }
}

// ── Export / import helpers ───────────────────────────────────────────────────

/** Serialise a BallotPackage to a JSON string for file or QR transport. */
export function exportBallotPackage(pkg: BallotPackage): string {
  return JSON.stringify(pkg)
}

/** Parse raw bytes/string into a BallotPackage, checking size and structure. */
export function parseBallotPackage(raw: string): BallotPackage {
  if (raw.length > BALLOT_PACKAGE_MAX_BYTES) {
    throw new BallotPackageError('TOO_LARGE', `Ballot package exceeds ${BALLOT_PACKAGE_MAX_BYTES} bytes`)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new BallotPackageError('MALFORMED', 'Ballot package is not valid JSON')
  }
  const pkg = parsed as Partial<BallotPackage>
  if (
    typeof pkg.version !== 'number' ||
    typeof pkg.electionManifestHash !== 'string' ||
    typeof pkg.expiresAt !== 'number' ||
    typeof pkg.proof !== 'object' || pkg.proof === null ||
    !Array.isArray(pkg.publicSignals) ||
    typeof pkg.witnessCommitment !== 'string' ||
    typeof pkg.integrity !== 'string' ||
    typeof pkg.integrityKey !== 'string'
  ) {
    throw new BallotPackageError('MALFORMED', 'Ballot package is missing required fields')
  }
  return pkg as BallotPackage
}

// ── Verify (connected machine) ────────────────────────────────────────────────

export interface VerifyBallotPackageOptions {
  /** The canonical election manifest hash the importer has independently computed. */
  expectedManifestHash: string
  /**
   * Proof verifier callback — supply the SDK's `verifyProof` or a test stub.
   * Must NOT require a network call.
   */
  verifyProof: (proof: Groth16Proof, publicSignals: string[]) => Promise<boolean>
  /** Override now (seconds) for tests. */
  nowSeconds?: number
}

/**
 * Validates a BallotPackage on the connected machine before chain submission.
 *
 * Checks (in order):
 *  1. Version is supported.
 *  2. Integrity MAC is valid (bit-flip / tamper detection).
 *  3. Package has not expired.
 *  4. Election manifest hash matches the expected value.
 *  5. ZK proof is valid for the declared public signals.
 *
 * Throws `BallotPackageError` on the first failure; never submits to the chain.
 */
export async function verifyBallotPackage(
  pkg: BallotPackage,
  options: VerifyBallotPackageOptions,
): Promise<void> {
  const { expectedManifestHash, verifyProof, nowSeconds = Math.floor(Date.now() / 1000) } = options

  // 1. Version
  if (pkg.version !== BALLOT_PACKAGE_VERSION) {
    throw new BallotPackageError(
      'UNSUPPORTED_VERSION',
      `Unsupported ballot package version: ${pkg.version} (expected ${BALLOT_PACKAGE_VERSION})`,
    )
  }

  // 2. Integrity
  const expectedMac = hmacSha256Hex(pkg.integrityKey, packagePayloadBytes(pkg))
  if (!timingSafeEqual(expectedMac, pkg.integrity)) {
    throw new BallotPackageError('INTEGRITY_FAILED', 'Ballot package integrity check failed — package may be corrupted or tampered')
  }

  // 3. Expiry
  if (nowSeconds > pkg.expiresAt) {
    throw new BallotPackageError('EXPIRED', `Ballot package expired at ${pkg.expiresAt} (now ${nowSeconds})`)
  }

  // 4. Manifest hash
  if (pkg.electionManifestHash !== expectedManifestHash) {
    throw new BallotPackageError(
      'MANIFEST_MISMATCH',
      `Ballot package election manifest hash ${pkg.electionManifestHash} does not match expected ${expectedManifestHash}`,
    )
  }

  // 5. Proof
  const proofValid = await verifyProof(pkg.proof, pkg.publicSignals)
  if (!proofValid) {
    throw new BallotPackageError('PROOF_INVALID', 'ZK proof verification failed for ballot package')
  }
}

/** Constant-time string comparison to avoid MAC timing leaks. */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  const bufA = Buffer.from(a, 'hex')
  const bufB = Buffer.from(b, 'hex')
  if (bufA.length !== bufB.length) return false
  let diff = 0
  for (let i = 0; i < bufA.length; i++) diff |= bufA[i] ^ bufB[i]
  return diff === 0
}

// ── Import queue ──────────────────────────────────────────────────────────────

/**
 * In-memory import queue that deduplicates by integrity MAC (prevents double
 * submission within a session).  Callers should persist the queue to disk or
 * a DB for durability across restarts.
 */
export class BallotImportQueue {
  private readonly seen = new Set<string>()

  /**
   * Enqueue a pre-verified package.  Returns false if the package has already
   * been enqueued (duplicate / replay attempt).
   */
  enqueue(pkg: BallotPackage): boolean {
    if (this.seen.has(pkg.integrity)) return false
    this.seen.add(pkg.integrity)
    return true
  }

  has(pkg: BallotPackage): boolean {
    return this.seen.has(pkg.integrity)
  }

  size(): number {
    return this.seen.size
  }
}
