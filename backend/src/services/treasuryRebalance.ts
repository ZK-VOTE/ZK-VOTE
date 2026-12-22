/**
 * Policy-Driven Treasury Rebalancing Service with Oracle Guards (Issue #1059).
 */

import { LedgerService } from "./ledger.js";
import { log } from "./logger.js";

export interface RebalancePolicy {
  version: number;
  approvedByGovernance: boolean;
  killSwitchActive: boolean;
  allowedAssets: string[];
  targetWeightsBps: Record<string, number>;
  toleranceBps: number;
  maxTradeStroops: bigint;
  maxSlippageBps: number;
  maxQuoteAgeMs: number;
  maxDepegBps: number;
  minLiquidityStroops: bigint;
}

export interface OracleQuote {
  asset: string;
  priceUsd: number;
  referencePriceUsd: number;
  updatedAtMs: number;
  availableLiquidityStroops: bigint;
  venueHealthy: boolean;
}

export interface OraclePriceFeed {
  getQuote(asset: string): Promise<OracleQuote>;
}

export type RebalancePlanStatus =
  | "pending"
  | "executed"
  | "partial_fill_parked"
  | "cancelled_guard"
  | "paused_reconciliation_mismatch";

export interface RebalancePlan {
  id: string;
  policyVersion: number;
  fromAsset: string;
  toAsset: string;
  targetAmountStroops: bigint;
  filledAmountStroops: bigint;
  feeStroops: bigint;
  slippageStroops: bigint;
  dustStroops: bigint;
  status: RebalancePlanStatus;
  guardReason?: string;
}

export interface GuardResult {
  ok: boolean;
  reason?: string;
}

export function evaluateOracleGuards(
  quote: OracleQuote,
  policy: RebalancePolicy,
  nowMs = Date.now(),
): GuardResult {
  if (!quote.venueHealthy) {
    return { ok: false, reason: `Venue unhealthy for ${quote.asset}` };
  }
  if (nowMs - quote.updatedAtMs > policy.maxQuoteAgeMs) {
    return { ok: false, reason: `Stale oracle quote for ${quote.asset}` };
  }
  if (quote.referencePriceUsd > 0) {
    const devBps =
      Math.abs(quote.priceUsd - quote.referencePriceUsd) * 10_000 / quote.referencePriceUsd;
    if (devBps > policy.maxDepegBps) {
      return { ok: false, reason: `Depeg/deviation guard triggered for ${quote.asset}` };
    }
  }
  if (quote.availableLiquidityStroops < policy.minLiquidityStroops) {
    return { ok: false, reason: `Insufficient liquidity for ${quote.asset}` };
  }
  return { ok: true };
}

export class TreasuryRebalanceService {
  private plansPaused = false;

  constructor(
    private readonly ledger: LedgerService,
    private readonly oracle: OraclePriceFeed,
  ) {}

  isPaused(): boolean {
    return this.plansPaused;
  }

  createPlan(
    id: string,
    policy: RebalancePolicy,
    fromAsset: string,
    toAsset: string,
    amountStroops: bigint,
  ): RebalancePlan {
    if (!policy.approvedByGovernance) {
      throw new Error("Rebalancing disabled: policy is not governance-approved");
    }
    if (policy.killSwitchActive || this.plansPaused) {
      throw new Error("Rebalancing paused by kill switch or reconciliation guard");
    }
    if (!policy.allowedAssets.includes(fromAsset) || !policy.allowedAssets.includes(toAsset)) {
      throw new Error("Asset not permitted by rebalance policy");
    }
    if (amountStroops <= 0n || amountStroops > policy.maxTradeStroops) {
      throw new Error("Trade size violates rebalance policy limits");
    }
    return {
      id,
      policyVersion: policy.version,
      fromAsset,
      toAsset,
      targetAmountStroops: amountStroops,
      filledAmountStroops: 0n,
      feeStroops: 0n,
      slippageStroops: 0n,
      dustStroops: 0n,
      status: "pending",
    };
  }

  async executePlan(
    plan: RebalancePlan,
    policy: RebalancePolicy,
    fill: { filledStroops: bigint; feeStroops: bigint; slippageStroops: bigint; dustStroops: bigint },
    nowMs = Date.now(),
  ): Promise<RebalancePlan> {
    if (!policy.approvedByGovernance || policy.killSwitchActive || this.plansPaused) {
      return { ...plan, status: "cancelled_guard", guardReason: "Policy disabled or paused" };
    }

    const fromQuote = await this.oracle.getQuote(plan.fromAsset);
    const toQuote = await this.oracle.getQuote(plan.toAsset);
    for (const q of [fromQuote, toQuote]) {
      const guard = evaluateOracleGuards(q, policy, nowMs);
      if (!guard.ok) {
        log.warn("Treasury rebalance cancelled by oracle guard", { planId: plan.id, reason: guard.reason });
        return { ...plan, status: "cancelled_guard", guardReason: guard.reason };
      }
    }

    const totalOut = fill.filledStroops + fill.feeStroops + fill.slippageStroops + fill.dustStroops;
    if (fill.filledStroops < plan.targetAmountStroops) {
      return {
        ...plan,
        filledAmountStroops: fill.filledStroops,
        feeStroops: fill.feeStroops,
        slippageStroops: fill.slippageStroops,
        dustStroops: fill.dustStroops,
        status: "partial_fill_parked",
      };
    }

    await this.ledger.postEntry({
      description: `Treasury rebalance ${plan.id} (${plan.fromAsset} -> ${plan.toAsset})`,
      referenceType: "swap",
      referenceId: plan.id,
      lines: [
        { accountCode: "TREASURY_DEST", debitStroops: fill.filledStroops, assetCode: plan.toAsset },
        { accountCode: "TREASURY_FEES", debitStroops: fill.feeStroops, assetCode: plan.fromAsset },
        { accountCode: "TREASURY_SLIPPAGE", debitStroops: fill.slippageStroops, assetCode: plan.fromAsset },
        { accountCode: "TREASURY_DUST", debitStroops: fill.dustStroops, assetCode: plan.fromAsset },
        { accountCode: "TREASURY_SOURCE", creditStroops: totalOut, assetCode: plan.fromAsset },
      ],
    });

    return {
      ...plan,
      filledAmountStroops: fill.filledStroops,
      feeStroops: fill.feeStroops,
      slippageStroops: fill.slippageStroops,
      dustStroops: fill.dustStroops,
      status: "executed",
    };
  }

  reconcilePlan(plan: RebalancePlan, observedOnChainStroops: bigint): RebalancePlan {
    if (observedOnChainStroops !== plan.filledAmountStroops) {
      this.plansPaused = true;
      log.error("Treasury rebalance reconciliation mismatch; pausing further plans", {
        planId: plan.id,
        expected: plan.filledAmountStroops.toString(),
        observed: observedOnChainStroops.toString(),
      });
      return { ...plan, status: "paused_reconciliation_mismatch" };
    }
    return plan;
  }
}
