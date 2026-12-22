import { Router, Request, Response } from "express";
import {
  remoteProverPool,
  ZKV1WitnessRequest,
  QueueSaturationError,
  TenantQuotaExceededError,
  InvalidCircuitArtifactError,
} from "../services/remote-prover-pool.js";
import { authGuard } from "../middleware/auth.js";
import { appendAudit, deriveActor } from "../middleware/audit.js";
import { log, hashIp } from "../services/logger.js";
import { config } from "../config.js";

export const proverRoutes = Router();

// All /prover/* routes require authentication. The tenant identity is derived
// from the authenticated credential, never from the request body, to prevent
// quota spoofing.
proverRoutes.use(authGuard);

// POST /prover/jobs - Submit canonical witness for remote Groth16 proving
proverRoutes.post("/prover/jobs", (req: Request, res: Response) => {
  const { circuitId, circuitVersion, witness, electionDeadline } = req.body;

  // Derive tenant from the authenticated credential, not the request body.
  const tenantId = req.authClientId ?? req.authToken?.clientId;
  if (!tenantId) {
    return res.status(401).json({ error: "Tenant identity could not be established from credential" });
  }

  if (!circuitId || typeof circuitId !== "string") {
    return res.status(400).json({ error: "circuitId (string) is required" });
  }

  if (circuitVersion === undefined || typeof circuitVersion !== "number") {
    return res.status(400).json({ error: "circuitVersion (number) is required" });
  }

  if (!witness || typeof witness !== "object") {
    return res.status(400).json({ error: "witness (canonical object) is required" });
  }

  const request: ZKV1WitnessRequest = {
    circuitId,
    circuitVersion,
    witness,
    electionDeadline: electionDeadline ? Number(electionDeadline) : undefined,
    tenantId,
    requestedBy: (req.headers["x-client-id"] as string) || "api",
  };

  try {
    const jobInfo = remoteProverPool.submitJob(request);

    appendAudit({
      requestId: (req as any).ctx || "",
      method: req.method,
      path: req.path,
      action: "prover_job_submit",
      actor: deriveActor(req),
      actorIpHash: config.logClientIp ? hashIp(req.ip) : undefined,
      requestBody: { circuitId, circuitVersion, tenantId },
      statusCode: 202,
    });

    res.status(202).json(jobInfo);
  } catch (err: any) {
    if (err instanceof QueueSaturationError) {
      res.setHeader("Retry-After", String(err.retryAfterSeconds));
      return res.status(503).json({
        error: err.message,
        retryAfter: err.retryAfterSeconds,
        code: "PROVER_QUEUE_SATURATED",
      });
    }

    if (err instanceof TenantQuotaExceededError) {
      res.setHeader("Retry-After", String(err.retryAfterSeconds));
      return res.status(429).json({
        error: err.message,
        retryAfter: err.retryAfterSeconds,
        code: "TENANT_QUOTA_EXCEEDED",
      });
    }

    if (err instanceof InvalidCircuitArtifactError) {
      return res.status(400).json({
        error: err.message,
        code: "INVALID_CIRCUIT_ARTIFACT",
      });
    }

    log("error", "prover_submission_error", { error: err.message });
    res.status(500).json({ error: "Internal prover error", details: err.message });
  }
});

// GET /prover/jobs/:jobId - Query job status, progress %, and proof result
// Only the owning tenant may read their job.
proverRoutes.get("/prover/jobs/:jobId", (req: Request, res: Response) => {
  const { jobId } = req.params;
  const tenantId = req.authClientId ?? req.authToken?.clientId;
  const job = remoteProverPool.getJob(jobId);

  if (!job) {
    return res.status(404).json({ error: "Prover job not found" });
  }

  // Scope reads to the owning tenant.
  if (job.request.tenantId !== tenantId) {
    return res.status(404).json({ error: "Prover job not found" });
  }

  res.json({
    id: job.id,
    circuitId: job.request.circuitId,
    circuitVersion: job.request.circuitVersion,
    status: job.status,
    progressPercent: job.progressPercent,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    result: job.result,
    error: job.error,
  });
});

// POST /prover/jobs/:jobId/cancel - Cancel in-flight or queued job
// Only the owning tenant may cancel their job.
proverRoutes.post("/prover/jobs/:jobId/cancel", (req: Request, res: Response) => {
  const { jobId } = req.params;
  const tenantId = req.authClientId ?? req.authToken?.clientId;
  const job = remoteProverPool.getJob(jobId);

  if (!job) {
    return res.status(400).json({
      error: "Job cannot be cancelled (either not found, or already completed/failed)",
    });
  }

  // Scope cancellation to the owning tenant.
  if (job.request.tenantId !== tenantId) {
    return res.status(400).json({
      error: "Job cannot be cancelled (either not found, or already completed/failed)",
    });
  }

  const cancelled = remoteProverPool.cancelJob(jobId);
  if (!cancelled) {
    return res.status(400).json({
      error: "Job cannot be cancelled (either not found, or already completed/failed)",
    });
  }

  appendAudit({
    requestId: (req as any).ctx || "",
    method: req.method,
    path: req.path,
    action: "prover_job_cancel",
    actor: deriveActor(req),
    actorIpHash: config.logClientIp ? hashIp(req.ip) : undefined,
    requestBody: { jobId, tenantId },
    statusCode: 200,
  });

  res.json({ success: true, jobId, status: "cancelled" });
});

// GET /prover/health - Worker pool health, queue depth, capacity
proverRoutes.get("/prover/health", (_req: Request, res: Response) => {
  const stats = remoteProverPool.getStats();
  res.json({
    status: stats.queueDepth >= stats.maxQueueDepth ? "saturated" : "healthy",
    ...stats,
  });
});
