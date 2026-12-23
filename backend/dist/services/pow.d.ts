import type { Database as DatabaseType } from "better-sqlite3";
/**
 * Register the shared database. Must be called during application boot before
 * any challenge is generated or verified — the in-process Map is gone (#918).
 */
export declare function setPowDatabase(db: DatabaseType): void;
export interface PowChallenge {
    serverId: string;
    commitment: string;
    difficulty: number;
    createdAt: number;
    expiresAt: number;
    consumed: boolean;
}
export interface PowConfig {
    difficulty: number;
    challengeTtlMs: number;
}
/**
 * Generate a new challenge bound to `commitment` and store it in the shared DB
 * so any replica can verify it (#918 acceptance criterion 1).
 */
export declare function generateChallenge(commitment: string, config: PowConfig): PowChallenge;
/**
 * Verify a challenge response.  The consumed flag is toggled atomically in a
 * single UPDATE so two concurrent replicas cannot both succeed on the same
 * challenge (#918 acceptance criterion 1 — consume exactly once).
 */
export declare function verifyChallenge(serverId: string, commitment: string, workNonce: string, config: PowConfig): {
    valid: boolean;
    reason?: string;
};
/**
 * Delete all expired and consumed challenges.  Safe to call from any replica;
 * idempotent.
 */
export declare function cleanupExpiredChallenges(): number;
/** For health checks / tests. */
export declare function getChallengeCount(): number;
//# sourceMappingURL=pow.d.ts.map