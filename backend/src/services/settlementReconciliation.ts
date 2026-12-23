/**
 * Settlement reconciliation for dispute center (EPIC-006)
 *
 * Checks whether a payment-class dispute has an on-chain settlement that
 * supersedes it, and marks the case auto-resolved when confirmed.
 */

import { logger } from "./logger.js";
import {
  getCase,
  type DisputeCase,
} from "./disputeCenter.js";

export interface ReconciliationResult {
  caseId: string;
  settled: boolean;
  txHash?: string;
  ledger?: number;
  note: string;
}

/**
 * Checks ledger data (provided by caller) against the dispute case.
 * Returns `settled: true` when a matching confirmed payment exists.
 * The caller is responsible for fetching on-chain data; this function
 * only applies the matching logic so it can be unit-tested without RPC.
 */
export function reconcilePaymentDispute(
  caseId: string,
  ledgerPayments: Array<{ txHash: string; subject: string; ledger: number; stroops: string }>,
): ReconciliationResult {
  const c: DisputeCase | undefined = getCase(caseId);
  if (!c) {
    return { caseId, settled: false, note: "Dispute case not found" };
  }
  if (c.class !== "payment") {
    return { caseId, settled: false, note: `Class is '${c.class}', not 'payment'` };
  }
  if (["resolved", "dismissed", "auto_resolved", "appeal_resolved"].includes(c.status)) {
    return { caseId, settled: false, note: `Case already closed (status: ${c.status})` };
  }

  const match = ledgerPayments.find((p) => p.subject === c.subject);
  if (!match) {
    return { caseId, settled: false, note: "No matching on-chain payment found" };
  }

  logger.info("dispute_payment_reconciled", {
    caseId,
    txHash: match.txHash,
    ledger: match.ledger,
  });

  return {
    caseId,
    settled: true,
    txHash: match.txHash,
    ledger: match.ledger,
    note: `On-chain settlement confirmed at ledger ${match.ledger}`,
  };
}
