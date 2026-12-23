// @ts-nocheck
/**
 * Voting Routes
 *
 * Handles anonymous vote submission with ZK proofs and proposal results retrieval.
 */

import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import crypto, { randomUUID } from "node:crypto";
import * as StellarSdk from "@stellar/stellar-sdk";

import { config } from "../config.js";
import { log } from "../services/logger.js";
import { getAllTierStatus } from "../services/haltStatus.js";
import { createHaltControl } from "../services/haltControl.js";
import { recordAuditLog } from "../services/audit.js";
import { createHaltRouter } from "./halt.js";
import {
  server,
  rpcPoolManager,
  relayerKeypair,
  callWithTimeout,
  simulateWithBackoff,
  waitForTransaction,
  withVoteSequenceLock,
  acquireSequenceLockForSubmit,
  releaseLockForConfirmation,
  sequenceManager,
  submitVoteViaRelayerQuorum,
  scheduleCoverTraffic,
  monitorMissingVotes,
  u256ToScVal,
  proofToScVal,
  batchVoteToScVal,
  canonicalProofFingerprint,
  scValToU256Hex,
  validateSponsoredFeeRequest,
  canonicalizeProof,
} from "../services/stellar.js";

import {
  EndpointDisagreementError,
  StaleReadError,
} from "../services/endpoint-pool.js";
import {
  anonymousGuard,
  tlsClientCertGuard,
  voteLimiter,
  walletRateLimiter,
  queryLimiter,
  validateBody,
  validateParams,
  bodyLimit,
} from "../middleware/index.js";
import {
  voteSchema,
  voteBatchSchema,
  commitSchema,
  proposalParamsSchema,
  daoParamsSchema,
} from "../validation/schemas.js";
import { type AsyncHandler, ErrorCode } from "../types/index.js";
import { ApiError } from "../utils/errors.js";
import {
  recordTransactionLog,
  updateTransactionLogStatus,
  recordProofCommitment,
  getProofCommitment,
  getProofCommitmentByCanonicalHash,
  updateProofCommitmentStatus,
  getVoteSubmission,
  insertVoteSubmission,
  updateVoteSubmission,
  cleanupExpiredVoteSubmissions,
  storeVoteReceipt,
  getVoteReceipt,
  createVoteJob,
  getVoteJobById,
  updateVoteJobStatus,
  getVoteQueueDepth,
  listPendingVoteJobs,
} from "../services/db.js";
import {
  calculateProofHash,
  decryptProofPayload,
  createSubmissionReceipt,
  getRelayerPublicKey,
} from "../services/proof-encryption.js";
import {
  votesProcessed,
  proofVerificationDuration,
  proofValidationErrors,
  proofSubmissionsTotal,
  voteNullifierConflictsTotal,
  relayAttemptsTotal,
  relayDuration,
  relayErrors,
  relayQueueDepth,
  offlineRetryTotal,
  rootFetchFailuresTotal,
} from "../services/metrics.js";
import { incWithDrilldown } from "../services/metric-drilldown.js";
import { sharedSingleFlight } from "../utils/singleflight.js";
import { voteSessionGuard } from "../middleware/voteSession.js";
import voteSessionRoutes from "./voteSession.js";
import type { Groth16Proof } from "../types/index.js";

const router = Router();

/** Privacy-preserving rejection — never disclose which check failed. */
function voteRejected(res: Response, status = 400) {
  return res.status(status).json({
    error: "VOTE_REJECTED",
    code: "VOTE_REJECTED",
  });
}

// Wallet-session binding for /vote (#750)
router.use(voteSessionRoutes);

if (!config.testMode) {
  scheduleCoverTraffic();
  monitorMissingVotes();
}

interface VoteExecutionInput {
  daoId: number;
  proposalId: number;
  choice: boolean;
  nullifier: string;
  root: string;
  proof: unknown;
  scNullifier: StellarSdk.xdr.ScVal;
  scRoot: StellarSdk.xdr.ScVal;
  scProof: StellarSdk.xdr.ScVal;
}

interface VoteExecutionResult {
  sendResult: {
    status: string;
    hash?: string;
  };
  result: {
    status: string;
  };
}

type VoteExecutor = (input: VoteExecutionInput) => Promise<VoteExecutionResult>;

let voteExecutorOverride: VoteExecutor | null = null;

interface VoteQueuedPayload {
  daoId: number;
  proposalId: number;
  choice: boolean;
  nullifier: string;
  root: string;
  proof: unknown;
  nonce?: string;
  timestamp?: number;
}

interface VoteQueueJob {
  id: string;
  nullifier: string;
  payload: VoteQueuedPayload;
  attempts: number;
  maxAttempts: number;
}

const voteQueue: VoteQueueJob[] = [];
let voteQueueWorkerRunning = false;
const voteJobListeners = new Set<
  (event: {
    jobId: string;
    status: string;
    txHash?: string;
    error?: string;
  }) => void
>();

export function subscribeVoteJobStatus(
  listener: (event: {
    jobId: string;
    status: string;
    txHash?: string;
    error?: string;
  }) => void,
): () => void {
  voteJobListeners.add(listener);
  return () => voteJobListeners.delete(listener);
}

function emitVoteJobStatus(
  jobId: string,
  status: string,
  txHash?: string,
  error?: string,
): void {
  for (const listener of voteJobListeners) {
    listener({ jobId, status, txHash, error });
  }
}

async function executeQueuedVoteJob(payload: VoteQueuedPayload): Promise<{
  success: boolean;
  txHash?: string;
  status: string;
  error?: string;
}> {
  const {
    daoId,
    proposalId,
    choice,
    nullifier,
    root,
    proof,
    nonce,
    timestamp,
  } = payload;

  const scNullifier = u256ToScVal(nullifier);
  const scRoot = u256ToScVal(root);
  const scProof = proofToScVal(proof as any);

  if (config.testMode) {
    if (!voteExecutorOverride) {
      throw new Error("SIMULATION_FAILED:VOTE_REJECTED");
    }
    const execution = await voteExecutorOverride({
      daoId,
      proposalId,
      choice,
      nullifier,
      root,
      proof,
      scNullifier,
      scRoot,
      scProof,
    });

    if (execution.result.status === "SUCCESS") {
      const txHash = execution.sendResult.hash || null;
      updateTransactionLogStatus(nullifier, "SUCCESS", txHash ?? undefined);
      if (txHash) {
        updateVoteSubmission(nullifier, "confirmed", txHash);
      }
      return { success: true, txHash, status: execution.result.status };
    }

    const txHash = execution.sendResult.hash || undefined;
    if (txHash) {
      updateTransactionLogStatus(nullifier, "FAILED", txHash);
      updateVoteSubmission(nullifier, "failed", txHash);
    }
    return {
      success: false,
      txHash,
      status: execution.result.status,
      error: "Transaction failed",
    };
  }

  const contract = new StellarSdk.Contract(config.votingContractId!);
  const args = [
    StellarSdk.nativeToScVal(daoId, { type: "u64" }),
    StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
    StellarSdk.nativeToScVal(choice, { type: "bool" }),
    scNullifier,
    scRoot,
    scProof,
  ];
  const operation = contract.call("vote", ...args);

  // Acquire lock only for sequence-sensitive operations (build & submit),
  // then release before blocking on confirmation (#656)
  await acquireSequenceLockForSubmit();
  let sendResult: any;
  try {
    const account = await (server as StellarSdk.rpc.Server).getAccount(
      relayerKeypair.publicKey(),
    );
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: "100000",
      networkPassphrase: config.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(30)
      .build();

    const simResult = await callWithTimeout(
      () =>
        simulateWithBackoff(() =>
          (server as StellarSdk.rpc.Server).simulateTransaction(tx),
        ),
      "simulate_vote",
    );

    if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
      throw new Error("SIMULATION_FAILED:VOTE_REJECTED");
    }

    const preparedTx = StellarSdk.rpc
      .assembleTransaction(tx, simResult)
      .build();
    preparedTx.sign(relayerKeypair as StellarSdk.Keypair);
    sendResult = await callWithTimeout(
      () => (server as StellarSdk.rpc.Server).sendTransaction(preparedTx),
      "send_vote",
    );

    if (sendResult.status === "ERROR") {
      const isBadSeq = sequenceManager.handleTxError(
        typeof (sendResult as any).errorResult === "string"
          ? (sendResult as any).errorResult
          : JSON.stringify((sendResult as any).errorResult ?? ""),
      );
      if (nullifier) {
        updateTransactionLogStatus(nullifier, "FAILED");
        updateVoteSubmission(nullifier, "failed");
      }
      throw new Error(isBadSeq ? "SUBMIT_FAILED_BAD_SEQ" : "SUBMIT_FAILED");
    }

    if (nullifier && sendResult.hash) {
      recordTransactionLog(nullifier, sendResult.hash, "PENDING");
    }
  } finally {
    releaseLockForConfirmation();
  }

  // Confirmation happens without lock held, allowing other requests to progress
  const result = await callWithTimeout(
    () => waitForTransaction(sendResult.hash),
    "wait_for_vote",
  );

  if (result.status === "SUCCESS") {
    if (nullifier && sendResult.hash) {
      updateTransactionLogStatus(nullifier, "SUCCESS", sendResult.hash);
      updateVoteSubmission(nullifier, "confirmed", sendResult.hash);
    }
    return { success: true, txHash: sendResult.hash, status: result.status };
  }

  if (nullifier && sendResult.hash) {
    updateTransactionLogStatus(nullifier, "FAILED", sendResult.hash);
    updateVoteSubmission(nullifier, "failed", sendResult.hash);
  }
  return {
    success: false,
    txHash: sendResult.hash,
    status: result.status,
    error: "Transaction failed",
  };
}

async function processVoteQueue(): Promise<void> {
  while (voteQueue.length > 0) {
    const job = voteQueue.shift();
    if (!job) break;

    const attempts = job.attempts + 1;
    updateVoteJobStatus(job.id, "PROCESSING", { attempts });
    emitVoteJobStatus(job.id, "PROCESSING");

    try {
      const outcome = await executeQueuedVoteJob(job.payload);
      if (outcome.success) {
        updateVoteJobStatus(job.id, "COMPLETED", {
          txHash: outcome.txHash,
          attempts,
        });
        emitVoteJobStatus(job.id, "COMPLETED", outcome.txHash);
      } else {
        const shouldDeadLetter = attempts >= job.maxAttempts;
        updateVoteJobStatus(
          job.id,
          shouldDeadLetter ? "DEAD_LETTER" : "FAILED",
          {
            attempts,
            errorMessage: outcome.error,
            txHash: outcome.txHash,
          },
        );
        emitVoteJobStatus(
          job.id,
          shouldDeadLetter ? "DEAD_LETTER" : "FAILED",
          outcome.txHash,
          outcome.error,
        );
        if (!shouldDeadLetter) {
          voteQueue.push({ ...job, attempts });
        }
      }
    } catch (error) {
      const err = error as Error;
      const shouldDeadLetter = attempts >= job.maxAttempts;
      updateVoteJobStatus(job.id, shouldDeadLetter ? "DEAD_LETTER" : "FAILED", {
        attempts,
        errorMessage: err.message,
      });
      emitVoteJobStatus(
        job.id,
        shouldDeadLetter ? "DEAD_LETTER" : "FAILED",
        undefined,
        err.message,
      );
      if (!shouldDeadLetter) {
        voteQueue.push({ ...job, attempts });
      }
    }
  }

  voteQueueWorkerRunning = false;
}

function enqueueQueuedVote(payload: VoteQueuedPayload): {
  jobId: string;
  status: string;
} {
  const depth = getVoteQueueDepth();
  if (depth >= config.voteQueueMaxDepth) {
    throw new Error("VOTE_QUEUE_FULL");
  }

  const jobId = randomUUID();
  const job: VoteQueueJob = {
    id: jobId,
    nullifier: payload.nullifier,
    payload,
    attempts: 0,
    maxAttempts: 3,
  };

  createVoteJob(
    jobId,
    payload.nullifier,
    payload.daoId,
    payload.proposalId,
    JSON.stringify(payload),
  );
  voteQueue.push(job);
  emitVoteJobStatus(jobId, "QUEUED");
  updateVoteJobStatus(jobId, "QUEUED");

  if (!voteQueueWorkerRunning) {
    voteQueueWorkerRunning = true;
    void processVoteQueue();
  }

  return { jobId, status: "QUEUED" };
}

/**
 * Replace only the external Stellar submission boundary in test mode.
 */
export function setVoteExecutorForTests(executor: VoteExecutor | null): void {
  if (!config.testMode) {
    throw new Error("Vote executor overrides are only available in test mode");
  }

  voteExecutorOverride = executor;
}

async function alertProofRedundancyMismatch(payload: {
  daoId: number;
  proposalId: number;
  nullifier?: string;
  durationMs: number;
}): Promise<void> {
  log("error", "proof_redundancy_mismatch_detected", payload);

  if (!config.adminAlertWebhookUrl) return;

  try {
    const response = await fetch(config.adminAlertWebhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        event: "proof_redundancy_mismatch",
        severity: "critical",
        ...payload,
      }),
    });
    if (!response.ok) {
      throw new Error(`webhook responded ${response.status}`);
    }
  } catch (err) {
    log("warn", "proof_redundancy_alert_failed", {
      error: (err as Error).message,
    });
  }
}

async function rejectOnRedundantProofMismatch(input: {
  daoId: number;
  proposalId: number;
  nullifier?: string;
  proof: unknown;
  redundantProof?: unknown;
}): Promise<void> {
  if (!input.redundantProof) return;

  const started = process.hrtime.bigint();
  const primary = canonicalProofFingerprint(input.proof as Groth16Proof);
  const secondary = canonicalProofFingerprint(
    input.redundantProof as Groth16Proof,
  );
  const durationMs = Number(process.hrtime.bigint() - started) / 1e6;

  if (primary === secondary) {
    log("info", "proof_redundancy_match", {
      daoId: input.daoId,
      proposalId: input.proposalId,
      durationMs,
    });
    return;
  }

  await alertProofRedundancyMismatch({
    daoId: input.daoId,
    proposalId: input.proposalId,
    nullifier: input.nullifier,
    durationMs,
  });
  throw new ApiError(
    400,
    ErrorCode.VOTE_REJECTED,
    "VOTE_REJECTED",
    "Redundant prover generated a mismatched canonical proof",
  );
}

function respondToVoteExecution(
  res: Response,
  execution: VoteExecutionResult,
  nullifier: string,
  daoId: number,
  proposalId: number,
): Response {
  const { sendResult, result } = execution;

  if (result.status === "SUCCESS") {
    if (nullifier && sendResult.hash) {
      updateTransactionLogStatus(nullifier, "SUCCESS", sendResult.hash);
      storeVoteReceipt(
        nullifier,
        sendResult.hash,
        proposalId,
        daoId,
        "confirmed",
      );
    }

    votesProcessed.inc({ status: "success" });
    proofSubmissionsTotal.inc({ status: "confirmed" });
    log("info", "vote_success", {
      txHash: sendResult.hash,
      daoId,
      proposalId,
    });

    return res.json({
      success: true,
      txHash: sendResult.hash,
      status: result.status,
    });
  }

  if (nullifier && sendResult.hash) {
    updateTransactionLogStatus(nullifier, "FAILED", sendResult.hash);
  }

  votesProcessed.inc({ status: "failed" });
  proofSubmissionsTotal.inc({ status: "failed" });
  log("error", "vote_failed", {
    txHash: sendResult.hash,
    status: result.status,
  });

  return res.status(500).json({
    error: "Transaction failed",
    txHash: sendResult.hash,
    status: result.status,
  });
}

/**
 * GET /relayer/pubkey - Get relayer public key for proof encryption
 */
router.get("/relayer/pubkey", (_req: Request, res: Response) => {
  res.json({ publicKey: getRelayerPublicKey() });
});

/**
 * GET /voting/halt/status - tiered emergency halt status (ZV-114 / #954):
 * vote submission, tally finalization, treasury execution. Public and
 * unauthenticated, like the circuit-compatibility matrix - whether voting
 * is halted is exactly the kind of thing voters/UI need to know, not
 * privileged operator data, so this intentionally does not live under
 * /admin (which requires the relayer auth token browser clients must not
 * hold, #647). Activating/ratifying/resuming is in ./halt.ts (#1100).
 */
router.get("/voting/halt/status", queryLimiter, (async (
  _req: Request,
  res: Response,
) => {
  try {
    const tiers = await getAllTierStatus();
    res.json({ tiers });
  } catch (err) {
    log("error", "halt_status_failed", { error: (err as Error).message });
    res.status(500).json({ error: "Failed to fetch halt status" });
  }
}) as AsyncHandler);

// Guardian halt control plane (#1100). Signing happens in the guardian's wallet.
router.use(
  createHaltRouter({
    control: createHaltControl({
      server,
      votingContractId: config.votingContractId,
      networkPassphrase: config.networkPassphrase,
      callWithTimeout,
    }),
    waitForTransaction,
    audit: recordAuditLog,
    guards: [bodyLimit("20kb"), queryLimiter],
  }),
);

/**
 * POST /vote/commit - Commit to a proof hash before revealing
 */
router.post(
  "/vote/commit",
  bodyLimit("5kb"),
  anonymousGuard,
  tlsClientCertGuard,
  walletRateLimiter,
  validateBody(commitSchema),
  (async (req: Request, res: Response, next: NextFunction) => {
    const {
      daoId,
      proposalId,
      nullifier,
      commitmentHash,
      timestamp,
      proof,
    } = req.body;

    const now = Date.now();
    const ageSeconds = (now - timestamp) / 1000;

    if (ageSeconds > config.maxProofAgeSeconds) {
      return res
        .status(400)
        .json({ error: "Proof expired: submission timestamp is too old" });
    }

    if (timestamp > now + 10000) {
      return res
        .status(400)
        .json({ error: "Invalid timestamp: timestamp is in the future" });
    }

    // Commit is a pure DB write (records the commitment for later reveal) —
    // it never submits a transaction, so it must not route through the
    // vote executor even in test mode. Recording the commitment is what the
    // reveal step (POST /vote) checks against for replay protection.
    const existingCommitment = getProofCommitment(commitmentHash);
    if (existingCommitment && existingCommitment.status === "REVEALED") {
      return res
        .status(400)
        .json({ error: "Proof commitment already revealed" });
    }

    // Compute canonical proof hash for anti-malleability dedup (#1080).
    // A negated-but-equivalent Groth16 proof (A,B,C) -> (-A,-B,C) must map to
    // the same commitment key so it cannot bypass replay detection.
    let canonicalProofHash: string | null = null;
    if (proof) {
      try {
        canonicalProofHash = crypto
          .createHash("sha256")
          .update(canonicalProofFingerprint(proof as Groth16Proof))
          .digest("hex");
      } catch {
        return voteRejected(res);
      }
      const existingCanonical = getProofCommitmentByCanonicalHash(canonicalProofHash, { daoId, proposalId });
      if (existingCanonical && existingCanonical.status === "REVEALED") {
        return voteRejected(res);
      }
    }

    // Do not store client-supplied wallet addresses or plaintext nullifiers (#644)
    recordProofCommitment(
      commitmentHash,
      nullifier,
      daoId,
      proposalId,
      timestamp,
      null,
      canonicalProofHash,
    );

    log("info", "proof_committed", {
      daoId,
      proposalId,
      commitmentHash,
    });

    res.json({
      success: true,
      commitmentHash,
      status: "COMMITTED",
      expiresAt: new Date(
        timestamp + config.maxProofAgeSeconds * 1000,
      ).toISOString(),
    });
  }) as AsyncHandler,
);

router.post(
  "/vote",
  bodyLimit("5kb"),
  anonymousGuard,
  tlsClientCertGuard,
  walletRateLimiter,
  voteLimiter,
  validateBody(voteSchema),
  voteSessionGuard,
  (async (req: Request, res: Response, next: NextFunction) => {
    let body = config.stripRequestBodies ? {} : req.body;

    if (body.encryptedPayload) {
      try {
        body = decryptProofPayload(body.encryptedPayload);
      } catch (err) {
        return res
          .status(400)
          .json({ error: "Failed to decrypt proof payload" });
      }
    }

    const {
      daoId,
      proposalId,
      choice,
      nullifier,
      root,
      proof,
      redundantProof,
      nonce,
      timestamp,
    } = body;

    const idempotencyKey = req.header("Idempotency-Key") || nullifier;

    if (req.header("X-Offline-Retry")) {
      offlineRetryTotal.inc({ type: "vote", status: "attempt" });
    }

    // Check if nullifier has already been recorded/confirmed (idempotency check for offline retries)
    const existingReceipt = nullifier ? getVoteReceipt(nullifier) : null;
    if (
      existingReceipt &&
      existingReceipt.dao_id === daoId &&
      existingReceipt.proposal_id === proposalId
    ) {
      log("info", "vote_nullifier_already_used", {
        nullifier,
        txHash: existingReceipt.tx_hash,
        daoId,
        proposalId,
      });
      offlineRetryTotal.inc({ type: "vote", status: "conflict" });
      voteNullifierConflictsTotal.inc();
      return res.status(409).json({
        ok: false,
        error: "Nullifier already used: vote already recorded",
        status: "CONFLICT",
        receipt: {
          nullifier: existingReceipt.nullifier,
          txHash: existingReceipt.tx_hash,
          proposalId: existingReceipt.proposal_id,
          daoId: existingReceipt.dao_id,
          status: existingReceipt.status,
          createdAt: existingReceipt.created_at,
        },
      });
    }

    try {
      log("info", "vote_request", { daoId, proposalId });

      // Identity signatures (voterPublicKey / voterSignature) are intentionally
      // not accepted — they deanonymize the ZK vote in transit (#644).

      await rejectOnRedundantProofMismatch({
        daoId,
        proposalId,
        nullifier,
        proof,
        redundantProof,
      });

      // Proof freshness validation
      if (timestamp) {
        const now = Date.now();
        const ageSeconds = (now - timestamp) / 1000;
        if (ageSeconds > config.maxProofAgeSeconds) {
          return res
            .status(400)
            .json({ error: "Proof expired: submission timestamp is too old" });
        }
        if (timestamp > now + 10000) {
          return res
            .status(400)
            .json({ error: "Invalid timestamp: timestamp is in the future" });
        }
      }

      // Canonical proof hash (anti-malleability / replay defense, #1080).
      // Groth16 proofs are malleable: (A,B,C) and (-A,-B,C) both verify. We
      // fingerprint the canonical (lower-half-y A, negated B when needed) form
      // so the negated variant cannot bypass dedup or commitment checks.
      let canonicalProofHash: string | undefined;
      try {
        canonicalProofHash = crypto
          .createHash("sha256")
          .update(canonicalProofFingerprint(proof as Groth16Proof))
          .digest("hex");
      } catch {
        return voteRejected(res);
      }

      // Reject a proof whose canonical hash was already used (cross-replay of a
      // negated-but-equivalent proof for the same DAO/proposal/nullifier).
      const existingCanonical = getProofCommitmentByCanonicalHash(canonicalProofHash, { daoId, proposalId });
      if (existingCanonical && existingCanonical.status === "REVEALED") {
        return voteRejected(res);
      }

      // Proof commitment validation
      let commitmentHash: string | undefined;
      if (proof && nullifier && timestamp) {
        commitmentHash = calculateProofHash(proof, nullifier, timestamp, nonce);
        const commitmentRecord = getProofCommitment(commitmentHash);
        if (commitmentRecord) {
          if (commitmentRecord.status === "REVEALED") {
            return res
              .status(400)
              .json({ error: "Proof commitment already revealed" });
          }
          // Bind commitment to the canonical proof hash on reveal.
          // A reveal carrying a different (malleated) proof than committed is rejected.
          if (
            commitmentRecord.canonicalProofHash &&
            commitmentRecord.canonicalProofHash !== canonicalProofHash
          ) {
            return voteRejected(res);
          }
          if (!commitmentRecord.canonicalProofHash) {
            // Backfill legacy commitment rows that predate canonical hash storage.
            recordProofCommitment(
              commitmentHash,
              nullifier,
              daoId,
              proposalId,
              timestamp,
              null,
              canonicalProofHash,
            );
          }
          updateProofCommitmentStatus(commitmentHash, "REVEALED");
        }
      }

      // Clean up stale submissions (e.g., older than 2 minutes)
      try {
        cleanupExpiredVoteSubmissions(120000);
      } catch (err) {
        log("warn", "cleanup_expired_vote_submissions_failed", {
          error: (err as Error).message,
        });
      }

      // Idempotency: check vote_submissions table keyed on idempotencyKey
      if (idempotencyKey) {
        const existing = getVoteSubmission(idempotencyKey);
        if (existing) {
          log("info", "vote_idempotent_hit", {
            idempotencyKey,
            txHash: existing.tx_hash,
            status: existing.status,
          });
          if (existing.status === "confirmed") {
            const receipt = createSubmissionReceipt(
              existing.tx_hash!,
              nullifier,
              daoId,
              proposalId,
              commitmentHash || nullifier,
            );
            return res.status(200).json({
              success: true,
              txHash: existing.tx_hash,
              status: "SUCCESS",
              replayed: true,
              receipt,
            });
          }
          // pending: tell client to retry after 5 s
          res.setHeader("Retry-After", "5");
          return res.status(202).json({
            success: false,
            txHash: existing.tx_hash,
            status: "PENDING",
          });
        }
        // Claim the idempotencyKey slot before doing any on-chain work.
        // If two concurrent requests race here, INSERT OR IGNORE means only
        // one proceeds; the other re-reads above and gets the 202 path.
        if (!insertVoteSubmission(idempotencyKey)) {
          const concurrent = getVoteSubmission(idempotencyKey);
          if (concurrent) {
            res.setHeader("Retry-After", "5");
            return res.status(202).json({
              success: false,
              txHash: concurrent.tx_hash,
              status: "PENDING",
            });
          }
        }
      }

      // Convert inputs to Soroban types
      let scNullifier: StellarSdk.xdr.ScVal;
      let scRoot: StellarSdk.xdr.ScVal;
      let scProof: StellarSdk.xdr.ScVal;
      try {
        scNullifier = u256ToScVal(nullifier);
        scRoot = u256ToScVal(root);
        scProof = proofToScVal(proof);
      } catch (err) {
        return res.status(400).json({ error: (err as Error).message });
      }

      if (config.testMode) {
        // The external Stellar boundary is replaceable in test mode; without
        // an override, the submission is reported as unavailable.
        if (!voteExecutorOverride) {
          return res
            .status(400)
            .json({ error: "Simulation failed (test mode)" });
        }
        const execution = await voteExecutorOverride({
          daoId,
          proposalId,
          choice,
          nullifier,
          root,
          proof,
          scNullifier,
          scRoot,
          scProof,
        });
        if (nullifier && execution.sendResult.hash) {
          recordTransactionLog(nullifier, execution.sendResult.hash, "PENDING");
        }
        return respondToVoteExecution(
          res,
          execution,
          nullifier,
          daoId,
          proposalId,
        );
      }

      // Build contract call
      const contract = new StellarSdk.Contract(config.votingContractId!);

      const args = [
        StellarSdk.nativeToScVal(daoId, { type: "u64" }),
        StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
        StellarSdk.nativeToScVal(choice, { type: "bool" }),
        scNullifier,
        scRoot,
        scProof,
      ];

      const operation = contract.call("vote", ...args);

      // Serialize account fetch + build + simulate + sign + submit under sequence lock
      // to prevent nonce race conditions between concurrent requests
      const { sendResult, result } = await withVoteSequenceLock(async () => {
        // Get relayer account
        const account = await (server as StellarSdk.rpc.Server).getAccount(
          relayerKeypair.publicKey(),
        );

        // Build transaction
        const tx = new StellarSdk.TransactionBuilder(account, {
          fee: "100000",
          networkPassphrase: config.networkPassphrase,
        })
          .addOperation(operation)
          .setTimeout(30)
          .build();

        // Simulate
        log("info", "simulate_vote", { daoId, proposalId });
        const simResult = await callWithTimeout(
          () =>
            simulateWithBackoff(() =>
              (server as StellarSdk.rpc.Server).simulateTransaction(tx),
            ),
          "simulate_vote",
        );

        if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
          log("warn", "simulation_failed", {
            daoId,
            proposalId,
          });
          // All proof/eligibility failures surface as VOTE_REJECTED — never
          // expose which specific check failed (THREAT_MODEL.md §privacy).
          throw new Error("SIMULATION_FAILED:VOTE_REJECTED");
        }

        // Prepare and dispatch through the relay quorum. The quorum signs
        // using MPC key shares and selects an anonymous egress peer.
        log("info", "submit_vote", { daoId, proposalId });
        const sr = await submitVoteViaRelayerQuorum({
          transaction: tx,
          simulationResult: simResult,
          daoId,
          proposalId,
          nullifier,
        });

        if (sr.status === "ERROR") {
          // tx_bad_seq: sequence desynchronized — mark dirty and retry once
          const isBadSeq = sequenceManager.handleTxError(
            typeof (sr as any).errorResult === "string"
              ? (sr as any).errorResult
              : JSON.stringify((sr as any).errorResult ?? ""),
          );
          if (nullifier) {
            updateTransactionLogStatus(nullifier, "FAILED");
            updateVoteSubmission(nullifier, "failed");
          }
          log("error", "submit_failed", {
            daoId,
            proposalId,
            error: (sr as any).errorResult,
            isBadSeq,
          });
          throw new Error(isBadSeq ? "SUBMIT_FAILED_BAD_SEQ" : "SUBMIT_FAILED");
        }

        if (nullifier && sr.hash) {
          recordTransactionLog(nullifier, sr.hash, "PENDING");
        }

        // Wait for confirmation
        log("info", "submitted", { txHash: sr.hash, daoId, proposalId });
        const r = await callWithTimeout(
          () => waitForTransaction(sr.hash),
          "wait_for_vote",
        );

        return { sendResult: sr, result: r };
      });

      return respondToVoteExecution(
        res,
        { sendResult, result },
        nullifier,
        daoId,
        proposalId,
      );
    } catch (err) {
      if (nullifier) {
        updateTransactionLogStatus(nullifier, "FAILED");
      }
      if (idempotencyKey) {
        updateVoteSubmission(idempotencyKey, "failed");
      }
      votesProcessed.inc({ status: "error" });
      proofSubmissionsTotal.inc({
        status: (err as Error).message?.includes("SIMULATION_FAILED:VOTE_REJECTED")
          ? "rejected"
          : "error",
      });
      log("error", "vote_exception", {
        message: (err as Error).message,
        stack: (err as Error).stack,
      });

      if (err instanceof ApiError) {
        return next(err);
      }

      const errMsg = (err as Error).message || "";
      let statusCode = 500;
      let errorCode = ErrorCode.INTERNAL_ERROR;
      let userMessage = "Internal server error";

      if (errMsg.includes("SIMULATION_FAILED:VOTE_REJECTED")) {
        statusCode = 400;
        errorCode = ErrorCode.VOTE_REJECTED;
        userMessage = "VOTE_REJECTED";
      } else if (
        errMsg === "SUBMIT_FAILED" ||
        errMsg === "SUBMIT_FAILED_BAD_SEQ"
      ) {
        statusCode = 500;
        userMessage = "Transaction submission failed";
      } else if (errMsg.includes("Timeout:")) {
        statusCode = 504;
        errorCode = ErrorCode.TIMEOUT;
        userMessage = "Request timeout - please try again";
      } else if (errMsg.includes("Transaction not found after timeout")) {
        statusCode = 504;
        errorCode = ErrorCode.TIMEOUT;
        userMessage =
          "Transaction confirmation timeout - vote may have succeeded, please check proposal results";
      } else if (errMsg.includes("getAccount")) {
        statusCode = 503;
        errorCode = ErrorCode.SERVICE_UNAVAILABLE;
        userMessage = "Blockchain RPC temporarily unavailable - please retry";
      } else if (
        errMsg.includes("ECONNREFUSED") ||
        errMsg.includes("ETIMEDOUT")
      ) {
        statusCode = 503;
        errorCode = ErrorCode.SERVICE_UNAVAILABLE;
        userMessage = "Network error - please retry";
      } else if (errMsg.includes("sequence")) {
        statusCode = 503;
        errorCode = ErrorCode.SERVICE_UNAVAILABLE;
        userMessage = "Transaction sequence error - please retry";
      }

      return next(new ApiError(statusCode, errorCode, userMessage, errMsg));
    }
  }) as AsyncHandler,
);

router.get("/vote/status/:jobId", (req: Request, res: Response) => {
  const { jobId } = req.params;
  const job = getVoteJobById(jobId);

  if (!job) {
    return res.status(404).json({ error: "Job not found" });
  }

  const status = job.status;
  const payload: Record<string, unknown> = {
    jobId: job.id,
    status,
    attempts: job.attempts,
    createdAt: new Date(job.created_at).toISOString(),
    updatedAt: new Date(job.updated_at).toISOString(),
  };

  if (job.tx_hash) payload.txHash = job.tx_hash;
  if (job.error_message) payload.error = job.error_message;

  return res.json(payload);
});

/**
 * POST /vote/batch - Submit several votes in one transaction (#90)
 *
 * The contract's `cast_votes` verifies the batch under a single aggregated
 * pairing check rather than one per vote, so the per-vote verification cost
 * falls sharply as the batch grows. The batch is all-or-nothing: `cast_votes`
 * panics on the first invalid vote and no nullifier is burned, which is why a
 * caller gets one status for the whole submission rather than per-vote results.
 */
router.post(
  "/vote/batch",
  bodyLimit("256kb"),
  anonymousGuard,
  tlsClientCertGuard,
  walletRateLimiter,
  voteLimiter,
  validateBody(voteBatchSchema),
  (async (req: Request, res: Response, next: NextFunction) => {
    const { daoId, proposalId, votes } = req.body;

    try {
      log("info", "vote_batch_request", {
        daoId,
        proposalId,
        batchSize: votes.length,
      });

      let scVotes: StellarSdk.xdr.ScVal;
      try {
        scVotes = StellarSdk.xdr.ScVal.scvVec(votes.map(batchVoteToScVal));
      } catch (err) {
        return res.status(400).json({ error: (err as Error).message });
      }

      if (config.testMode) {
        return res.status(400).json({ error: "Simulation failed (test mode)" });
      }

      const contract = new StellarSdk.Contract(config.votingContractId!);
      const operation = contract.call(
        "cast_votes",
        StellarSdk.nativeToScVal(daoId, { type: "u64" }),
        StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
        scVotes,
      );

      const { sendResult, result } = await withVoteSequenceLock(async () => {
        const account = await (server as StellarSdk.rpc.Server).getAccount(
          relayerKeypair.publicKey(),
        );

        const tx = new StellarSdk.TransactionBuilder(account, {
          fee: "100000",
          networkPassphrase: config.networkPassphrase,
        })
          .addOperation(operation)
          .setTimeout(30)
          .build();

        log("info", "simulate_vote_batch", { daoId, proposalId });
        const simResult = await callWithTimeout(
          () =>
            simulateWithBackoff(() =>
              (server as StellarSdk.rpc.Server).simulateTransaction(tx),
            ),
          "simulate_vote_batch",
        );

        if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
          // As with a single vote, never say which vote or which check failed:
          // that would identify a voter within the batch (THREAT_MODEL.md
          // §privacy).
          throw new Error("SIMULATION_FAILED:VOTE_REJECTED");
        }

        const preparedTx = StellarSdk.rpc
          .assembleTransaction(tx, simResult)
          .build();
        preparedTx.sign(relayerKeypair as StellarSdk.Keypair);

        log("info", "submit_vote_batch", { daoId, proposalId });
        const sr = await callWithTimeout(
          () => (server as StellarSdk.rpc.Server).sendTransaction(preparedTx),
          "send_vote_batch",
        );

        if (sr.status === "ERROR") {
          const isBadSeq = sequenceManager.handleTxError(
            typeof (sr as any).errorResult === "string"
              ? (sr as any).errorResult
              : JSON.stringify((sr as any).errorResult ?? ""),
          );
          log("error", "submit_batch_failed", {
            daoId,
            proposalId,
            isBadSeq,
          });
          throw new Error(isBadSeq ? "SUBMIT_FAILED_BAD_SEQ" : "SUBMIT_FAILED");
        }

        const r = await callWithTimeout(
          () => waitForTransaction(sr.hash),
          "wait_for_vote_batch",
        );

        return { sendResult: sr, result: r };
      });

      if (result.status === "SUCCESS") {
        // The batch lands atomically, so every nullifier in it is now spent.
        for (const vote of votes) {
          if (sendResult.hash) {
            recordTransactionLog(vote.nullifier, sendResult.hash, "SUCCESS");
            storeVoteReceipt(
              vote.nullifier,
              sendResult.hash,
              proposalId,
              daoId,
              "confirmed",
            );
          }
        }
        votesProcessed.inc({ status: "success" }, votes.length);
        log("info", "vote_batch_success", {
          txHash: sendResult.hash,
          daoId,
          proposalId,
          batchSize: votes.length,
        });
        return res.json({
          success: true,
          txHash: sendResult.hash,
          status: result.status,
          accepted: votes.length,
        });
      }

      votesProcessed.inc({ status: "failed" }, votes.length);
      log("error", "vote_batch_failed", {
        txHash: sendResult.hash,
        status: result.status,
      });
      return res.status(500).json({
        error: "Transaction failed",
        txHash: sendResult.hash,
        status: result.status,
      });
    } catch (err) {
      votesProcessed.inc({ status: "error" }, votes.length);
      log("error", "vote_batch_exception", {
        message: (err as Error).message,
      });

      if (err instanceof ApiError) return next(err);

      const errMsg = (err as Error).message || "";
      let statusCode = 500;
      let errorCode = ErrorCode.INTERNAL_ERROR;
      let userMessage = "Internal server error";

      if (errMsg.includes("SIMULATION_FAILED:VOTE_REJECTED")) {
        statusCode = 400;
        errorCode = ErrorCode.VOTE_REJECTED;
        userMessage = "VOTE_REJECTED";
      } else if (
        errMsg === "SUBMIT_FAILED" ||
        errMsg === "SUBMIT_FAILED_BAD_SEQ"
      ) {
        userMessage = "Transaction submission failed";
      } else if (errMsg.includes("Timeout:")) {
        statusCode = 504;
        errorCode = ErrorCode.TIMEOUT;
        userMessage = "Request timeout - please try again";
      }

      return next(new ApiError(statusCode, errorCode, userMessage, errMsg));
    }
  }) as AsyncHandler,
);

/**
 * GET /proposal/:daoId/:proposalId - Get proposal results
 */
router.get(
  "/proposal/:daoId/:proposalId",
  queryLimiter,
  validateParams(proposalParamsSchema),
  (async (req: Request, res: Response, next: NextFunction) => {
    const { daoId, proposalId } = (req as any).validatedParams;

    try {
      const result = await sharedSingleFlight.do(
        `proposal:${daoId}:${proposalId}`,
        async () => {
          const contract = new StellarSdk.Contract(config.votingContractId!);
          const args = [
            StellarSdk.nativeToScVal(daoId, { type: "u64" }),
            StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
          ];

          const operation = contract.call("get_results", ...args);

          const account = await (server as StellarSdk.rpc.Server).getAccount(
            relayerKeypair.publicKey(),
          );
          const tx = new StellarSdk.TransactionBuilder(account, {
            fee: "100000",
            networkPassphrase: config.networkPassphrase,
          })
            .addOperation(operation)
            .setTimeout(30)
            .build();

          const simResult = await (
            server as StellarSdk.rpc.Server
          ).simulateTransaction(tx);

          if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
            throw new Error("PROPOSAL_NOT_FOUND");
          }

          // Parse results from simulation
          const resultScVal = simResult.result?.retval;
          if (!resultScVal) {
            throw new Error("NO_RESULT_RETURNED");
          }

          // Parse the tuple (yes_votes, no_votes, closed)
          const resultVec = resultScVal.vec();
          if (!resultVec || resultVec.length < 3) {
            throw new Error("INVALID_RESULT_FORMAT");
          }

          const yesVotes = resultVec[0].u64().toString();
          const noVotes = resultVec[1].u64().toString();
          const closed = resultVec[2].b();

          return {
            daoId,
            proposalId,
            yesVotes,
            noVotes,
            closed,
          };
        },
      );

      res.json(result);
    } catch (err) {
      if (err instanceof ApiError) return next(err);

      const errMsg = (err as Error).message;
      if (errMsg === "PROPOSAL_NOT_FOUND") {
        return next(
          new ApiError(404, ErrorCode.PROPOSAL_NOT_FOUND, "Proposal not found"),
        );
      } else if (errMsg === "NO_RESULT_RETURNED") {
        return next(
          new ApiError(500, ErrorCode.INTERNAL_ERROR, "No result returned"),
        );
      } else if (errMsg === "INVALID_RESULT_FORMAT") {
        return next(
          new ApiError(500, ErrorCode.INTERNAL_ERROR, "Invalid result format"),
        );
      }
      log("error", "proposal_fetch_error", {
        daoId,
        proposalId,
        error: errMsg,
      });
      return next(
        new ApiError(
          500,
          ErrorCode.INTERNAL_ERROR,
          "Failed to fetch proposal results",
          errMsg,
        ),
      );
    }
  }) as AsyncHandler,
);

/**
 * POST /proposal/:daoId/:proposalId/verify-tally-proof
 *
 * Universally verifiable tally proof check. Any observer can submit the
 * aggregate tally proof plus the claimed yes/no totals and Merkle root for
 * the nullifier set; the voting contract performs the SNARK verification
 * on-chain. A false result means the claimed tally is not the one proven
 * by the circuit for that root.
 */
router.post(
  "/proposal/:daoId/:proposalId/verify-tally-proof",
  bodyLimit("64kb"),
  queryLimiter,
  validateParams(proposalParamsSchema),
  (async (req: Request, res: Response, next: NextFunction) => {
    const { daoId, proposalId } = (req as any).validatedParams;
    const { root, yesVotes, noVotes, proof } = req.body;

    if (
      root === undefined ||
      yesVotes === undefined ||
      noVotes === undefined ||
      proof === undefined
    ) {
      return res.status(400).json({
        error: "Missing required fields: root, yesVotes, noVotes, proof",
      });
    }

    try {
      let scRoot: StellarSdk.xdr.ScVal;
      try {
        scRoot = u256ToScVal(root);
      } catch (err) {
        return res
          .status(400)
          .json({ error: "Invalid merkle root: must be a 256-bit hex string" });
      }

      let scYesVotes: StellarSdk.xdr.ScVal;
      let scNoVotes: StellarSdk.xdr.ScVal;
      try {
        scYesVotes = StellarSdk.nativeToScVal(BigInt(yesVotes), {
          type: "u64",
        });
        scNoVotes = StellarSdk.nativeToScVal(BigInt(noVotes), {
          type: "u64",
        });
      } catch (err) {
        return res.status(400).json({
          error: "Invalid vote count: yesVotes and noVotes must be u64 values",
        });
      }

      let scProof: StellarSdk.xdr.ScVal;
      try {
        scProof = proofToScVal(proof);
      } catch (err) {
        return res.status(400).json({ error: "Invalid tally proof" });
      }

      const contract = new StellarSdk.Contract(config.votingContractId!);
      const args = [
        StellarSdk.nativeToScVal(daoId, { type: "u64" }),
        StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
        scRoot,
        scYesVotes,
        scNoVotes,
        scProof,
      ];

      const operation = contract.call("verify_tally_proof", ...args);

      const account = await (server as StellarSdk.rpc.Server).getAccount(
        relayerKeypair.publicKey(),
      );
      const tx = new StellarSdk.TransactionBuilder(account, {
        fee: "100000",
        networkPassphrase: config.networkPassphrase,
      })
        .addOperation(operation)
        .setTimeout(30)
        .build();

      const simResult = await (
        server as StellarSdk.rpc.Server
      ).simulateTransaction(tx);

      if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
        return res.status(400).json({ valid: false });
      }

      const resultScVal = simResult.result?.retval;
      if (!resultScVal) {
        return res.status(500).json({ error: "No result returned" });
      }

      const valid = resultScVal.b() === true;

      log("info", "tally_proof_verified", {
        daoId,
        proposalId,
        valid,
      });

      res.json({
        valid,
        daoId,
        proposalId,
        root,
        yesVotes,
        noVotes,
        proof,
      });
    } catch (err) {
      if (err instanceof ApiError) return next(err);
      log("error", "tally_proof_verify_error", {
        daoId,
        proposalId,
        error: (err as Error).message,
      });
      return next(
        new ApiError(
          500,
          ErrorCode.INTERNAL_ERROR,
          "Failed to verify tally proof",
          (err as Error).message,
        ),
      );
    }
  }) as AsyncHandler,
);

/**
 * GET /root/:daoId - Get current Merkle root for a DAO
 */
router.get(
  "/root/:daoId",
  queryLimiter,
  validateParams(daoParamsSchema),
  (async (req: Request, res: Response, next: NextFunction) => {
    const { daoId } = (req as any).validatedParams;

    try {
      const result = await sharedSingleFlight.do(`root:${daoId}`, async () => {
        const contract = new StellarSdk.Contract(config.treeContractId!);
        const args = [StellarSdk.nativeToScVal(daoId, { type: "u64" })];

        const operation = contract.call("get_root", ...args);

        // The root becomes a proof witness, so it is read through the
        // arbitrated path (#745): only endpoints within the finality-lag
        // bound answer, the highest ledger wins, and two endpoints giving
        // different roots for the same ledger fail closed. Not-found and
        // empty results are part of the arbitrated value so endpoints must
        // agree on those too.
        const readRoot = async (srv: StellarSdk.rpc.Server) => {
          const account = await srv.getAccount(relayerKeypair.publicKey());
          const tx = new StellarSdk.TransactionBuilder(account, {
            fee: "100000",
            networkPassphrase: config.networkPassphrase,
          })
            .addOperation(operation)
            .setTimeout(30)
            .build();

          const simResult = await srv.simulateTransaction(tx);
          const ledger = Number((simResult as any).latestLedger ?? 0);
          if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
            return { value: "DAO_NOT_FOUND", ledger };
          }
          const resultScVal = simResult.result?.retval;
          if (!resultScVal) return { value: "NO_RESULT_RETURNED", ledger };
          return { value: scValToU256Hex(resultScVal), ledger };
        };

        const { value } = config.testMode
          ? await readRoot(server as StellarSdk.rpc.Server)
          : await rpcPoolManager.readArbitrated((srv) =>
              readRoot(srv as unknown as StellarSdk.rpc.Server),
            );
        if (value === "DAO_NOT_FOUND" || value === "NO_RESULT_RETURNED") {
          throw new Error(value);
        }

        return {
          daoId,
          root: value,
        };
      });

      res.json(result);
    } catch (err) {
      if (err instanceof ApiError) return next(err);

      const errMsg = (err as Error).message;
      // Aggregate by reason; which DAO lives on the drill-down record (#749).
      const reason =
        errMsg === "DAO_NOT_FOUND"
          ? "dao_not_found"
          : errMsg === "NO_RESULT_RETURNED"
            ? "no_result"
            : "rpc_error";
      incWithDrilldown(
        rootFetchFailuresTotal,
        { reason },
        { dao_id: daoId },
        { level: reason === "rpc_error" ? "error" : "warn" },
      );
      if (errMsg === "DAO_NOT_FOUND") {
        return next(
          new ApiError(
            404,
            ErrorCode.DAO_NOT_FOUND,
            "DAO not found or tree not initialized",
          ),
        );
      } else if (errMsg === "NO_RESULT_RETURNED") {
        return next(
          new ApiError(500, ErrorCode.INTERNAL_ERROR, "No result returned"),
        );
      } else if (
        err instanceof StaleReadError ||
        err instanceof EndpointDisagreementError
      ) {
        // Refuse to hand out a root we cannot vouch for; clients retry.
        log("warn", "root_fetch_unverified", { daoId, error: errMsg });
        return next(
          new ApiError(
            503,
            ErrorCode.SERVICE_UNAVAILABLE,
            "Merkle root temporarily unverifiable; retry shortly",
          ),
        );
      }
      log("error", "root_fetch_error", { daoId, error: errMsg });
      return next(
        new ApiError(
          500,
          ErrorCode.INTERNAL_ERROR,
          "Failed to fetch Merkle root",
          errMsg,
        ),
      );
    }
  }) as AsyncHandler,
);

/**
 * GET /nullifier/:daoId/:proposalId/:nullifier
 *
 * Check whether a nullifier has been used for a specific election.
 * Election identity is `(daoId, proposalId)` — callers must pass both so
 * queries never hit a flat global nullifier namespace (issue #64).
 */
router.get("/nullifier/:daoId/:proposalId/:nullifier", queryLimiter, (async (
  req: Request,
  res: Response,
) => {
  const { daoId, proposalId, nullifier } = req.params;

  try {
    const contract = new StellarSdk.Contract(config.votingContractId!);
    let scNullifier: StellarSdk.xdr.ScVal;
    try {
      scNullifier = u256ToScVal(nullifier);
    } catch (err) {
      return res.status(400).json({ error: (err as Error).message });
    }

    const args = [
      StellarSdk.nativeToScVal(parseInt(daoId, 10), { type: "u64" }),
      StellarSdk.nativeToScVal(parseInt(proposalId, 10), { type: "u64" }),
      scNullifier,
    ];

    const operation = contract.call("is_nullifier_used", ...args);

    const account = await (server as StellarSdk.rpc.Server).getAccount(
      relayerKeypair.publicKey(),
    );
    const tx = new StellarSdk.TransactionBuilder(account, {
      fee: "100000",
      networkPassphrase: config.networkPassphrase,
    })
      .addOperation(operation)
      .setTimeout(30)
      .build();

    const simResult = await (
      server as StellarSdk.rpc.Server
    ).simulateTransaction(tx);

    if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
      return res.status(404).json({ error: "Voting contract not found" });
    }

    const resultScVal = simResult.result?.retval;
    if (!resultScVal) {
      return res.status(500).json({ error: "No result returned" });
    }

    const used = resultScVal.b();

    res.json({
      daoId: parseInt(daoId, 10),
      proposalId: parseInt(proposalId, 10),
      electionId: {
        daoId: parseInt(daoId, 10),
        proposalId: parseInt(proposalId, 10),
      },
      nullifier,
      used,
    });
  } catch (err) {
    log("error", "nullifier_check_error", {
      daoId,
      proposalId,
      error: (err as Error).message,
    });
    res.status(500).json({ error: "Failed to check nullifier status" });
  }
}) as AsyncHandler);

/**
 * GET /root-history/:daoId/:proposalId - Get Merkle root history for auditability
 */
router.get(
  "/root-history/:daoId/:proposalId",
  queryLimiter,
  validateParams(proposalParamsSchema),
  (async (req: Request, res: Response, next: NextFunction) => {
    const { daoId, proposalId } = (req as any).validatedParams;

    try {
      const result = await sharedSingleFlight.do(
        `root-history:${daoId}:${proposalId}`,
        async () => {
          const contract = new StellarSdk.Contract(config.votingContractId!);
          const args = [
            StellarSdk.nativeToScVal(daoId, { type: "u64" }),
            StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
          ];

          const operation = contract.call("get_merkle_root_history", ...args);

          const account = await (server as StellarSdk.rpc.Server).getAccount(
            relayerKeypair.publicKey(),
          );
          const tx = new StellarSdk.TransactionBuilder(account, {
            fee: "100000",
            networkPassphrase: config.networkPassphrase,
          })
            .addOperation(operation)
            .setTimeout(30)
            .build();

          const simResult = await (
            server as StellarSdk.rpc.Server
          ).simulateTransaction(tx);

          if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
            return { daoId, proposalId, history: [] };
          }

          const resultScVal = simResult.result?.retval;
          if (!resultScVal) {
            return { daoId, proposalId, history: [] };
          }

          const rawHistory = StellarSdk.scValToNative(resultScVal) || [];
          const history = Array.isArray(rawHistory)
            ? rawHistory.map((item: any) => ({
                root: item.root ? item.root.toString() : "",
                setAt: Number(item.set_at || 0),
                setBy: item.set_by || "",
              }))
            : [];

          return {
            daoId,
            proposalId,
            history,
          };
        },
      );

      res.json(result);
    } catch (err) {
      if (err instanceof ApiError) return next(err);
      log("error", "root_history_fetch_error", {
        daoId,
        proposalId,
        error: (err as Error).message,
      });
      return next(
        new ApiError(
          500,
          ErrorCode.INTERNAL_ERROR,
          "Failed to fetch Merkle root history",
          (err as Error).message,
        ),
      );
    }
  }) as AsyncHandler,
);

/**
 * GET /receipt/:nullifier - Fetch vote confirmation receipt
 */
router.get("/receipt/:nullifier", queryLimiter, (async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { nullifier } = req.params;

    if (!nullifier || typeof nullifier !== "string") {
      return res.status(400).json({
        error: "Invalid nullifier: must be a non-empty string",
      });
    }

    const receipt = getVoteReceipt(nullifier);

    if (!receipt) {
      return res.status(404).json({
        error: "Vote receipt not found",
        nullifier,
      });
    }

    log("info", "receipt_fetched", {
      nullifier,
      txHash: receipt.tx_hash,
    });

    return res.json({
      receipt: {
        nullifier: receipt.nullifier,
        txHash: receipt.tx_hash,
        proposalId: receipt.proposal_id,
        daoId: receipt.dao_id,
        status: receipt.status,
        createdAt: receipt.created_at,
      },
    });
  } catch (err) {
    if (err instanceof ApiError) return next(err);
    log("error", "receipt_fetch_error", {
      nullifier: req.params.nullifier,
      error: (err as Error).message,
    });
    return next(
      new ApiError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to fetch vote receipt",
        (err as Error).message,
      ),
    );
  }
}) as AsyncHandler);

/**
 * POST /vote-encrypted — submit an encrypted ballot (vote-choice privacy).
 *
 * Body: { daoId, proposalId, nullifier, root, epoch, c1, cYes, cNo, proof }
 * The plaintext `choice` is never accepted or logged. The contract stores only
 * the ciphertext; totals appear after the 2-of-3 ceremony finalizes.
 */
router.post(
  "/vote-encrypted",
  bodyLimit("8kb"),
  voteLimiter,
  (async (req: Request, res: Response, next: NextFunction) => {
    const {
      daoId,
      proposalId,
      nullifier,
      root,
      epoch,
      c1,
      cYes,
      cNo,
      proof,
    } = req.body ?? {};

    try {
      if (
        !Number.isInteger(daoId) ||
        !Number.isInteger(proposalId) ||
        typeof nullifier !== "string" ||
        typeof root !== "string" ||
        !Number.isInteger(epoch) ||
        typeof c1 !== "string" ||
        typeof cYes !== "string" ||
        typeof cNo !== "string" ||
        !proof
      ) {
        return res.status(400).json({ error: "Invalid encrypted vote payload" });
      }

      const pointToScVal = (hex: string) => {
        const clean = hex.replace(/^0x/, "");
        if (!/^[0-9a-fA-F]{128}$/.test(clean)) {
          throw new Error("ciphertext points must be 64 bytes of hex");
        }
        return StellarSdk.xdr.ScVal.scvBytes(Buffer.from(clean, "hex"));
      };

      let scNullifier: StellarSdk.xdr.ScVal;
      let scRoot: StellarSdk.xdr.ScVal;
      let scProof: StellarSdk.xdr.ScVal;
      let scC1: StellarSdk.xdr.ScVal;
      let scCYes: StellarSdk.xdr.ScVal;
      let scCNo: StellarSdk.xdr.ScVal;
      try {
        scNullifier = u256ToScVal(nullifier);
        scRoot = u256ToScVal(root);
        scProof = proofToScVal(proof);
        scC1 = pointToScVal(c1);
        scCYes = pointToScVal(cYes);
        scCNo = pointToScVal(cNo);
      } catch (err) {
        return res.status(400).json({ error: (err as Error).message });
      }

      if (config.testMode) {
        return res.status(503).json({
          error: "Encrypted vote submission unavailable in test mode",
        });
      }
      if (!config.votingContractId) {
        return res.status(503).json({ error: "Voting contract not configured" });
      }

      const contract = new StellarSdk.Contract(config.votingContractId);
      const operation = contract.call(
        "vote_encrypted",
        StellarSdk.nativeToScVal(daoId, { type: "u64" }),
        StellarSdk.nativeToScVal(proposalId, { type: "u64" }),
        scNullifier,
        scRoot,
        StellarSdk.nativeToScVal(epoch, { type: "u32" }),
        scC1,
        scCYes,
        scCNo,
        scProof,
      );

      const { sendResult } = await withSequenceLock(async () => {
        const account = await (server as StellarSdk.rpc.Server).getAccount(
          relayerKeypair.publicKey(),
        );
        const tx = new StellarSdk.TransactionBuilder(account, {
          fee: "100000",
          networkPassphrase: config.networkPassphrase,
        })
          .addOperation(operation)
          .setTimeout(30)
          .build();

        const simResult = await callWithTimeout(
          () =>
            simulateWithBackoff(() =>
              (server as StellarSdk.rpc.Server).simulateTransaction(tx),
            ),
          "simulate_encrypted_vote",
        );
        if (!StellarSdk.rpc.Api.isSimulationSuccess(simResult)) {
          throw new Error("SIMULATION_FAILED:VOTE_REJECTED");
        }
        const preparedTx = StellarSdk.rpc
          .assembleTransaction(tx, simResult)
          .build();
        preparedTx.sign(relayerKeypair as StellarSdk.Keypair);
        const sr = await callWithTimeout(
          () => (server as StellarSdk.rpc.Server).sendTransaction(preparedTx),
          "send_encrypted_vote",
        );
        if (sr.status === "ERROR") {
          throw new Error("SUBMIT_FAILED");
        }
        return { sendResult: sr };
      });

      const result = await callWithTimeout(
        () => waitForTransaction(sendResult.hash),
        "wait_for_encrypted_vote",
      );

      log("info", "encrypted_vote_submitted", {
        daoId,
        proposalId,
        epoch,
        txHash: sendResult.hash,
        status: result.status,
      });

      return res.status(result.status === "SUCCESS" ? 200 : 502).json({
        success: result.status === "SUCCESS",
        txHash: sendResult.hash,
        status: result.status,
        // Ciphertext is public; the plaintext choice is not.
        ciphertext: { c1, cYes, cNo },
      });
    } catch (err) {
      log("warn", "encrypted_vote_failed", {
        daoId,
        proposalId,
        error: (err as Error).message,
      });
      return next(
        new ApiError(
          502,
          ErrorCode.INTERNAL_ERROR,
          "Encrypted vote submission failed",
          (err as Error).message,
        ),
      );
    }
  }) as AsyncHandler,
);


export function recoverQueuedVoteJobs(): number {
  const pending = listPendingVoteJobs(500);
  let recovered = 0;
  for (const row of pending) {
    if (voteQueue.some((j) => j.id === row.id)) continue;
    try {
      const payload = JSON.parse(row.payload) as VoteQueuedPayload;
      voteQueue.push({ id: row.id, payload, attempts: row.attempts || 0 });
      recovered++;
    } catch {
      updateVoteJobStatus(row.id, "FAILED", { errorMessage: "Invalid queued payload on recovery" });
    }
  }
  if (recovered > 0 && !voteQueueWorkerRunning) {
    voteQueueWorkerRunning = true;
    void processVoteQueue();
  }
  recordAsyncQueueDepth(voteQueue.length);
  voteQueueDepthGauge.set(voteQueue.length);
  return recovered;
}

export default router;
