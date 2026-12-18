import { deriveUnifiedStatus } from "../unifiedStatusModel";

describe("deriveUnifiedStatus", () => {
  it("treats conflicting signals, stale timestamps, and offline mode honestly", () => {
    const now = 1_000_000;

    expect(
      deriveUnifiedStatus({
        online: false,
        degradedHeader: false,
        healthEndpointOk: true,
        lastUpdatedMs: now,
        nowMs: now,
      }),
    ).toMatchObject({ status: "offline", canClaimVerified: false });

    expect(
      deriveUnifiedStatus({
        online: true,
        degradedHeader: true,
        healthEndpointOk: true,
        lastUpdatedMs: now,
        nowMs: now,
      }),
    ).toMatchObject({ status: "degraded", canClaimVerified: false });

    expect(
      deriveUnifiedStatus({
        online: true,
        degradedHeader: false,
        healthEndpointOk: true,
        lastUpdatedMs: now - 120_000,
        nowMs: now,
        staleAfterMs: 60_000,
      }),
    ).toMatchObject({ status: "stale", canClaimVerified: false });
  });
});
