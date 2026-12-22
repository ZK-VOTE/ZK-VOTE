export type UnifiedHealthStatus = "healthy" | "degraded" | "offline" | "stale";

export interface StatusSignalInput {
  online: boolean;
  degradedHeader: boolean;
  healthEndpointOk: boolean;
  lastUpdatedMs: number;
  nowMs?: number;
  staleAfterMs?: number;
}

export interface UnifiedStatusSnapshot {
  status: UnifiedHealthStatus;
  canClaimVerified: boolean;
  lastUpdatedMs: number;
  reason: string;
}

export function deriveUnifiedStatus(
  input: StatusSignalInput,
): UnifiedStatusSnapshot {
  const nowMs = input.nowMs ?? Date.now();
  const staleAfterMs = input.staleAfterMs ?? 60_000;

  if (!input.online) {
    return {
      status: "offline",
      canClaimVerified: false,
      lastUpdatedMs: input.lastUpdatedMs,
      reason: "Client is offline",
    };
  }

  if (nowMs - input.lastUpdatedMs > staleAfterMs) {
    return {
      status: "stale",
      canClaimVerified: false,
      lastUpdatedMs: input.lastUpdatedMs,
      reason: "Status signal is stale",
    };
  }

  if (input.degradedHeader || !input.healthEndpointOk) {
    return {
      status: "degraded",
      canClaimVerified: false,
      lastUpdatedMs: input.lastUpdatedMs,
      reason: input.degradedHeader
        ? "Service degradation header active"
        : "Health endpoint reported unhealthy",
    };
  }

  return {
    status: "healthy",
    canClaimVerified: true,
    lastUpdatedMs: input.lastUpdatedMs,
    reason: "All signals healthy",
  };
}
