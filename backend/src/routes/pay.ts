// @ts-nocheck
import { createHash } from "node:crypto";
import { Router } from "express";
import {
  sendPayment,
  sendBatch,
  getTrustlineStatus,
  type PaymentAsset,
} from "../services/payments.js";
import { bodyLimit, queryLimiter, csrfOriginGuard, paymentBatchCostLimiter, masterKeyGuard } from "../middleware/index.js";
import { batch_partial_failure_total, paymentOpsPerMinute } from "../services/metrics.js";
import { payRequestSchema, payBatchRequestSchema } from "../validation/schemas.js";
import { mapContractError } from "../utils/errors.js";

log("info", "pay_routes_loaded", {});

// In-memory idempotency store (keyed by idempotency header)
const paymentIdempotency = new Map<
  string,
  { hash: string; timestamp: number; requestFingerprint?: string }
>();

// Clean up old entries every minute
setInterval(() => {
  const now = Date.now();
  const expired = [];
  for (const [key, value] of paymentIdempotency.entries()) {
    if (now - value.timestamp > 60000) { // 1 minute
      expired.push(key);
    }
  }
  for (const key of expired) {
    paymentIdempotency.delete(key);
  }
}, 60000);

const router = Router();

router.get("/pay/trustline", queryLimiter, async (req, res) => {
  const account = typeof req.query.account === "string" ? req.query.account : "";
  const asset = typeof req.query.asset === "string" ? req.query.asset : "";
  if (!account || !["XLM", "USDC", "EURC"].includes(asset)) {
    return res.status(400).json({ error: "account and valid asset are required" });
  }
  try {
    const status = await getTrustlineStatus(account, asset as PaymentAsset);
    return res.json(status);
  } catch (e: any) {
    log("warn", "trustline_preflight_error", {
      asset,
      error: e.message,
    });
    return res.status(502).json({ error: "Unable to verify destination trustline" });
  }
});

router.post("/pay", masterKeyGuard, csrfOriginGuard, bodyLimit("5kb"), async (req, res) => {
  log("info", "pay_hit", {});
  
  // Check idempotency key
  const idempotencyKey = req.header("Idempotency-Key");
  if (idempotencyKey) {
    const existing = paymentIdempotency.get(idempotencyKey);
    if (existing) {
      log("info", "payment_idempotent_hit", { idempotencyKey: idempotencyKey.slice(0, 16), hash: existing.hash });
      return res.status(200).json({ hash: existing.hash, idempotent: true });
    }
  }
  
  try {
    const parsed = payRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message ?? "Invalid payment request" });
    }
    const { asset, destination, amount, memo } = parsed.data;
    const r = await sendPayment({ asset, destination, amount, memo });
    
    // Store idempotency result
    if (idempotencyKey) {
      paymentIdempotency.set(idempotencyKey, { hash: r.hash, timestamp: Date.now() });
    }
    
    res.json(r);
  } catch (e: any) {
    log("error", "pay_error", { error: e.message });
    const mapped = mapContractError(e);
    if (mapped) {
      return res.status(mapped.statusCode).json({ error: mapped.message, code: mapped.code });
    }
    const trustlineError = /trustline|issuer authorization/i.test(String(e.message));
    res.status(trustlineError ? 409 : 500).json({
      error: trustlineError ? e.message : "Payment failed",
    });
  }
});

import {
  abuseDetectionTotal,
  abusePatternConfidence,
  suspiciousPaymentVolume,
  paymentDestinationFanout,
  paymentHoldsTotal,
} from "../services/metrics.js";
import {
  analyzeBatchPayment,
  recordAbuseDetection,
  determineAction,
  placeOnHold,
  AbuseAction,
  AbusePattern,
} from "../services/abuseDetection.js";

router.post("/pay/batch", masterKeyGuard, csrfOriginGuard, paymentBatchCostLimiter, bodyLimit("256kb"), async (req, res) => {
  try {
    const parsed = payBatchRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "ops array required" });
    }
    const { ops } = parsed.data;

    const suppliedIdempotencyKey = req.header("Idempotency-Key");
    if (
      suppliedIdempotencyKey !== undefined &&
      !/^[\x21-\x7e]{1,128}$/.test(suppliedIdempotencyKey)
    ) {
      return res.status(400).json({ error: "Invalid Idempotency-Key" });
    }
    const idempotencyKey = suppliedIdempotencyKey
      ? `batch:${suppliedIdempotencyKey}`
      : undefined;

    // Charge every valid request, including idempotent replays.
    const costFn = (req as any).rateLimit?.cost;
    if (costFn?.(ops.length)) return;

    const requestFingerprint = createHash("sha256")
      .update(JSON.stringify(ops))
      .digest("hex");
    if (idempotencyKey) {
      const existing = paymentIdempotency.get(idempotencyKey);
      if (existing) {
        if (existing.requestFingerprint !== requestFingerprint) {
          return res.status(409).json({ error: "Idempotency-Key already used" });
        }
        return res.status(200).json({ hash: existing.hash, idempotent: true });
      }
    }

    // Record ops per minute metric
    paymentOpsPerMinute.observe(ops.length);
    
    // Record destination fanout for mule detection
    const uniqueDestinations = new Set(ops.map((op: any) => op.destination)).size;
    paymentDestinationFanout.observe(uniqueDestinations);
    
    // This endpoint uses the global master credential. Never trust a
    // caller-supplied tenant header as an authorization boundary.
    const tenantId = "default";
    
    // Abuse detection analysis (metadata-only, privacy-bounded)
    const abuseResult = analyzeBatchPayment(tenantId, ops);
    
    if (abuseResult.suspicious) {
      // Record metrics
      for (const pattern of abuseResult.patterns) {
        const confidenceLevel = abuseResult.confidence >= 0.8 ? "high" 
          : abuseResult.confidence >= 0.5 ? "medium" : "low";
        abuseDetectionTotal.inc({ pattern, confidence_level: confidenceLevel });
        abusePatternConfidence.observe({ pattern }, abuseResult.confidence);
      }
      
      // Record total volume of suspicious payments
      const totalAmount = ops.reduce(
        (sum: bigint, op: any) => sum + BigInt(Math.floor(parseFloat(op.amount) * 1e7)),
        BigInt(0)
      );
      for (const pattern of abuseResult.patterns) {
        suspiciousPaymentVolume.observe({ pattern }, Number(totalAmount));
      }
      
      // Log to audit trail
      recordAbuseDetection(abuseResult, tenantId, {
        endpoint: "/pay/batch",
        opsCount: ops.length,
        uniqueDestinations,
      });

      // Graduated enforcement (ZV-111): flag -> hold -> block. A hold/block
      // opens a linked dispute case with a metadata-only evidence bundle so
      // a reviewer can act on it without re-running detection from scratch.
      const action = determineAction(abuseResult.suspicious, abuseResult.confidence);
      if (action === AbuseAction.HOLD || action === AbuseAction.BLOCK) {
        const paymentRef = idempotencyKey || `batch:${Date.now()}:${tenantId}`;
        const enforcement = placeOnHold({
          tenantId,
          paymentRef,
          action,
          patterns: abuseResult.patterns,
          confidence: abuseResult.confidence,
          evidence: {
            opsCount: ops.length,
            uniqueDestinations,
            structuring: abuseResult.metadata.structuring,
            wash: abuseResult.metadata.wash,
            mule: abuseResult.metadata.mule,
          },
        });

        for (const pattern of abuseResult.patterns) {
          paymentHoldsTotal.inc({ pattern, action });
        }

        const statusCode = action === AbuseAction.BLOCK ? 403 : 423;
        return res.status(statusCode).json({
          error:
            action === AbuseAction.BLOCK
              ? "Payment batch blocked due to suspicious patterns"
              : "Payment batch held pending dual-control review",
          patterns: abuseResult.patterns,
          reviewRequired: true,
          holdId: enforcement?.holdId,
          disputeCaseId: enforcement?.disputeCaseId,
        });
      }
    }
    
    const r = await sendBatch(ops, tenantId);

    // Store idempotency result
    if (idempotencyKey) {
      paymentIdempotency.set(idempotencyKey, {
        hash: r.hash,
        requestFingerprint,
        timestamp: Date.now(),
      });
    }

    res.json(r);
  } catch (e: any) {
    batch_partial_failure_total.inc({
      batch_type: "payments",
      reason: String(e.message || "unknown"),
    });
    res.status(500).json({ error: e.message });
  }
});

export default router;
