/**
 * Claim Routes — Vote-to-Earn Anonymous Rewards
 *
 * Thin rewards crate flow: only voters (is_nullifier_used) can claim once via claim-nullifier.
 * Relayer provides anonymity; contract enforces double-claim via claim-nullifier storage.
 */
import { Router } from "express";
import type { StellarContext } from "../services/interfaces.js";
/**
 * Wire the injected Stellar surface and return the claim router. Called once
 * from the boot path (routes phase) before the router is mounted; keeps the
 * route module free of global stellar.js imports while preserving every
 * endpoint's behaviour.
 */
export declare function initClaimRoutes(context: StellarContext): Router;
declare const router: import("express-serve-static-core").Router;
export default router;
//# sourceMappingURL=claim.d.ts.map