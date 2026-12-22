/**
 * Tests for the air-gapped ballot package (issue #862 / ZV-011).
 *
 * All tests run offline — no network calls are made.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  prepareBallotPackage,
  exportBallotPackage,
  parseBallotPackage,
  verifyBallotPackage,
  BallotPackageError,
  BallotImportQueue,
  BALLOT_PACKAGE_MAX_BYTES,
} from './ballot-package.js'
import type { Groth16Proof } from 'snarkjs'

const MOCK_PROOF: Groth16Proof = {
  pi_a: ['1', '2', '1'],
  pi_b: [['3', '4'], ['5', '6'], ['1', '0']],
  pi_c: ['7', '8', '1'],
  protocol: 'groth16',
  curve: 'bn128',
}
const MOCK_SIGNALS = ['1']
const MANIFEST_HASH = 'a'.repeat(64)
const WITNESS = 'b'.repeat(64)
const INTEGRITY_KEY = 'c'.repeat(64)

function makePackage(overrides: Partial<Parameters<typeof prepareBallotPackage>[0]> = {}) {
  return prepareBallotPackage({
    electionManifestHash: MANIFEST_HASH,
    proof: MOCK_PROOF,
    publicSignals: MOCK_SIGNALS,
    witnessCommitment: WITNESS,
    integrityKey: INTEGRITY_KEY,
    nowSeconds: 1_000_000,
    ...overrides,
  })
}

const alwaysValid = async () => true
const alwaysInvalid = async () => false

// ── prepareBallotPackage ──────────────────────────────────────────────────────

test('prepareBallotPackage sets version and expiry', () => {
  const pkg = makePackage({ ttlSeconds: 3600, nowSeconds: 1_000_000 })
  assert.equal(pkg.version, 1)
  assert.equal(pkg.expiresAt, 1_003_600)
  assert.equal(pkg.electionManifestHash, MANIFEST_HASH)
})

test('prepareBallotPackage produces deterministic integrity for fixed key', () => {
  const a = makePackage()
  const b = makePackage()
  assert.equal(a.integrity, b.integrity)
})

// ── parseBallotPackage ────────────────────────────────────────────────────────

test('parseBallotPackage round-trips through exportBallotPackage', () => {
  const pkg = makePackage()
  const raw = exportBallotPackage(pkg)
  const parsed = parseBallotPackage(raw)
  assert.deepEqual(parsed, pkg)
})

test('parseBallotPackage rejects non-JSON', () => {
  assert.throws(() => parseBallotPackage('not json'), (err) => {
    assert.ok(err instanceof BallotPackageError)
    assert.equal(err.code, 'MALFORMED')
    return true
  })
})

test('parseBallotPackage rejects oversized payload', () => {
  const big = 'x'.repeat(BALLOT_PACKAGE_MAX_BYTES + 1)
  assert.throws(() => parseBallotPackage(big), (err) => {
    assert.ok(err instanceof BallotPackageError)
    assert.equal(err.code, 'TOO_LARGE')
    return true
  })
})

test('parseBallotPackage rejects missing fields', () => {
  assert.throws(() => parseBallotPackage('{}'), (err) => {
    assert.ok(err instanceof BallotPackageError)
    assert.equal(err.code, 'MALFORMED')
    return true
  })
})

// ── verifyBallotPackage ───────────────────────────────────────────────────────

test('verifyBallotPackage accepts a valid package', async () => {
  const pkg = makePackage({ nowSeconds: 1_000_000, ttlSeconds: 7200 })
  await assert.doesNotReject(() =>
    verifyBallotPackage(pkg, {
      expectedManifestHash: MANIFEST_HASH,
      verifyProof: alwaysValid,
      nowSeconds: 1_001_000,
    })
  )
})

test('verifyBallotPackage rejects an expired package', async () => {
  const pkg = makePackage({ nowSeconds: 1_000_000, ttlSeconds: 60 })
  await assert.rejects(
    () => verifyBallotPackage(pkg, {
      expectedManifestHash: MANIFEST_HASH,
      verifyProof: alwaysValid,
      nowSeconds: 1_000_061,
    }),
    (err) => {
      assert.ok(err instanceof BallotPackageError)
      assert.equal(err.code, 'EXPIRED')
      return true
    }
  )
})

test('verifyBallotPackage rejects manifest mismatch', async () => {
  const pkg = makePackage({ nowSeconds: 1_000_000 })
  await assert.rejects(
    () => verifyBallotPackage(pkg, {
      expectedManifestHash: 'f'.repeat(64),
      verifyProof: alwaysValid,
      nowSeconds: 1_000_001,
    }),
    (err) => {
      assert.ok(err instanceof BallotPackageError)
      assert.equal(err.code, 'MANIFEST_MISMATCH')
      return true
    }
  )
})

test('verifyBallotPackage rejects a tampered integrity field', async () => {
  const pkg = makePackage({ nowSeconds: 1_000_000 })
  const tampered = { ...pkg, integrity: '0'.repeat(64) }
  await assert.rejects(
    () => verifyBallotPackage(tampered, {
      expectedManifestHash: MANIFEST_HASH,
      verifyProof: alwaysValid,
      nowSeconds: 1_000_001,
    }),
    (err) => {
      assert.ok(err instanceof BallotPackageError)
      assert.equal(err.code, 'INTEGRITY_FAILED')
      return true
    }
  )
})

test('verifyBallotPackage rejects an invalid proof', async () => {
  const pkg = makePackage({ nowSeconds: 1_000_000 })
  await assert.rejects(
    () => verifyBallotPackage(pkg, {
      expectedManifestHash: MANIFEST_HASH,
      verifyProof: alwaysInvalid,
      nowSeconds: 1_000_001,
    }),
    (err) => {
      assert.ok(err instanceof BallotPackageError)
      assert.equal(err.code, 'PROOF_INVALID')
      return true
    }
  )
})

test('verifyBallotPackage rejects an unsupported version', async () => {
  const pkg = { ...makePackage(), version: 99 as 1 }
  await assert.rejects(
    () => verifyBallotPackage(pkg, {
      expectedManifestHash: MANIFEST_HASH,
      verifyProof: alwaysValid,
      nowSeconds: 1_000_001,
    }),
    (err) => {
      assert.ok(err instanceof BallotPackageError)
      assert.equal(err.code, 'UNSUPPORTED_VERSION')
      return true
    }
  )
})

// ── BallotImportQueue ─────────────────────────────────────────────────────────

test('BallotImportQueue deduplicates by integrity MAC', () => {
  const queue = new BallotImportQueue()
  const pkg = makePackage()
  assert.equal(queue.enqueue(pkg), true)
  assert.equal(queue.enqueue(pkg), false, 'duplicate should be rejected')
  assert.equal(queue.size(), 1)
})

test('BallotImportQueue accepts distinct packages', () => {
  const queue = new BallotImportQueue()
  const a = makePackage({ integrityKey: 'a'.repeat(64) })
  const b = makePackage({ integrityKey: 'b'.repeat(64) })
  assert.equal(queue.enqueue(a), true)
  assert.equal(queue.enqueue(b), true)
  assert.equal(queue.size(), 2)
})
