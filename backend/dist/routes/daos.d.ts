/**
 * DAO Routes
 *
 * Handles DAO listing, retrieval, and sync operations.
 *
 * Note on tenant scoping (#509): DAO/proposal/vote reads here are
 * intentionally NOT filtered by tenant_id. DAOs are on-chain, permissionless
 * entities synced from the Soroban contract (see services/sync.ts) and are
 * public by design, the same way any blockchain explorer is. tenant_id
 * scoping in this backend applies to each API client's own private
 * resources instead (payments, webhooks, abuse-detection records, prover
 * jobs — see services/abuseDetection.ts, services/webhook.ts), keyed off
 * req.authClientId, not to the shared public DAO/voting data surfaced here.
 */
declare const router: import("express-serve-static-core").Router;
export default router;
//# sourceMappingURL=daos.d.ts.map