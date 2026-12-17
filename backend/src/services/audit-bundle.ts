/**
 * Election audit bundle export (#1092).
 *
 * Assembles the `zkvote-audit-bundle` v1 files (docs/audit-bundle-format.md)
 * from two sources: contract storage read over Soroban RPC (proposal, tally,
 * proof, verification key, nullifier accumulator) and indexed contract events,
 * including archived ones. The output depends only on those inputs and the
 * audit log, so the same state always yields the same bytes.
 *
 * Complexity: O((e + r) log e) time and O(e + r) space for e indexed events of
 * the DAO and r audit rows. Six ledger-entry reads.
 */

import crypto from "crypto";
import * as StellarSdk from "@stellar/stellar-sdk";
import { getArchiveIndex, readArchivedEvents } from "./archival.js";
import { getAllAuditLogsOrdered, getDb, type AuditLogRow } from "./db.js";

export class AuditBundleError extends Error {
  constructor(
    message: string,
    public readonly status: 404 | 409,
  ) {
    super(message);
    this.name = "AuditBundleError";
  }
}

/** Reads one persistent contract entry; null when it does not exist. */
export type ContractReader = (key: StellarSdk.xdr.ScVal) => Promise<StellarSdk.xdr.ScVal | null>;

export function rpcContractReader(server: StellarSdk.rpc.Server, contractId: string): ContractReader {
  return async (key) => {
    try {
      const entry = await server.getContractData(contractId, key, StellarSdk.rpc.Durability.Persistent);
      return entry.val.contractData().val();
    } catch (err) {
      if ((err as { code?: number }).code === 404) return null;
      throw err;
    }
  };
}

/** A `#[contracttype]` enum key: a vector of the variant symbol and its u64 fields. */
export function dataKey(variant: string, ...ids: number[]): StellarSdk.xdr.ScVal {
  return StellarSdk.xdr.ScVal.scvVec([
    StellarSdk.xdr.ScVal.scvSymbol(variant),
    ...ids.map((id) => StellarSdk.nativeToScVal(id, { type: "u64" })),
  ]);
}

/** Canonical JSON: sorted keys, no whitespace. Must match scripts/audit/verify-bundle.mjs. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(record[k])}`)
    .join(",")}}`;
}

const sha256Hex = (data: string): string => crypto.createHash("sha256").update(data).digest("hex");

/** Native contract values to JSON: BigInt to decimal string, bytes to hex. */
function toJson(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Uint8Array) return Buffer.from(value).toString("hex");
  if (Array.isArray(value)) return value.map(toJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJson(v)]));
  }
  return value ?? null;
}

interface IndexedEvent {
  id: number;
  type: string;
  data: Record<string, unknown>;
  ledger: number;
  txHash: string | null;
}

const MEMBERSHIP_EVENTS = new Set(["tree_init", "voter_registered", "voter_removed", "voter_reinstated"]);
const PROPOSAL_EVENTS = new Set(["proposal_created", "vote_cast", "proposal_closed", "proposal_archived"]);

/** Live and archived events of one DAO that belong to this election, in chain order. */
function electionEvents(daoId: number, proposalId: number): IndexedEvent[] {
  const byId = new Map<number, IndexedEvent>();
  const add = (row: any) => {
    const data = typeof row.data === "string" ? JSON.parse(row.data) : (row.data ?? {});
    const relevant =
      MEMBERSHIP_EVENTS.has(row.type) ||
      (PROPOSAL_EVENTS.has(row.type) && Number(data.proposalId) === proposalId);
    if (!relevant || row.ledger === null) return;
    byId.set(row.id, { id: row.id, type: row.type, data, ledger: row.ledger, txHash: row.tx_hash ?? null });
  };

  for (const archive of getArchiveIndex(daoId)) {
    readArchivedEvents(archive.archive_id).forEach(add);
  }
  const table = `events_${daoId}`;
  const db = getDb();
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
    db.prepare(`SELECT * FROM ${table}`).all().forEach(add);
  }
  return [...byId.values()].sort((a, b) => a.ledger - b.ledger || a.id - b.id);
}

/** Each event commits to the one before it, so removal or reordering is detectable. */
function chainEvents(events: IndexedEvent[]) {
  let prev = "0".repeat(64);
  const chained = events.map((e) => {
    // The vote choice is deliberately left out of the bundle.
    const { choice: _choice, ...payload } = e.data;
    const body = { ledger: e.ledger, txHash: e.txHash, type: e.type, payload };
    const hash = sha256Hex(prev + canonicalJson(body));
    const link = { ...body, prevHash: prev, hash };
    prev = hash;
    return link;
  });
  return {
    fromLedger: events[0]?.ledger ?? 0,
    toLedger: events.at(-1)?.ledger ?? 0,
    events: chained,
    headHash: prev,
  };
}

function auditSection(rows: AuditLogRow[]) {
  return {
    headHash: rows.at(-1)?.hash ?? "genesis",
    rows: rows.map((r) => ({
      timestamp: r.timestamp,
      action: r.action,
      endpoint: r.endpoint,
      authTokenId: r.auth_token_id,
      ipHash: r.ip_hash,
      requestId: r.request_id,
      params: r.params,
      statusCode: r.status_code,
      prevHash: r.prev_hash,
      hash: r.hash,
    })),
  };
}

export interface AuditBundle {
  /** File name to exact file content, including manifest.json. */
  files: Record<string, string>;
}

export async function buildAuditBundle(
  daoId: number,
  proposalId: number,
  read: ContractReader,
  source: { contractId: string; networkPassphrase: string },
): Promise<AuditBundle> {
  const readNative = async (variant: string, ...ids: number[]) => {
    const value = await read(dataKey(variant, ...ids));
    return value === null ? null : (toJson(StellarSdk.scValToNative(value)) as any);
  };

  const proposal = await readNative("Proposal", daoId, proposalId);
  if (!proposal) throw new AuditBundleError("Proposal not found on-chain", 404);
  const tally = await readNative("RecursiveTally", daoId, proposalId);
  const proof = await readNative("TallyProof", daoId, proposalId);
  if (!tally || !proof) {
    throw new AuditBundleError("Proposal is not completed: no verified tally on-chain", 409);
  }
  const vk = await readNative("TallyVk", daoId);
  if (!vk) throw new AuditBundleError("Tally verification key is not set for this DAO", 409);

  const events = electionEvents(daoId, proposalId);
  const votes = events.filter((e) => e.type === "vote_cast");
  if (String(votes.length) !== String(tally.num_votes)) {
    throw new AuditBundleError(
      `Indexed ${votes.length} votes but the tally counts ${tally.num_votes}; the indexer is incomplete`,
      409,
    );
  }

  const content: Record<string, unknown> = {
    "audit-head.json": auditSection(getAllAuditLogsOrdered()),
    "commitments.json": {
      entries: votes.map((v) => ({ nullifier: String(v.data.nullifier), ledger: v.ledger, txHash: v.txHash })),
    },
    "events.json": chainEvents(events),
    "membership-roots.json": {
      roots: events
        .filter((e) => e.data.new_root !== undefined || e.data.empty_root !== undefined)
        .map((e) => ({ ledger: e.ledger, root: String(e.data.new_root ?? e.data.empty_root) })),
    },
    "nullifiers.json": { nullifiers: votes.map((v) => String(v.data.nullifier)) },
    "proposal.json": { daoId, proposalId, ...source, onChain: proposal },
    "tally.json": {
      yes: String(tally.yes_votes),
      no: String(tally.no_votes),
      numVotes: String(tally.num_votes),
      finalNullifierAccumulator: String(tally.final_nullifier_acc),
      vk: { alpha: vk.alpha, beta: vk.beta, gamma: vk.gamma, delta: vk.delta, ic: vk.ic },
      proof: { a: proof.a, b: proof.b, c: proof.c },
    },
  };

  const files: Record<string, string> = {};
  const components: Record<string, string> = {};
  // Alphabetical order is part of the format: the bundle hash depends on it.
  for (const name of Object.keys(content).sort()) {
    files[name] = canonicalJson(content[name]);
    components[name] = sha256Hex(files[name]);
  }
  files["manifest.json"] = canonicalJson({
    format: "zkvote-audit-bundle",
    version: 1,
    daoId,
    proposalId,
    components,
    bundleSha256: sha256Hex(Object.keys(components).map((n) => components[n]).join("")),
    vkSha256: sha256Hex(canonicalJson((content["tally.json"] as { vk: unknown }).vk)),
  });
  return { files };
}
