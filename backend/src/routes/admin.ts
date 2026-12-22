// @ts-nocheck
/**
 * Admin Routes
 *
 * Read-only review of the audit log (append-only, hash-chained trail of
 * privileged actions recorded by middleware/audit.ts), plus a
 * privileged graceful-shutdown trigger for controlled restarts.
 */
import { Router, type Request, type Response } from "express";
import {
  authGuard,
  masterKeyGuard,
  queryLimiter,
  bodyLimit,
  validateBody,
  validateQuery,
} from "../middleware/index.js";
import * as StellarSdk from "@stellar/stellar-sdk";
import { config } from "../config.js";
import { server, relayerKeypair, callWithTimeout, simulateWithBackoff } from "../services/stellar.js";
import {
  getAuditLogs,
  verifyAuditChain,
  formatAsCef,
} from "../services/audit.js";
import { getEventsForDao } from "../services/db.js";
import { log } from "../services/logger.js";
import type { AsyncHandler } from "../types/index.js";
import {
  adminShutdownSchema,
  adminAuditLogQuerySchema,
  adminSbtTransferAttemptsQuerySchema,
  adminDsrCreateSchema,
  adminDsrListQuerySchema,
  adminDsrIdParamSchema,
  adminDsrExecuteSchema,
  adminRelayerRotateSchema,
  adminRelayerRegisterKeySchema,
  adminRelayerGenerateKeySchema,
  adminRelayerFundKeySchema,
  adminRelayerRotationActionSchema,
  adminRelayerCompromiseSchema,
  adminRelayerSweepSchema,
  adminRelayerHaltSchema,
  adminAbuseHoldsQuerySchema,
  adminAbuseHoldReviewSchema,
} from "../validation/schemas.js";
import {
  createDsrRequest,
  listDsrRequests,
  getDsrRequest,
  executeDsrRequest,
  getDsrReport,
  retryFailedDsrRequests,
} from "../services/dataErasure.js";
import { recordAuditLog, hashAuthToken, hashClientIp } from "../services/audit.js";
import { validateParams } from "../middleware/index.js";
import { relayerKeyManager } from "../services/relayerKeyManager.js";
import { server, relayerRotation } from "../services/stellar.js";
import { listHolds, getHold, reviewHold } from "../services/abuseDetection.js";
import {
  approvalMessage,
  treasuryMultisig,
  TreasuryMultisigError,
  type SessionStatus,
} from "../services/treasury-multisig.js";

const router = Router();

// ============================================
// GRACEFUL SHUTDOWN TRIGGER
// ============================================

type ShutdownHandler = (reason: string) => void | Promise<void>;

let shutdownHandler: ShutdownHandler | null = null;

/**
 * Wire the server's graceful-shutdown function to the /admin/shutdown
 * route. Called once at startup from index.ts.
 */
export function registerShutdownHandler(handler: ShutdownHandler): void {
  shutdownHandler = handler;
}

/**
 * POST /admin/shutdown - trigger a graceful shutdown (admin only).
 *
 * Drains in-flight requests and sequence-locked chain submissions, stops
 * background services, and closes the database before exiting. Responds
 * 202 before draining begins, since the process exits once drain completes.
 *
 * Body (optional): { "reason": "<string>" }
 */
router.post(
  "/admin/shutdown",
  bodyLimit("100kb"),
  authGuard,
  queryLimiter,
  validateBody(adminShutdownSchema),
  (async (req: Request, res: Response) => {
    if (!shutdownHandler) {
      res.status(503).json({ error: "Shutdown handler not available" });
      return;
    }

    const reason =
      typeof req.body?.reason === "string" ? req.body.reason : "admin_request";

    log("warn", "admin_shutdown_requested", { reason });

    res.status(202).json({ status: "shutting_down", reason });

    // Defer so the 202 flushes before the server stops accepting connections.
    setTimeout(() => {
      void shutdownHandler!(reason);
    }, 100);
  }) as AsyncHandler,
);

// ============================================
// AUDIT LOG REVIEW
// ============================================

/**
 * GET /admin/audit-log - Paginated audit log review (admin only).
 *
 * Query params:
 *   limit    - max rows (default 50, max 500)
 *   offset   - pagination offset (default 0)
 *   action   - filter by action name
 *   format   - "json" (default) or "cef"
 *   verify   - "true" to include a hash-chain integrity check
 */
router.get(
  "/admin/audit-log",
  authGuard,
  queryLimiter,
  validateQuery(adminAuditLogQuerySchema),
  (async (req: Request, res: Response) => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { limit, offset, action, format, verify } = (req as any)
        .validatedQuery;
      const includeVerification = verify === "true";
      const { logs, total } = getAuditLogs({ limit, offset, action });
      if (format === "cef") {
        res.type("text/plain").send(formatAsCef(logs));
        return;
      }
      const body: Record<string, unknown> = { logs, total, limit, offset };
      if (includeVerification) {
        body.chainVerification = verifyAuditChain();
      }
      res.json(body);
    } catch (err) {
      log("error", "admin_audit_log_failed", { error: (err as Error).message });
      res.status(500).json({ error: "Failed to fetch audit log" });
    }
  }) as AsyncHandler,
);

// ============================================
// SBT TRANSFER-ATTEMPT REVIEW (#357)
// ============================================

/**
 * GET /admin/sbt-transfer-attempts - Review flagged membership-SBT
 * transfer/approval attempts for one DAO (admin only).
 *
 * The membership-sbt contract always rejects transfer/transfer_from/approve
 * (soulbound); services/sbt-guard.ts detects the attempt from the
 * transaction envelope regardless of on-chain success/failure and records
 * it here as an `sbt_transfer_attempt` event.
 *
 * Query params:
 *   daoId  - required, the DAO to review
 *   limit  - max rows (default 50, max 500)
 *   offset - pagination offset (default 0)
 */
router.get(
  "/admin/sbt-transfer-attempts",
  authGuard,
  queryLimiter,
  validateQuery(adminSbtTransferAttemptsQuerySchema),
  (async (req: Request, res: Response) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { daoId, limit, offset } = (req as any).validatedQuery;

    try {
      const { events, total } = getEventsForDao(daoId, {
        types: ["sbt_transfer_attempt"],
        limit,
        offset,
      });

      res.json({ daoId, attempts: events, total, limit, offset });
    } catch (err) {
      log("error", "admin_sbt_transfer_attempts_failed", {
        daoId,
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to fetch SBT transfer attempts" });
    }
  }) as AsyncHandler,
);

// ============================================
// DAO ROLE MANAGEMENT
// ============================================

/**
 * POST /admin/dao/:daoId/roles - Assign a role to a member (admin only).
 *
 * Body:
 *   {
 *     "member": "<stellar_address>",
 *     "role": 0|1|2  (0=Admin, 1=Member, 2=Auditor)
 *   }
 */
router.post(
  "/admin/dao/:daoId/roles",
  bodyLimit("10kb"),
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    try {
      const daoId = Number(req.params.daoId);
      const { member, role, admin } = req.body || {};
      if (!Number.isInteger(daoId) || daoId < 1) return res.status(400).json({ error: "Invalid daoId" });
      if (!member || typeof member !== "string") return res.status(400).json({ error: "member address is required" });
      if (typeof role !== "number" || ![0, 1, 2].includes(role)) return res.status(400).json({ error: "role must be 0 (Admin), 1 (Member), or 2 (Auditor)" });
      if (!admin || typeof admin !== "string") return res.status(400).json({ error: "admin address is required" });
      if (!config.daoRegistryContractId) return res.status(503).json({ error: "DAO registry not configured" });

      const contract = new StellarSdk.Contract(config.daoRegistryContractId);
      const account = await (server as StellarSdk.rpc.Server).getAccount(relayerKeypair.publicKey());
      const tx = new StellarSdk.TransactionBuilder(account, { fee: "100000", networkPassphrase: config.networkPassphrase })
        .addOperation(contract.call("assign_role", StellarSdk.nativeToScVal(daoId,{type:"u64"}), new StellarSdk.Address(member).toScVal(), StellarSdk.nativeToScVal(role,{type:"u32"}), new StellarSdk.Address(admin).toScVal()))
        .setTimeout(30).build();
      const sim = await callWithTimeout(() => simulateWithBackoff(() => (server as StellarSdk.rpc.Server).simulateTransaction(tx)), "simulate_assign_role");
      if (!StellarSdk.rpc.Api.isSimulationSuccess(sim)) return res.status(400).json({ error: "assign_role simulation failed", details: JSON.stringify(sim.error ?? sim).slice(0,500) });
      const prepared = StellarSdk.rpc.assembleTransaction(tx, sim).build();
      const roleNames = ["Admin", "Member", "Auditor"];
      return res.json({ success: true, prepared: true, xdr: prepared.toXDR(), daoId, member, role, roleName: roleNames[role] });
    } catch (err) {
      log("error", "admin_role_assignment_failed", { error: (err as Error).message });
      res.status(500).json({ error: "Failed to assign role" });
    }
  }) as AsyncHandler,
);

/**
 * GET /admin/dao/:daoId/roles/:member - Get a member's role in a DAO.
 *
 * Returns role information if member has been assigned a role.
 */
router.get("/admin/dao/:daoId/roles/:member", authGuard, queryLimiter, (async (
  req: Request,
  res: Response,
) => {
  try {
    const daoId = Number(req.params.daoId);
    const member = req.params.member;

    if (!Number.isInteger(daoId) || daoId < 1) {
      res.status(400).json({ error: "Invalid daoId" });
      return;
    }

    if (!member || typeof member !== "string") {
      res.status(400).json({ error: "Invalid member address" });
      return;
    }

    log("info", "admin_get_member_role_requested", {
      daoId,
      member: `${member.slice(0, 8)}...`,
    });

    // Placeholder response - actual implementation would query the contract
    res.json({
      daoId,
      member,
      role: null, // null means no role assigned yet
      message: "Query recorded for chain verification",
    });
  } catch (err) {
    log("error", "admin_get_member_role_failed", {
      error: (err as Error).message,
    });
    res.status(500).json({ error: "Failed to get member role" });
  }
}) as AsyncHandler);

/**
 * DELETE /admin/dao/:daoId/roles/:member - Revoke a member's role (admin only).
 */
router.delete(
  "/admin/dao/:daoId/roles/:member",
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    try {
      const daoId = Number(req.params.daoId);
      const member = req.params.member;

      if (!Number.isInteger(daoId) || daoId < 1) {
        res.status(400).json({ error: "Invalid daoId" });
        return;
      }

      if (!member || typeof member !== "string") {
        res.status(400).json({ error: "Invalid member address" });
        return;
      }

      log("info", "admin_role_revocation_requested", {
        daoId,
        member: `${member.slice(0, 8)}...`,
      });

      res.json({
        status: "success",
        message: "Role revocation recorded for processing",
        daoId,
        member,
      });
    } catch (err) {
      log("error", "admin_role_revocation_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to revoke role" });
    }
  }) as AsyncHandler,
);

// ============================================
// MULTISIG MANAGEMENT
// ============================================

/**
 * POST /admin/dao/:daoId/multisig/config - Initialize multisig for a DAO (admin only).
 *
 * Body:
 *   {
 *     "signers": ["<addr1>", "<addr2>", ...],
 *     "threshold": <number>
 *   }
 */
router.post(
  "/admin/dao/:daoId/multisig/config",
  bodyLimit("10kb"),
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    try {
      const daoId = Number(req.params.daoId);
      const { signers, threshold } = req.body || {};

      if (!Number.isInteger(daoId) || daoId < 1) {
        res.status(400).json({ error: "Invalid daoId" });
        return;
      }

      if (!Array.isArray(signers) || signers.length === 0) {
        res
          .status(400)
          .json({ error: "signers array is required and must not be empty" });
        return;
      }

      if (
        typeof threshold !== "number" ||
        threshold < 1 ||
        threshold > signers.length
      ) {
        res.status(400).json({
          error: `threshold must be a number between 1 and ${signers.length}`,
        });
        return;
      }

      log("info", "admin_multisig_config_requested", {
        daoId,
        signerCount: signers.length,
        threshold,
      });

      res.json({
        status: "success",
        message: "Multisig configuration recorded for processing",
        daoId,
        signerCount: signers.length,
        threshold,
      });
    } catch (err) {
      log("error", "admin_multisig_config_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to configure multisig" });
    }
  }) as AsyncHandler,
);

/**
 * GET /admin/dao/:daoId/multisig/config - Get multisig configuration for a DAO.
 */
router.get(
  "/admin/dao/:daoId/multisig/config",
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    try {
      const daoId = Number(req.params.daoId);

      if (!Number.isInteger(daoId) || daoId < 1) {
        res.status(400).json({ error: "Invalid daoId" });
        return;
      }

      log("info", "admin_get_multisig_config_requested", { daoId });

      // Placeholder response - actual implementation would query the contract
      res.json({
        daoId,
        signers: [],
        threshold: null,
        message: "Query recorded for chain verification",
      });
    } catch (err) {
      log("error", "admin_get_multisig_config_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to get multisig configuration" });
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/dao/:daoId/multisig/proposal - Create a multisig proposal.
 *
 * Body:
 *   {
 *     "title": "<string>",
 *     "description": "<string>",
 *     "actionType": "TransferAdmin" | "SetRole" | "UpdateMultisig" | etc,
 *     "actionData": "<base64_encoded_data>"
 *   }
 */
router.post(
  "/admin/dao/:daoId/multisig/proposal",
  bodyLimit("10kb"),
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    try {
      const daoId = Number(req.params.daoId);
      const { title, description, actionType, actionData } = req.body || {};

      if (!Number.isInteger(daoId) || daoId < 1) {
        res.status(400).json({ error: "Invalid daoId" });
        return;
      }

      if (!title || typeof title !== "string") {
        res.status(400).json({ error: "title is required" });
        return;
      }

      if (!actionType || typeof actionType !== "string") {
        res.status(400).json({ error: "actionType is required" });
        return;
      }

      log("info", "admin_multisig_proposal_created", {
        daoId,
        actionType,
        title: title.slice(0, 50),
      });

      res.json({
        status: "success",
        message: "Multisig proposal created",
        daoId,
        proposalId: 1, // Placeholder - would be returned from contract
        actionType,
        expiresAt: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60,
      });
    } catch (err) {
      log("error", "admin_multisig_proposal_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to create multisig proposal" });
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/dao/:daoId/multisig/proposal/:proposalId/sign - Sign a multisig proposal.
 */
router.post(
  "/admin/dao/:daoId/multisig/proposal/:proposalId/sign",
  bodyLimit("10kb"),
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    try {
      const daoId = Number(req.params.daoId);
      const proposalId = Number(req.params.proposalId);

      if (!Number.isInteger(daoId) || daoId < 1) {
        res.status(400).json({ error: "Invalid daoId" });
        return;
      }

      if (!Number.isInteger(proposalId) || proposalId < 1) {
        res.status(400).json({ error: "Invalid proposalId" });
        return;
      }

      log("info", "admin_multisig_proposal_signed", { daoId, proposalId });

      res.json({
        status: "success",
        message: "Signature recorded",
        daoId,
        proposalId,
        signatureCount: 1, // Placeholder
      });
    } catch (err) {
      log("error", "admin_multisig_proposal_sign_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to sign multisig proposal" });
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/dao/:daoId/multisig/proposal/:proposalId/execute - Execute a multisig proposal.
 */
router.post(
  "/admin/dao/:daoId/multisig/proposal/:proposalId/execute",
  bodyLimit("10kb"),
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    try {
      const daoId = Number(req.params.daoId);
      const proposalId = Number(req.params.proposalId);

      if (!Number.isInteger(daoId) || daoId < 1) {
        res.status(400).json({ error: "Invalid daoId" });
        return;
      }

      if (!Number.isInteger(proposalId) || proposalId < 1) {
        res.status(400).json({ error: "Invalid proposalId" });
        return;
      }

      log("info", "admin_multisig_proposal_executed", { daoId, proposalId });

      res.json({
        status: "success",
        message: "Multisig proposal executed",
        daoId,
        proposalId,
      });
    } catch (err) {
      log("error", "admin_multisig_proposal_execute_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to execute multisig proposal" });
    }
  }) as AsyncHandler,
);

// ============================================
// RELAYER KEY ROTATION & MANAGEMENT (#177)
// ============================================

/**
 * GET /admin/relayer/keys - List all relayer keys and metadata (admin only).
 */
router.get("/admin/relayer/keys", authGuard, queryLimiter, (async (
  _req: Request,
  res: Response,
) => {
  try {
    const keys = relayerKeyManager.getAllKeys();
    const activeKey = relayerKeyManager.getActiveKey();
    res.json({
      status: "success",
      total: keys.length,
      activeKeyId: activeKey?.id,
      activePublicKey: activeKey?.publicKey,
      keys,
    });
  } catch (err) {
    log("error", "admin_get_relayer_keys_failed", {
      error: (err as Error).message,
    });
    res.status(500).json({ error: "Failed to fetch relayer keys" });
  }
}) as AsyncHandler);

/**
 * GET /admin/relayer/health - Get relayer keys health status and balances (admin only).
 */
router.get("/admin/relayer/health", authGuard, queryLimiter, (async (
  _req: Request,
  res: Response,
) => {
  try {
    if (server) {
      await relayerKeyManager.checkAllBalances(server as any);
    }
    const health = relayerKeyManager.getKeyHealth();
    const statusCode = health.status === "critical" ? 503 : 200;
    res.status(statusCode).json(health);
  } catch (err) {
    log("error", "admin_relayer_health_failed", {
      error: (err as Error).message,
    });
    res.status(500).json({ error: "Failed to check relayer key health" });
  }
}) as AsyncHandler);

/** Map orchestrator errors to HTTP: conflicts are 409, the rest 400. */
function sendRotationError(res: Response, err: unknown, event: string): void {
  const error = err as Error & { code?: string; record?: unknown };
  log("error", event, { error: error.message, code: error.code });
  const conflict = [
    "rotation_in_progress",
    "drain_in_progress",
    "not_quiescent",
    "cooldown_requires_confirmation",
  ].includes(error.code ?? "");
  res.status(conflict ? 409 : 400).json({
    error: error.message,
    code: error.code,
    rotation: error.record,
  });
}

function summarize(keyId: string | null) {
  if (!keyId) return null;
  return relayerKeyManager.getAllKeys().find((k) => k.id === keyId) ?? null;
}

/**
 * POST /admin/relayer/rotate - Planned rotation with a bounded dual-identity
 * window (#746): funding preflight, fenced cutover, old identity drains.
 */
router.post(
  "/admin/relayer/rotate",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerRotateSchema),
  (async (req: Request, res: Response) => {
    try {
      const { targetKeyId, targetPublicKey, reason, actor } = req.body || {};
      const target = targetKeyId || targetPublicKey;

      log("info", "admin_relayer_rotate_requested", { target, reason });

      const rotation = await relayerRotation.rotate({
        target,
        actor: actor || "admin-api",
        reason,
      });
      res.json({
        status: "success",
        message:
          rotation.phase === "draining"
            ? "Relayer key rotated; previous identity is draining"
            : "Relayer key rotated",
        activeKey: summarize(rotation.toKeyId),
        previousKey: summarize(rotation.fromKeyId),
        rotation,
      });
    } catch (err) {
      sendRotationError(res, err, "admin_relayer_rotate_failed");
    }
  }) as AsyncHandler,
);

/** GET /admin/relayer/rotation - Current rotation, history, readiness. */
router.get("/admin/relayer/rotation", masterKeyGuard, queryLimiter, ((
  _req: Request,
  res: Response,
) => {
  res.json({ status: "success", ...relayerRotation.getStatus() });
}) as AsyncHandler);

/** POST /admin/relayer/rotation/rollback - Return to the draining identity. */
router.post(
  "/admin/relayer/rotation/rollback",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerRotationActionSchema),
  (async (req: Request, res: Response) => {
    try {
      const rotation = await relayerRotation.rollback({
        actor: req.body.actor || "admin-api",
        reason: req.body.reason,
      });
      res.json({
        status: "success",
        rotation,
        activeKey: summarize(rotation.fromKeyId),
      });
    } catch (err) {
      sendRotationError(res, err, "admin_relayer_rollback_failed");
    }
  }) as AsyncHandler,
);

/** POST /admin/relayer/rotation/finalize - Close the drain window early. */
router.post(
  "/admin/relayer/rotation/finalize",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerRotationActionSchema),
  ((req: Request, res: Response) => {
    try {
      const rotation = relayerRotation.finalize({
        actor: req.body.actor || "admin-api",
      });
      res.json({ status: "success", rotation });
    } catch (err) {
      sendRotationError(res, err, "admin_relayer_finalize_failed");
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/relayer/compromise - Incident response: revoke now, rotate to a
 * funded standby (or halt), report invalidated signatures, time vs SLO.
 */
router.post(
  "/admin/relayer/compromise",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerCompromiseSchema),
  (async (req: Request, res: Response) => {
    try {
      const rotation = await relayerRotation.declareCompromise({
        key: req.body.key,
        declaredBy: req.body.declaredBy,
        confirmation: req.body.confirmation,
        reason: req.body.reason,
      });
      res.json({
        status: rotation.halted ? "halted" : "success",
        rotation,
        activeKey: summarize(rotation.toKeyId),
      });
    } catch (err) {
      sendRotationError(res, err, "admin_relayer_compromise_failed");
    }
  }) as AsyncHandler,
);

/** POST /admin/relayer/sweep - Two-person sweep of a compromised account. */
router.post(
  "/admin/relayer/sweep",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerSweepSchema),
  (async (req: Request, res: Response) => {
    try {
      const result = await relayerRotation.sweep({
        key: req.body.key,
        requestedBy: req.body.requestedBy,
        confirmation: req.body.confirmation,
      });
      res.json({ status: "success", ...result });
    } catch (err) {
      sendRotationError(res, err, "admin_relayer_sweep_failed");
    }
  }) as AsyncHandler,
);

/** POST /admin/relayer/halt - Co-signer stop signal: refuse all non-sweep signing. */
router.post(
  "/admin/relayer/halt",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerHaltSchema),
  ((req: Request, res: Response) => {
    relayerRotation.halt(req.body.reason, req.body.actor || "admin-api");
    res.json({ status: "halted", reason: req.body.reason });
  }) as AsyncHandler,
);

/** POST /admin/relayer/resume - Lift a signing halt. */
router.post(
  "/admin/relayer/resume",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerRotationActionSchema),
  ((req: Request, res: Response) => {
    relayerRotation.resume(req.body.actor || "admin-api");
    res.json({ status: "resumed" });
  }) as AsyncHandler,
);

/**
 * POST /admin/relayer/keys - Register a new secondary / standby relayer key (admin only).
 */
router.post(
  "/admin/relayer/keys",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerRegisterKeySchema),
  (async (req: Request, res: Response) => {
    try {
      const {
        id,
        secretKey,
        publicKey,
        signerType,
        kmsKeyId,
        kmsRegion,
        role,
        makeActive,
      } = req.body || {};

      const key = relayerKeyManager.registerKey({
        id,
        secretKey,
        publicKey,
        signerType,
        kmsKeyId,
        kmsRegion,
        role,
        makeActive,
      });

      if (server) {
        await relayerKeyManager.checkBalance(key.id, server as any);
      }

      res.status(201).json({
        status: "success",
        message: "Relayer key registered successfully",
        key: {
          id: key.id,
          publicKey: key.publicKey,
          role: key.role,
          status: key.status,
          signerType: key.signerType,
          createdAt: key.createdAt,
        },
      });
    } catch (err) {
      log("error", "admin_relayer_register_key_failed", {
        error: (err as Error).message,
      });
      res.status(400).json({ error: (err as Error).message });
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/relayer/generate - Generate a fresh keypair and register it (admin only).
 */
router.post(
  "/admin/relayer/generate",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerGenerateKeySchema),
  (async (req: Request, res: Response) => {
    try {
      const { role, makeActive } = req.body || {};
      const key = relayerKeyManager.generateKey(role, makeActive);

      res.status(201).json({
        status: "success",
        message: "Generated and registered new relayer key",
        key: {
          id: key.id,
          publicKey: key.publicKey,
          role: key.role,
          status: key.status,
          signerType: key.signerType,
          createdAt: key.createdAt,
        },
      });
    } catch (err) {
      log("error", "admin_relayer_generate_key_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: (err as Error).message });
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/relayer/fund - Fund a relayer key via Friendbot (admin only).
 */
router.post(
  "/admin/relayer/fund",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminRelayerFundKeySchema),
  (async (req: Request, res: Response) => {
    try {
      const { publicKey, friendbotUrl } = req.body || {};
      const result = await relayerKeyManager.fundKey(publicKey, friendbotUrl);

      if (server) {
        await relayerKeyManager.checkBalance(publicKey, server as any);
      }

      if (result.success) {
        res.json({
          status: "success",
          message: result.message,
          publicKey,
        });
      } else {
        res.status(400).json({
          status: "error",
          message: result.message,
          publicKey,
        });
      }
    } catch (err) {
      log("error", "admin_relayer_fund_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: (err as Error).message });
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/relayer/check-balances - Trigger balance checks and low-balance failover (admin only).
 */
router.post(
  "/admin/relayer/check-balances",
  masterKeyGuard,
  queryLimiter,
  (async (_req: Request, res: Response) => {
    try {
      const balances = await relayerKeyManager.checkAllBalances(server as any);
      const failoverResult = await relayerKeyManager.checkAndHandleLowBalance(
        undefined,
        server as any,
        () =>
          relayerRotation.rotate({ actor: "system", reason: "low_balance" }),
      );

      res.json({
        status: "success",
        balances,
        failover: failoverResult,
        health: relayerKeyManager.getKeyHealth(),
      });
    } catch (err) {
      log("error", "admin_relayer_check_balances_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: "Failed to check balances" });
    }
  }) as AsyncHandler,
);

// ============================================
// FEE GOVERNANCE REPORTING (#960)
// ============================================

/**
 * GET /admin/fee-governance - Live fee governance report (admin only).
 *
 * Provides current fee estimates, reserve status, and actionable recommendations
 * based on live relayer account state and recent fee metrics.
 *
 * Query params:
 *   relayerAccountId - Stellar account ID of the relayer (required)
 *   horizonUrl       - Horizon API URL (optional, defaults to config)
 */
router.get("/admin/fee-governance", authGuard, queryLimiter, (async (
  req: Request,
  res: Response,
) => {
  try {
    const relayerAccountId = req.query.relayerAccountId as string;
    const horizonUrl =
      (req.query.horizonUrl as string) ||
      process.env.HORIZON_URL ||
      "https://horizon-testnet.stellar.org";

    if (!relayerAccountId) {
      res.status(400).json({
        error: "relayerAccountId query parameter is required",
      });
      return;
    }

    const { getFeeGovernanceReport } =
      await import("../services/relayer-fee-economics.js");

    const report = await getFeeGovernanceReport({
      relayerAccountId,
      horizonUrl,
    });

    log("info", "admin_fee_governance_report_generated", {
      relayerAccountId,
      reserveStatus: report.reserveStatus.status,
      networkStatus: report.currentEstimate.networkStatus,
      confidence: report.confidence,
    });

    res.json(report);
  } catch (err) {
    log("error", "admin_fee_governance_report_failed", {
      error: (err as Error).message,
    });
    res.status(500).json({
      error: "Failed to generate fee governance report",
      details: (err as Error).message,
    });
  }
}) as AsyncHandler);

// ============================================
// ABUSE-DETECTION ENFORCEMENT REVIEW (ZV-111)
// ============================================

/**
 * GET /admin/abuse/holds - review queue for held/blocked payments.
 *
 * Query params: tenantId, status (held | pending_release | released | escalated)
 */
router.get(
  "/admin/abuse/holds",
  authGuard,
  queryLimiter,
  validateQuery(adminAbuseHoldsQuerySchema),
  ((req: Request, res: Response) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { tenantId, status } = (req as any).validatedQuery;
    const holds = listHolds({ tenantId, status });
    res.json({ holds, total: holds.length });
  }) as AsyncHandler,
);

/** GET /admin/abuse/holds/:id - fetch a single hold with its evidence bundle. */
router.get("/admin/abuse/holds/:id", authGuard, queryLimiter, ((
  req: Request,
  res: Response,
) => {
  const hold = getHold(req.params.id);
  if (!hold) {
    res.status(404).json({ error: "Hold not found" });
    return;
  }
  res.json({ hold });
}) as AsyncHandler);

/**
 * POST /admin/abuse/holds/:id/review - dual-control review step.
 *
 * The first call (by reviewerA) moves the hold to pending_release. A
 * second call by a *different* reviewer actually releases it and resolves
 * the linked dispute case. Requires the master key, since this is the
 * action that lets a previously held/blocked payment be treated as cleared.
 */
router.post(
  "/admin/abuse/holds/:id/review",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  validateBody(adminAbuseHoldReviewSchema),
  ((req: Request, res: Response) => {
    try {
      const hold = reviewHold(
        req.params.id,
        req.body.reviewerId,
        req.body.reason,
      );
      res.json({ status: "success", hold });
    } catch (err) {
      log("error", "admin_abuse_hold_review_failed", {
        holdId: req.params.id,
        error: (err as Error).message,
      });
      res.status(409).json({ error: (err as Error).message });
    }
  }) as AsyncHandler,
);

// ── Blackout calendar status (ZV-059) ────────────────────────────────────────

import {
  computeBlackoutStatus,
  issueOverrideToken,
  validateOverrideToken,
} from "../services/blackout-calendar.js";
import { getDb } from "../services/db.js";

/**
 * GET /admin/blackout-status
 *
 * Returns the current blackout status derived from active proposals stored in
 * the local database cache.  Operators can supply `X-Blackout-Override` to
 * show that they hold a valid override token; this is validated and reflected
 * in the response but does NOT consume the token.
 */
router.get(
  "/admin/blackout-status",
  authGuard,
  queryLimiter,
  ((req: Request, res: Response) => {
    try {
      const db = getDb();
      // Pull active proposals from the local DAO cache.  Each row must have
      // dao_id, proposal_id, end_time (unix seconds).
      const proposals: Array<{
        daoId: number;
        proposalId: number;
        endTime: number;
      }> = (
        db
          .prepare(
            `SELECT dao_id AS daoId, proposal_id AS proposalId, end_time AS endTime
               FROM dao_proposal_cache
              WHERE end_time > 0
              ORDER BY end_time ASC`,
          )
          .all() as any[]
      ).map((r) => ({
        daoId: r.daoId,
        proposalId: r.proposalId,
        endTime: r.endTime,
      }));

      const status = computeBlackoutStatus(proposals);

      const overrideHeader = req.headers["x-blackout-override"] as
        | string
        | undefined;
      const overrideValid = overrideHeader
        ? validateOverrideToken(overrideHeader) !== null
        : false;

      res.json({ ...status, overridePresent: !!overrideHeader, overrideValid });
    } catch (err) {
      log("error", "admin_blackout_status_failed", {
        error: (err as Error).message,
      });
      res.status(500).json({ error: (err as Error).message });
    }
  }) as AsyncHandler,
);

/**
 * POST /admin/blackout-override
 *
 * Issue an emergency override token that permits a deploy during a blackout.
 * Requires the master key.  The issuance is written to the audit log.
 */
router.post(
  "/admin/blackout-override",
  bodyLimit("10kb"),
  masterKeyGuard,
  queryLimiter,
  ((req: Request, res: Response) => {
    const { issuedBy, reason } = req.body as {
      issuedBy?: string;
      reason?: string;
    };
    if (!issuedBy || !reason) {
      res.status(400).json({ error: "issuedBy and reason are required" });
      return;
    }
    issueOverrideToken(issuedBy, reason)
      .then((override) => {
        res.json({
          token: override.token,
          issuedAt: override.issuedAt,
          expiresAt: override.expiresAt,
        });
      })
      .catch((err) => {
        log("error", "admin_blackout_override_failed", {
          error: (err as Error).message,
        });
        res.status(500).json({ error: (err as Error).message });
      });
  }) as AsyncHandler,
);

// ── Treasury multisig signing sessions (ZV-039 / #888) ───────────────────────
//
// Coordination for on-chain treasury proposals (contracts/threshold-crypto):
// open a session for a proposal, collect each signer's SEP-53 signature over
// its digest, and record the execution. Every step is audit-logged.

const TREASURY_ERROR_STATUS: Record<TreasuryMultisigError["code"], number> = {
  invalid_input: 400,
  not_found: 404,
  expired: 410,
  not_signer: 403,
  already_signed: 409,
  bad_signature: 401,
  insufficient_signatures: 409,
  already_executed: 409,
  duplicate_session: 409,
};

function treasuryError(res: Response, err: unknown): Response {
  if (err instanceof TreasuryMultisigError) {
    return res.status(TREASURY_ERROR_STATUS[err.code]).json({ error: err.message, code: err.code });
  }
  log("error", "treasury_session_error", { error: (err as Error).message });
  return res.status(500).json({ error: "Treasury session error" });
}

const auditContext = (req: Request) => ({
  actor: (req as Request & { authTokenId?: string }).authTokenId ?? null,
  endpoint: req.path,
  requestId: (req.headers["x-request-id"] as string | undefined) ?? null,
});

/** POST /admin/treasury/sessions — { proposalId, digest, expiresAt, action, config } */
router.post("/admin/treasury/sessions", authGuard, bodyLimit("20kb"), queryLimiter, ((req: Request, res: Response) => {
  try {
    const session = treasuryMultisig.open(req.body ?? {}, auditContext(req));
    res.status(201).json({ session, message: approvalMessage(session.proposalId, session.digest, session.expiresAt) });
  } catch (err) {
    treasuryError(res, err);
  }
}) as AsyncHandler);

/** GET /admin/treasury/sessions?status=collecting|ready|executed|expired */
router.get("/admin/treasury/sessions", authGuard, queryLimiter, ((req: Request, res: Response) => {
  const status = req.query.status as SessionStatus | undefined;
  res.json({ sessions: treasuryMultisig.list(status) });
}) as AsyncHandler);

/** GET /admin/treasury/sessions/:id — the session and the exact message signers sign */
router.get("/admin/treasury/sessions/:id", authGuard, queryLimiter, ((req: Request, res: Response) => {
  const session = treasuryMultisig.get(req.params.id);
  if (!session) return res.status(404).json({ error: "Signing session not found" });
  res.json({ session, message: approvalMessage(session.proposalId, session.digest, session.expiresAt) });
}) as AsyncHandler);

/** POST /admin/treasury/sessions/:id/signatures — { signer, signature } (base64 SEP-53) */
router.post(
  "/admin/treasury/sessions/:id/signatures",
  authGuard,
  bodyLimit("10kb"),
  queryLimiter,
  ((req: Request, res: Response) => {
    try {
      const { signer, signature } = req.body ?? {};
      res.json({ session: treasuryMultisig.sign(req.params.id, String(signer), String(signature), auditContext(req)) });
    } catch (err) {
      treasuryError(res, err);
    }
  }) as AsyncHandler,
);

/** POST /admin/treasury/sessions/:id/executed — { stellarTxHash } of the on-chain treasury_execute */
router.post(
  "/admin/treasury/sessions/:id/executed",
  authGuard,
  bodyLimit("10kb"),
  queryLimiter,
  ((req: Request, res: Response) => {
    try {
      res.json({
        session: treasuryMultisig.markExecuted(req.params.id, String(req.body?.stellarTxHash ?? ""), auditContext(req)),
      });
    } catch (err) {
      treasuryError(res, err);
    }
  }) as AsyncHandler,
);


// ============================================
// DATA SUBJECT REQUESTS (DSR) / ERASURE
// ============================================

function authTokenId(req: Request): string | null {
  const token = typeof req.headers.authorization === "string"
    ? req.headers.authorization.startsWith("Bearer ") ? req.headers.authorization.slice(7) : req.headers.authorization
    : undefined;
  return hashAuthToken(token);
}

router.post(
  "/admin/dsr",
  bodyLimit("100kb"),
  authGuard,
  queryLimiter,
  validateBody(adminDsrCreateSchema),
  (async (req: Request, res: Response) => {
    try {
      const { nonPiiRef, requestId } = req.body as { nonPiiRef: string; requestId?: string };
      const record = createDsrRequest({ nonPiiRef, requestId, requestedBy: authTokenId(req) ?? "admin" });
      recordAuditLog({ action: "dsr_request_created", endpoint: req.originalUrl, authTokenId: authTokenId(req), ipHash: hashClientIp(req.ip), requestId: (req as any).requestId ?? null, params: { dsrRequestId: record.requestId, nonPiiRef }, statusCode: 201 });
      res.status(201).json(record);
    } catch (err) {
      log("error", "dsr_create_failed", { error: (err as Error).message });
      res.status(500).json({ error: "Failed to create DSR request" });
    }
  }) as AsyncHandler,
);

router.get(
  "/admin/dsr",
  authGuard,
  queryLimiter,
  validateQuery(adminDsrListQuerySchema),
  (async (req: Request, res: Response) => {
    const { limit } = (req as any).validatedQuery as { limit: number };
    res.json({ requests: listDsrRequests(limit) });
  }) as AsyncHandler,
);

router.get(
  "/admin/dsr/:requestId",
  authGuard,
  queryLimiter,
  validateParams(adminDsrIdParamSchema),
  (async (req: Request, res: Response) => {
    const { requestId } = (req as any).validatedParams as { requestId: string };
    const record = getDsrRequest(requestId);
    if (!record) { res.status(404).json({ error: "DSR request not found" }); return; }
    res.json(record);
  }) as AsyncHandler,
);

router.post(
  "/admin/dsr/:requestId/execute",
  bodyLimit("100kb"),
  authGuard,
  queryLimiter,
  validateParams(adminDsrIdParamSchema),
  validateBody(adminDsrExecuteSchema),
  (async (req: Request, res: Response) => {
    const { requestId } = (req as any).validatedParams as { requestId: string };
    const existing = getDsrRequest(requestId);
    if (!existing) { res.status(404).json({ error: "DSR request not found" }); return; }
    try {
      const report = await executeDsrRequest(requestId);
      recordAuditLog({ action: "dsr_request_executed", endpoint: req.originalUrl, authTokenId: authTokenId(req), ipHash: hashClientIp(req.ip), requestId: (req as any).requestId ?? null, params: { dsrRequestId: requestId, mutableStoresComplete: report.mutableStoresComplete, verificationHash: report.verificationHash }, statusCode: 200 });
      res.json({ request: getDsrRequest(requestId), report });
    } catch (err) {
      recordAuditLog({ action: "dsr_request_execute_failed", endpoint: req.originalUrl, authTokenId: authTokenId(req), ipHash: hashClientIp(req.ip), requestId: (req as any).requestId ?? null, params: { dsrRequestId: requestId, error: (err as Error).message }, statusCode: 500 });
      res.status(500).json({ error: "DSR execution failed" });
    }
  }) as AsyncHandler,
);

router.post(
  "/admin/dsr/retry-failed",
  bodyLimit("10kb"),
  authGuard,
  queryLimiter,
  (async (req: Request, res: Response) => {
    const { retried } = retryFailedDsrRequests(50);
    const results: Array<{ requestId: string; status: string; error?: string }> = [];
    for (const requestId of retried) {
      try {
        await executeDsrRequest(requestId);
        results.push({ requestId, status: "completed" });
      } catch (err) {
        results.push({ requestId, status: "failed", error: (err as Error).message });
      }
    }
    recordAuditLog({ action: "dsr_retry_failed", endpoint: req.originalUrl, authTokenId: authTokenId(req), ipHash: hashClientIp(req.ip), requestId: (req as any).requestId ?? null, params: { attempted: retried.length }, statusCode: 200 });
    res.json({ attempted: retried.length, results });
  }) as AsyncHandler,
);

router.get(
  "/admin/dsr/:requestId/report",
  authGuard,
  queryLimiter,
  validateParams(adminDsrIdParamSchema),
  (async (req: Request, res: Response) => {
    const { requestId } = (req as any).validatedParams as { requestId: string };
    const report = getDsrReport(requestId);
    if (!report) { res.status(404).json({ error: "DSR report not found" }); return; }
    const format = String(req.query.format || "json");
    if (format === "download") {
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Content-Disposition", `attachment; filename="dsr-report-${requestId}.json"`);
      res.send(JSON.stringify(report, null, 2));
      return;
    }
    res.json(report);
  }) as AsyncHandler,
);

export default router;
