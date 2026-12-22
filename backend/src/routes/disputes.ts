/**
 * Dispute Center Routes — EPIC-006
 *
 * Unified entry points for vote, payment, moderation, and fork disputes.
 * Evidence is content-addressed (CID only); raw bytes never stored here.
 * Every state change is append-only and hash-chained.
 */

import { Router, type Request, type Response } from "express";
import { authGuard, bodyLimit, queryLimiter } from "../middleware/index.js";
import { hashIp } from "../services/logger.js";
import { deriveActor } from "../middleware/audit.js";
import {
  openDispute,
  addEvidence,
  assignInvestigator,
  recordQuorumVote,
  adjudicate,
  fileAppeal,
  getCase,
  listCases,
  verifyEventChain,
  type DisputeClass,
  type DisputeRole,
} from "../services/disputeCenter.js";
import type { AsyncHandler } from "../types/index.js";

const router = Router();

// ── Helpers ────────────────────────────────────────────────────────────────

function sanitizeCase(c: ReturnType<typeof getCase>) {
  if (!c) return null;
  return {
    ...c,
    // Strip internal event hashes from public view; keep seq + type for timeline
    events: c.events.map(({ seq, timestamp, actorRole, type, payload }) => ({
      seq, timestamp, actorRole, type, payload,
    })),
  };
}

// ── POST /disputes — open a new dispute ───────────────────────────────────

router.post("/disputes", bodyLimit("100kb"), authGuard, (async (req: Request, res: Response) => {
  const { class: cls, subject, summary, respondent, depositStroops, evidenceCid, evidenceMimeHint } = req.body ?? {};

  if (!["vote", "payment", "moderation", "fork"].includes(cls)) {
    return res.status(400).json({ error: "class must be one of: vote, payment, moderation, fork" });
  }
  if (!subject || typeof subject !== "string" || !subject.trim()) {
    return res.status(400).json({ error: "subject is required" });
  }
  if (!summary || typeof summary !== "string" || summary.trim().length < 10) {
    return res.status(400).json({ error: "summary must be at least 10 characters" });
  }
  if (!depositStroops || typeof depositStroops !== "string") {
    return res.status(400).json({ error: "depositStroops is required (string)" });
  }

  const claimant = deriveActor(req);
  try {
    const c = openDispute({
      class: cls as DisputeClass,
      claimant,
      respondent: respondent ? String(respondent) : undefined,
      subject: String(subject),
      summary: String(summary),
      depositStroops: String(depositStroops),
      evidenceCid: evidenceCid ? String(evidenceCid) : undefined,
      evidenceMimeHint: evidenceMimeHint ? String(evidenceMimeHint) : undefined,
    });
    return res.status(201).json({ success: true, case: sanitizeCase(c) });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
}) as AsyncHandler);

// ── GET /disputes — list cases ────────────────────────────────────────────

router.get("/disputes", authGuard, queryLimiter, (req: Request, res: Response) => {
  const { class: cls, status, claimant, limit, offset } = req.query as Record<string, string>;
  const result = listCases({
    class: cls as DisputeClass | undefined,
    status: status as any,
    claimant,
    limit: limit ? Math.min(Number(limit), 100) : 50,
    offset: offset ? Number(offset) : 0,
  });
  res.json({ cases: result.cases.map(sanitizeCase), total: result.total });
});

// ── GET /disputes/:id — single case ──────────────────────────────────────

router.get("/disputes/:id", authGuard, queryLimiter, (req: Request, res: Response) => {
  const c = getCase(req.params.id);
  if (!c) return res.status(404).json({ error: "Dispute not found" });
  res.json(sanitizeCase(c));
});

// ── POST /disputes/:id/evidence — add evidence commitment ─────────────────

router.post("/disputes/:id/evidence", bodyLimit("50kb"), authGuard, (async (req: Request, res: Response) => {
  const { cid, mimeHint, role } = req.body ?? {};
  if (!cid || typeof cid !== "string") return res.status(400).json({ error: "cid is required" });

  const validRoles: DisputeRole[] = ["submitter", "investigator", "adjudicator"];
  const actorRole: DisputeRole = validRoles.includes(role) ? role : "submitter";

  try {
    const c = addEvidence({
      caseId: req.params.id,
      actor: deriveActor(req),
      actorRole,
      cid: String(cid),
      mimeHint: mimeHint ? String(mimeHint) : "application/octet-stream",
    });
    return res.json({ success: true, case: sanitizeCase(c) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(msg === "Dispute case not found" ? 404 : 400).json({ error: msg });
  }
}) as AsyncHandler);

// ── POST /disputes/:id/assign — assign investigator ───────────────────────

router.post("/disputes/:id/assign", bodyLimit("20kb"), authGuard, (async (req: Request, res: Response) => {
  const { investigator } = req.body ?? {};
  if (!investigator || typeof investigator !== "string") {
    return res.status(400).json({ error: "investigator is required" });
  }
  try {
    const c = assignInvestigator(req.params.id, String(investigator));
    return res.json({ success: true, case: sanitizeCase(c) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(msg === "Dispute case not found" ? 404 : 400).json({ error: msg });
  }
}) as AsyncHandler);

// ── POST /disputes/:id/quorum-vote — record adjudicator quorum vote ───────

router.post("/disputes/:id/quorum-vote", bodyLimit("20kb"), authGuard, (async (req: Request, res: Response) => {
  try {
    const c = recordQuorumVote(req.params.id, deriveActor(req));
    return res.json({ success: true, case: sanitizeCase(c) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(msg === "Dispute case not found" ? 404 : 400).json({ error: msg });
  }
}) as AsyncHandler);

// ── POST /disputes/:id/adjudicate — write signed decision ─────────────────

router.post("/disputes/:id/adjudicate", bodyLimit("100kb"), authGuard, (async (req: Request, res: Response) => {
  const { outcome, reasoning } = req.body ?? {};
  if (!["resolved", "dismissed"].includes(outcome)) {
    return res.status(400).json({ error: "outcome must be 'resolved' or 'dismissed'" });
  }
  if (!reasoning || typeof reasoning !== "string" || reasoning.trim().length < 10) {
    return res.status(400).json({ error: "reasoning must be at least 10 characters" });
  }
  try {
    const c = adjudicate({
      caseId: req.params.id,
      adjudicator: deriveActor(req),
      outcome,
      reasoning: String(reasoning),
    });
    return res.json({ success: true, case: sanitizeCase(c) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return res.status(msg === "Dispute case not found" ? 404 : 400).json({ error: msg });
  }
}) as AsyncHandler);

// ── POST /disputes/:id/appeal — file an appeal ────────────────────────────

router.post("/disputes/:id/appeal", bodyLimit("50kb"), authGuard, (async (req: Request, res: Response) => {
  const { grounds } = req.body ?? {};
  if (!grounds || typeof grounds !== "string" || grounds.trim().length < 10) {
    return res.status(400).json({ error: "grounds must be at least 10 characters" });
  }
  try {
    const c = fileAppeal(req.params.id, deriveActor(req), String(grounds));
    return res.json({ success: true, case: sanitizeCase(c) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status = msg === "Dispute case not found" ? 404 : msg.includes("window") ? 409 : 400;
    return res.status(status).json({ error: msg });
  }
}) as AsyncHandler);

// ── POST /disputes/:id/verify — verify event chain integrity ──────────────

router.post("/disputes/:id/verify", authGuard, (req: Request, res: Response) => {
  try {
    const result = verifyEventChain(req.params.id);
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(msg === "Dispute case not found" ? 404 : 500).json({ error: msg });
  }
});

export default router;
