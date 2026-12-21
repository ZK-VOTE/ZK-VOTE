/**
 * DisputeWorkspace — case timeline for EPIC-006 unified dispute center
 *
 * Shows: case header, status badge, evidence list, event timeline,
 * decision panel, and action buttons scoped by role.
 */

import React, { useState } from "react";

// ── Types (mirror backend) ───────────────────────────────────────────────────

type DisputeClass = "vote" | "payment" | "moderation" | "fork";
type DisputeStatus =
  | "open" | "investigating" | "auto_resolved" | "pending_quorum"
  | "resolved" | "dismissed" | "appealed" | "appeal_resolved";
type DisputeRole = "submitter" | "investigator" | "adjudicator";

interface EvidenceCommitment {
  cid: string;
  mimeHint: string;
  submittedBy: string;
  submittedAt: string;
  redactedAt?: string;
}

interface DisputeEvent {
  seq: number;
  timestamp: string;
  actorRole: DisputeRole;
  type: string;
  payload: Record<string, unknown>;
}

interface AdjudicationDecision {
  decidedAt: string;
  adjudicator: string;
  outcome: "resolved" | "dismissed";
  reasoning: string;
  signature: string;
  executionJobId: string;
}

interface DisputeCase {
  id: string;
  class: DisputeClass;
  status: DisputeStatus;
  claimant: string;
  respondent?: string;
  subject: string;
  summary: string;
  evidence: EvidenceCommitment[];
  events: DisputeEvent[];
  assignedInvestigator?: string;
  quorumRequired: number;
  quorumReached: number;
  deadline: string;
  depositStroops: string;
  decision?: AdjudicationDecision;
  appealDeadline?: string;
  createdAt: string;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_COLOR: Record<DisputeStatus, string> = {
  open:            "bg-yellow-100 text-yellow-800",
  investigating:   "bg-blue-100 text-blue-800",
  auto_resolved:   "bg-green-100 text-green-800",
  pending_quorum:  "bg-purple-100 text-purple-800",
  resolved:        "bg-green-100 text-green-800",
  dismissed:       "bg-gray-100 text-gray-700",
  appealed:        "bg-orange-100 text-orange-800",
  appeal_resolved: "bg-green-100 text-green-800",
};

const CLASS_ICON: Record<DisputeClass, string> = {
  vote:       "🗳",
  payment:    "💳",
  moderation: "🛡",
  fork:       "🍴",
};

function fmt(iso: string) {
  return new Date(iso).toLocaleString();
}

// ── Sub-components ───────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: DisputeStatus }) {
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[status]}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

function EvidencePanel({ evidence }: { evidence: EvidenceCommitment[] }) {
  if (evidence.length === 0) {
    return <p className="text-sm text-gray-500 italic">No evidence submitted yet.</p>;
  }
  return (
    <ul className="divide-y divide-gray-100">
      {evidence.map((e) => (
        <li key={e.cid} className="py-2 text-sm">
          <span className="font-mono text-xs text-gray-600 break-all">{e.cid}</span>
          <span className="ml-2 text-gray-400">({e.mimeHint})</span>
          {e.redactedAt && (
            <span className="ml-2 text-red-400 text-xs">redacted {fmt(e.redactedAt)}</span>
          )}
          <div className="text-gray-400 text-xs">{fmt(e.submittedAt)}</div>
        </li>
      ))}
    </ul>
  );
}

function EventTimeline({ events }: { events: DisputeEvent[] }) {
  return (
    <ol className="relative border-l border-gray-200 ml-3">
      {events.map((ev) => (
        <li key={ev.seq} className="mb-4 ml-4">
          <span className="absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full border border-white bg-blue-400" />
          <time className="text-xs text-gray-400">{fmt(ev.timestamp)}</time>
          <p className="text-sm font-semibold text-gray-800">{ev.type.replace(/_/g, " ")}</p>
          <p className="text-xs text-gray-500 capitalize">{ev.actorRole}</p>
          {Object.keys(ev.payload).length > 0 && (
            <pre className="mt-1 text-xs bg-gray-50 rounded p-1 overflow-x-auto">
              {JSON.stringify(ev.payload, null, 2)}
            </pre>
          )}
        </li>
      ))}
    </ol>
  );
}

function DecisionPanel({ decision, appealDeadline }: { decision: AdjudicationDecision; appealDeadline?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 p-4 bg-gray-50 space-y-2">
      <div className="flex items-center gap-2">
        <span className="font-semibold text-gray-700">Decision:</span>
        <span className={`font-bold ${decision.outcome === "resolved" ? "text-green-700" : "text-gray-600"}`}>
          {decision.outcome.toUpperCase()}
        </span>
      </div>
      <p className="text-sm text-gray-700">{decision.reasoning}</p>
      <div className="text-xs text-gray-400 space-y-0.5">
        <div>Signed: {fmt(decision.decidedAt)}</div>
        <div>Signature: <span className="font-mono">{decision.signature.slice(0, 16)}…</span></div>
        <div>Execution job: <span className="font-mono">{decision.executionJobId}</span></div>
        {appealDeadline && <div>Appeal by: {fmt(appealDeadline)}</div>}
      </div>
    </div>
  );
}

// ── AddEvidenceForm ───────────────────────────────────────────────────────────

interface AddEvidenceFormProps {
  caseId: string;
  onSuccess: (c: DisputeCase) => void;
}

function AddEvidenceForm({ caseId, onSuccess }: AddEvidenceFormProps) {
  const [cid, setCid] = useState("");
  const [mimeHint, setMimeHint] = useState("application/json");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/disputes/${caseId}/evidence`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cid, mimeHint, role: "submitter" }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      onSuccess(json.case);
      setCid("");
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex gap-2 items-end flex-wrap">
      <div>
        <label className="block text-xs text-gray-600 mb-0.5">Evidence CID</label>
        <input
          className="border border-gray-300 rounded px-2 py-1 text-sm font-mono w-72"
          value={cid}
          onChange={(e) => setCid(e.target.value)}
          placeholder="bafyrei…"
          required
        />
      </div>
      <div>
        <label className="block text-xs text-gray-600 mb-0.5">MIME hint</label>
        <input
          className="border border-gray-300 rounded px-2 py-1 text-sm w-40"
          value={mimeHint}
          onChange={(e) => setMimeHint(e.target.value)}
        />
      </div>
      <button
        type="submit"
        disabled={busy}
        className="px-3 py-1.5 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
      >
        {busy ? "Submitting…" : "Add Evidence"}
      </button>
      {err && <span className="text-xs text-red-600">{err}</span>}
    </form>
  );
}

// ── AppealForm ────────────────────────────────────────────────────────────────

interface AppealFormProps {
  caseId: string;
  onSuccess: (c: DisputeCase) => void;
}

function AppealForm({ caseId, onSuccess }: AppealFormProps) {
  const [grounds, setGrounds] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/disputes/${caseId}/appeal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ grounds }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      onSuccess(json.case);
      setGrounds("");
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : String(ex));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-2">
      <label className="block text-xs text-gray-600">Grounds for appeal</label>
      <textarea
        className="border border-gray-300 rounded px-2 py-1 text-sm w-full h-20 resize-none"
        value={grounds}
        onChange={(e) => setGrounds(e.target.value)}
        placeholder="Describe why the decision should be reconsidered…"
        required
      />
      <div className="flex gap-2 items-center">
        <button
          type="submit"
          disabled={busy}
          className="px-3 py-1.5 text-sm bg-orange-600 text-white rounded hover:bg-orange-700 disabled:opacity-50"
        >
          {busy ? "Filing…" : "File Appeal"}
        </button>
        {err && <span className="text-xs text-red-600">{err}</span>}
      </div>
    </form>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface DisputeWorkspaceProps {
  initialCase: DisputeCase;
  currentActorRole?: DisputeRole;
}

export function DisputeWorkspace({ initialCase, currentActorRole = "submitter" }: DisputeWorkspaceProps) {
  const [disputeCase, setDisputeCase] = useState<DisputeCase>(initialCase);
  const [tab, setTab] = useState<"timeline" | "evidence">("timeline");

  const isClosed = ["resolved", "dismissed", "appeal_resolved", "auto_resolved"].includes(disputeCase.status);
  const canAppeal = ["resolved", "dismissed"].includes(disputeCase.status) && disputeCase.appealDeadline
    && new Date() < new Date(disputeCase.appealDeadline);

  return (
    <div className="max-w-3xl mx-auto space-y-4 p-4 font-sans">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-lg font-bold text-gray-900">
            <span aria-hidden="true">{CLASS_ICON[disputeCase.class]}</span>
            Dispute {disputeCase.id}
          </div>
          <p className="text-sm text-gray-500 mt-0.5">{disputeCase.subject}</p>
        </div>
        <StatusBadge status={disputeCase.status} />
      </div>

      {/* Meta row */}
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs text-gray-600 border border-gray-100 rounded p-3 bg-gray-50">
        <div><dt className="font-medium">Class</dt><dd className="capitalize">{disputeCase.class}</dd></div>
        <div><dt className="font-medium">Deadline</dt><dd>{fmt(disputeCase.deadline)}</dd></div>
        <div><dt className="font-medium">Quorum</dt><dd>{disputeCase.quorumReached}/{disputeCase.quorumRequired}</dd></div>
        <div><dt className="font-medium">Deposit</dt><dd>{disputeCase.depositStroops} stroops</dd></div>
      </dl>

      {/* Summary */}
      <p className="text-sm text-gray-700">{disputeCase.summary}</p>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-200">
        {(["timeline", "evidence"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-3 py-1.5 text-sm capitalize ${tab === t ? "border-b-2 border-blue-600 font-medium text-blue-700" : "text-gray-500 hover:text-gray-700"}`}
          >
            {t}
          </button>
        ))}
      </div>

      {tab === "timeline" && (
        <EventTimeline events={disputeCase.events} />
      )}

      {tab === "evidence" && (
        <div className="space-y-3">
          <EvidencePanel evidence={disputeCase.evidence} />
          {!isClosed && (
            <AddEvidenceForm caseId={disputeCase.id} onSuccess={setDisputeCase} />
          )}
        </div>
      )}

      {/* Decision */}
      {disputeCase.decision && (
        <section>
          <h2 className="text-sm font-semibold text-gray-700 mb-1">Decision</h2>
          <DecisionPanel decision={disputeCase.decision} appealDeadline={disputeCase.appealDeadline} />
        </section>
      )}

      {/* Appeal */}
      {canAppeal && currentActorRole === "submitter" && (
        <section>
          <h2 className="text-sm font-semibold text-gray-700 mb-1">Appeal</h2>
          <AppealForm caseId={disputeCase.id} onSuccess={setDisputeCase} />
        </section>
      )}
    </div>
  );
}

export default DisputeWorkspace;
