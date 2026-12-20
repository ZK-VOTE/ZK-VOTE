/**
 * Unified Dispute Center — domain model for EPIC-006
 *
 * All dispute classes (vote, payment, moderation, fork) share one case record.
 * Evidence is stored as content-addressed hashes only; raw bytes stay with the
 * submitter or on IPFS.  Every state transition is append-only.
 */

import crypto from "crypto";
import { logger } from "./logger.js";

// ── Types ────────────────────────────────────────────────────────────────────

export type DisputeClass = "vote" | "payment" | "moderation" | "fork";

export type DisputeStatus =
  | "open"
  | "investigating"
  | "auto_resolved"
  | "pending_quorum"
  | "resolved"
  | "dismissed"
  | "appealed"
  | "appeal_resolved";

export type DisputeRole = "submitter" | "investigator" | "adjudicator";

export interface EvidenceCommitment {
  cid: string;         // IPFS CID or content hash
  mimeHint: string;    // e.g. "application/json", "image/png"
  submittedBy: string; // hashed actor
  submittedAt: string;
  redactedAt?: string; // ISO date when raw content was purged
}

export interface DisputeEvent {
  seq: number;
  timestamp: string;
  actor: string;       // hashed
  actorRole: DisputeRole;
  type: string;        // e.g. "OPENED", "EVIDENCE_ADDED", "STATUS_CHANGED", "ADJUDICATED", "APPEALED"
  payload: Record<string, unknown>;
  prevHash: string;
  hash: string;        // sha256(seq|timestamp|actor|type|payload|prevHash)
}

export interface AdjudicationDecision {
  decidedAt: string;
  adjudicator: string;    // hashed
  outcome: "resolved" | "dismissed";
  reasoning: string;
  signature: string;      // sha256(outcome|reasoning|caseId|decidedAt)
  executionJobId: string; // idempotency key for downstream execution
}

export interface DisputeCase {
  id: string;
  class: DisputeClass;
  status: DisputeStatus;
  claimant: string;         // hashed wallet
  respondent?: string;      // hashed wallet, optional
  subject: string;          // daoId, proposalId, paymentId, etc.
  summary: string;
  evidence: EvidenceCommitment[];
  events: DisputeEvent[];
  assignedInvestigator?: string;
  quorumRequired: number;
  quorumReached: number;
  deadline: string;         // ISO
  depositStroops: string;   // refundable deposit (string to avoid float64 loss)
  decision?: AdjudicationDecision;
  appealDeadline?: string;
  createdAt: string;
  updatedAt: string;
  immutable: true;
}

export interface OpenDisputeInput {
  class: DisputeClass;
  claimant: string;
  respondent?: string;
  subject: string;
  summary: string;
  depositStroops: string;
  evidenceCid?: string;
  evidenceMimeHint?: string;
}

export interface AddEvidenceInput {
  caseId: string;
  actor: string;
  actorRole: DisputeRole;
  cid: string;
  mimeHint: string;
}

export interface AdjudicateInput {
  caseId: string;
  adjudicator: string;
  outcome: "resolved" | "dismissed";
  reasoning: string;
}

// ── Constants ────────────────────────────────────────────────────────────────

const QUORUM_BY_CLASS: Record<DisputeClass, number> = {
  vote:       3,
  payment:    2,
  moderation: 2,
  fork:       5,
};

const SLA_HOURS_BY_CLASS: Record<DisputeClass, number> = {
  vote:       72,
  payment:    48,
  moderation: 24,
  fork:       96,
};

const MAX_CASES = 5000;

// ── In-memory store (replace with DB in production) ──────────────────────────

const caseStore = new Map<string, DisputeCase>();
let caseCounter = 0;

// ── Helpers ──────────────────────────────────────────────────────────────────

function hashEvent(
  seq: number,
  timestamp: string,
  actor: string,
  type: string,
  payload: Record<string, unknown>,
  prevHash: string,
): string {
  const data = JSON.stringify({ seq, timestamp, actor, type, payload, prevHash });
  return crypto.createHash("sha256").update(data).digest("hex");
}

function appendEvent(
  c: DisputeCase,
  actor: string,
  actorRole: DisputeRole,
  type: string,
  payload: Record<string, unknown>,
): void {
  const seq = c.events.length;
  const timestamp = new Date().toISOString();
  const prevHash = seq === 0 ? "0".repeat(64) : c.events[seq - 1].hash;
  const hash = hashEvent(seq, timestamp, actor, type, payload, prevHash);
  c.events.push({ seq, timestamp, actor, actorRole, type, payload, prevHash, hash });
  c.updatedAt = timestamp;
}

function newId(): string {
  return `dsp-${Date.now()}-${(++caseCounter).toString(36)}`;
}

function slaDeadline(cls: DisputeClass): string {
  const ms = SLA_HOURS_BY_CLASS[cls] * 3_600_000;
  return new Date(Date.now() + ms).toISOString();
}

// ── Public API ───────────────────────────────────────────────────────────────

export function openDispute(input: OpenDisputeInput): DisputeCase {
  if (caseStore.size >= MAX_CASES) {
    throw new Error("Dispute store capacity reached");
  }
  const id = newId();
  const now = new Date().toISOString();
  const c: DisputeCase = {
    id,
    class: input.class,
    status: "open",
    claimant: input.claimant,
    respondent: input.respondent,
    subject: input.subject,
    summary: input.summary,
    evidence: [],
    events: [],
    quorumRequired: QUORUM_BY_CLASS[input.class],
    quorumReached: 0,
    deadline: slaDeadline(input.class),
    depositStroops: input.depositStroops,
    createdAt: now,
    updatedAt: now,
    immutable: true,
  };

  if (input.evidenceCid) {
    c.evidence.push({
      cid: input.evidenceCid,
      mimeHint: input.evidenceMimeHint ?? "application/octet-stream",
      submittedBy: input.claimant,
      submittedAt: now,
    });
  }

  appendEvent(c, input.claimant, "submitter", "OPENED", {
    class: input.class,
    subject: input.subject,
    summary: input.summary.slice(0, 100),
  });

  caseStore.set(id, c);
  logger.info("dispute_opened", { id, class: input.class, subject: input.subject });
  return c;
}

export function addEvidence(input: AddEvidenceInput): DisputeCase {
  const c = caseStore.get(input.caseId);
  if (!c) throw new Error("Dispute case not found");
  if (["resolved", "dismissed", "appeal_resolved"].includes(c.status)) {
    throw new Error("Cannot add evidence to a closed dispute");
  }

  c.evidence.push({
    cid: input.cid,
    mimeHint: input.mimeHint,
    submittedBy: input.actor,
    submittedAt: new Date().toISOString(),
  });

  appendEvent(c, input.actor, input.actorRole, "EVIDENCE_ADDED", {
    cid: input.cid,
    mimeHint: input.mimeHint,
  });

  if (c.status === "open") {
    c.status = "investigating";
    appendEvent(c, input.actor, input.actorRole, "STATUS_CHANGED", { from: "open", to: "investigating" });
  }

  return c;
}

export function assignInvestigator(caseId: string, investigator: string): DisputeCase {
  const c = caseStore.get(caseId);
  if (!c) throw new Error("Dispute case not found");
  c.assignedInvestigator = investigator;
  if (c.status === "open") c.status = "investigating";
  appendEvent(c, investigator, "investigator", "ASSIGNED", { investigator });
  return c;
}

export function recordQuorumVote(caseId: string, adjudicator: string): DisputeCase {
  const c = caseStore.get(caseId);
  if (!c) throw new Error("Dispute case not found");
  if (!["investigating", "pending_quorum"].includes(c.status)) {
    throw new Error("Case is not in a votable state");
  }
  c.status = "pending_quorum";
  c.quorumReached += 1;
  appendEvent(c, adjudicator, "adjudicator", "QUORUM_VOTE", { quorumReached: c.quorumReached });
  return c;
}

export function adjudicate(input: AdjudicateInput): DisputeCase {
  const c = caseStore.get(input.caseId);
  if (!c) throw new Error("Dispute case not found");
  if (["resolved", "dismissed", "appeal_resolved"].includes(c.status)) {
    throw new Error("Case is already closed");
  }

  const decidedAt = new Date().toISOString();
  const sigPayload = `${input.outcome}|${input.reasoning}|${input.caseId}|${decidedAt}`;
  const signature = crypto.createHash("sha256").update(sigPayload).digest("hex");
  const executionJobId = `exec-${c.id}-${Date.now()}`;

  c.decision = {
    decidedAt,
    adjudicator: input.adjudicator,
    outcome: input.outcome,
    reasoning: input.reasoning,
    signature,
    executionJobId,
  };
  c.status = input.outcome;
  c.appealDeadline = new Date(Date.now() + 7 * 24 * 3_600_000).toISOString();

  appendEvent(c, input.adjudicator, "adjudicator", "ADJUDICATED", {
    outcome: input.outcome,
    executionJobId,
    reasoning: input.reasoning.slice(0, 200),
  });

  logger.info("dispute_adjudicated", { id: c.id, outcome: input.outcome });
  return c;
}

export function fileAppeal(caseId: string, appellant: string, grounds: string): DisputeCase {
  const c = caseStore.get(caseId);
  if (!c) throw new Error("Dispute case not found");
  if (!["resolved", "dismissed"].includes(c.status)) {
    throw new Error("Can only appeal a resolved or dismissed case");
  }
  if (c.appealDeadline && new Date() > new Date(c.appealDeadline)) {
    throw new Error("Appeal window has expired");
  }

  c.status = "appealed";
  c.appealDeadline = new Date(Date.now() + SLA_HOURS_BY_CLASS[c.class] * 3_600_000).toISOString();
  appendEvent(c, appellant, "submitter", "APPEALED", { grounds: grounds.slice(0, 500) });

  logger.info("dispute_appealed", { id: c.id });
  return c;
}

export function getCase(id: string): DisputeCase | undefined {
  return caseStore.get(id);
}

export function listCases(opts: {
  class?: DisputeClass;
  status?: DisputeStatus;
  claimant?: string;
  limit?: number;
  offset?: number;
}): { cases: DisputeCase[]; total: number } {
  let all = Array.from(caseStore.values());
  if (opts.class)    all = all.filter((c) => c.class === opts.class);
  if (opts.status)   all = all.filter((c) => c.status === opts.status);
  if (opts.claimant) all = all.filter((c) => c.claimant === opts.claimant);

  all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const total = all.length;
  const offset = opts.offset ?? 0;
  const limit  = Math.min(opts.limit ?? 50, 100);
  return { cases: all.slice(offset, offset + limit), total };
}

export function verifyEventChain(caseId: string): { valid: boolean; faultAt?: number } {
  const c = caseStore.get(caseId);
  if (!c) throw new Error("Dispute case not found");

  for (let i = 0; i < c.events.length; i++) {
    const ev = c.events[i];
    const expected = hashEvent(ev.seq, ev.timestamp, ev.actor, ev.type, ev.payload, ev.prevHash);
    if (expected !== ev.hash) return { valid: false, faultAt: i };
    if (i > 0 && ev.prevHash !== c.events[i - 1].hash) return { valid: false, faultAt: i };
  }
  return { valid: true };
}

export function clearCases(): void { caseStore.clear(); }
