/**
 * External anchoring and scheduled verification of the audit-log hash chain
 * (#1098). The chain head is written to the Stellar ledger as a ManageData
 * entry on a dedicated account: the entry can be overwritten, but the
 * operation that wrote it stays in ledger history, out of reach of anyone who
 * can only write to the database. See docs/AUDIT_LOG_ANCHORING.md.
 */

import * as StellarSdk from "@stellar/stellar-sdk";
import { config } from "../config.js";
import {
  getAllAuditLogsOrdered,
  insertAuditVerification,
  type AuditLogRow,
} from "./db.js";
import { verifyAuditChain, type AuditChainVerification } from "./audit.js";
import { log } from "./logger.js";
import { auditAnchorLastSuccess, auditChainValid } from "./metrics.js";

const DATA_NAME = "zkvote_audit_head";
/** u64 row id | u64 row timestamp (ms) | 32-byte row hash. ManageData caps at 64. */
const ANCHOR_BYTES = 48;
const HORIZON_PAGE = 200; // Horizon's maximum page size

export interface Anchor {
  id: number;
  rowTimeMs: number;
  hash: string;
}

export interface AnchorStore {
  /** Most recent anchors, newest first. */
  list(): Promise<Anchor[]>;
  publish(value: Buffer): Promise<void>;
}

export function encodeAnchor(
  row: Pick<AuditLogRow, "id" | "timestamp" | "hash">,
): Buffer {
  const value = Buffer.alloc(ANCHOR_BYTES);
  value.writeBigUInt64BE(BigInt(row.id), 0);
  value.writeBigUInt64BE(BigInt(Date.parse(row.timestamp)), 8);
  value.write(row.hash, 16, "hex");
  return value;
}

export function decodeAnchor(value: Buffer): Anchor | null {
  if (value.length !== ANCHOR_BYTES) return null;
  return {
    id: Number(value.readBigUInt64BE(0)),
    rowTimeMs: Number(value.readBigUInt64BE(8)),
    hash: value.subarray(16).toString("hex"),
  };
}

/**
 * Compare the database against previously published anchors. Returns the first
 * discrepancy, or null. O(rows + anchors) time, O(rows) space.
 *
 * `cutoffMs` is the archival horizon: a row older than it may legitimately
 * have left the table; a newer one may not.
 */
export function findAnchorMismatch(
  rows: AuditLogRow[],
  anchors: Anchor[],
  cutoffMs: number,
): { id: number; reason: string } | null {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const first = rows[0];

  for (const anchor of anchors) {
    const row = byId.get(anchor.id);
    if (row) {
      if (row.hash !== anchor.hash) {
        return { id: anchor.id, reason: "row hash differs from its anchor" };
      }
      continue;
    }
    const archivable =
      anchor.rowTimeMs < cutoffMs && (!first || anchor.id < first.id);
    if (!archivable) {
      return { id: anchor.id, reason: "anchored row is missing" };
    }
    if (
      first &&
      anchor.id === first.id - 1 &&
      first.prev_hash !== anchor.hash
    ) {
      return { id: first.id, reason: "first row does not follow its anchor" };
    }
  }
  return null;
}

export function horizonAnchorStore(
  horizonUrl: string,
  networkPassphrase: string,
  secretKey: string,
): AnchorStore {
  const server = new StellarSdk.Horizon.Server(horizonUrl);
  const keypair = StellarSdk.Keypair.fromSecret(secretKey);
  const account = keypair.publicKey();

  return {
    async list() {
      let page = await server
        .operations()
        .forAccount(account)
        .order("desc")
        .limit(HORIZON_PAGE)
        .call();

      // Stop at the first page holding anchors. Paging further only matters
      // if unrelated operations (payments sent to us) buried all of them.
      for (;;) {
        const anchors: Anchor[] = [];
        for (const op of page.records) {
          if (
            op.type !== "manage_data" ||
            op.source_account !== account ||
            op.name !== DATA_NAME
          ) {
            continue;
          }
          const anchor = decodeAnchor(Buffer.from(String(op.value), "base64"));
          if (anchor) anchors.push(anchor);
        }
        if (anchors.length > 0 || page.records.length < HORIZON_PAGE) {
          return anchors;
        }
        page = await page.next();
      }
    },

    async publish(value) {
      const tx = new StellarSdk.TransactionBuilder(
        await server.loadAccount(account),
        { fee: StellarSdk.BASE_FEE, networkPassphrase },
      )
        .addOperation(
          StellarSdk.Operation.manageData({ name: DATA_NAME, value }),
        )
        .setTimeout(60)
        .build();
      tx.sign(keypair);
      await server.submitTransaction(tx);
    },
  };
}

/**
 * Verify the chain, check it against the anchors, record the outcome and, only
 * if everything agrees, anchor the new head. Never anchoring on top of a
 * mismatch is what keeps a rewrite from being laundered by the next cycle.
 */
export async function runAuditAnchorCycle(
  store: AnchorStore | null,
  retentionDays: number = config.auditLogRetentionDays,
): Promise<AuditChainVerification> {
  // Anchors are read before rows so every anchor refers to a row we will see.
  let anchors: Anchor[] | null = null;
  if (store) {
    try {
      anchors = await store.list();
    } catch (err) {
      log("warn", "audit_anchor_unavailable", {
        error: (err as Error).message,
      });
    }
  }

  const rows = getAllAuditLogsOrdered();
  let result = verifyAuditChain(rows);
  if (result.valid && anchors) {
    const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const mismatch = findAnchorMismatch(rows, anchors, cutoffMs);
    if (mismatch) {
      result = {
        valid: false,
        checkedCount: rows.length,
        brokenAtId: mismatch.id,
        reason: mismatch.reason,
      };
    }
  }

  insertAuditVerification(result, anchors?.length ?? null);
  auditChainValid.set(result.valid ? 1 : 0);
  if (!result.valid) {
    log("error", "audit_chain_broken", { ...result });
    return result;
  }

  if (!store || !anchors) return result;
  const head = rows[rows.length - 1];
  try {
    if (head && head.hash !== anchors[0]?.hash) {
      await store.publish(encodeAnchor(head));
      log("info", "audit_chain_anchored", { id: head.id, hash: head.hash });
    }
    auditAnchorLastSuccess.set(Date.now() / 1000);
  } catch (err) {
    log("error", "audit_anchor_publish_failed", {
      error: (err as Error).message,
    });
  }
  return result;
}

/** The configured anchor store, or null when anchoring is not set up. */
export function configuredAnchorStore(): AnchorStore | null {
  return config.auditAnchorSecretKey
    ? horizonAnchorStore(
        config.horizonUrl,
        config.networkPassphrase,
        config.auditAnchorSecretKey,
      )
    : null;
}
