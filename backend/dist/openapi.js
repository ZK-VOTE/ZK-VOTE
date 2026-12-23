// @ts-nocheck
/**
 * OpenAPI 3.1 Specification for ZKVote Backend (Task #339)
 *
 * Builds the API's OpenAPI document from the same Zod schemas used to
 * validate requests at runtime (validation/schemas.ts and a couple of
 * route-local schemas), plus a compact per-endpoint metadata table below.
 * That table is also the source `scripts/generate-openapi.ts` uses to check
 * API.md doesn't drift from the implemented routes — see that script for how
 * the two stay in sync.
 *
 * This is the single spec source: the committed backend/openapi.json artifact,
 * GET /openapi.json and the Swagger UI at GET /api-docs all come from
 * `buildOpenApiDocument()`.
 */
import { OpenAPIRegistry, OpenApiGeneratorV31, extendZodWithOpenApi, } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import { voteSchema, anonymousCommentSchema, editCommentSchema, deleteCommentSchema, flagCommentSchema, manualEventSchema, notifyEventSchema, bridgeVoteSchema, payRequestSchema, payBatchRequestSchema, swapSubmitRequestSchema, paymentAssetSchema, paymentAmountSchema, } from "./validation/schemas.js";
extendZodWithOpenApi(z);
// ============================================
// SHARED RESPONSE / PARAM SCHEMAS
// ============================================
export const errorResponseSchema = z
    .object({ error: z.string().openapi({ example: "Unauthorized" }) })
    .openapi("ErrorResponse");
export const successResponseSchema = z
    .object({
    success: z.boolean().openapi({ example: true }),
    txHash: z.string().optional().openapi({ example: "a1b2c3...64hex" }),
})
    .openapi("SuccessResponse");
/**
 * A handful of read-endpoint response shapes, reused both to build the spec
 * and (in test/openapi-validation.test.js) to validate live responses
 * against it — the same pattern the issue's `zod-to-openapi` suggestion is
 * about, applied to responses instead of just requests.
 */
export const readyResponseSchema = z
    .object({ status: z.string().openapi({ example: "ready" }) })
    .passthrough()
    .openapi("ReadyResponse");
export const healthResponseSchema = z
    .object({ status: z.string().openapi({ example: "ok" }) })
    .passthrough()
    .openapi("HealthResponse");
export const configResponseSchema = z
    .object({
    networkPassphrase: z.string(),
    rpcUrl: z.string(),
    ipfsEnabled: z.boolean(),
})
    .passthrough()
    .openapi("ConfigResponse");
export const paginatedResponseSchema = z
    .object({
    data: z.array(z.record(z.unknown())),
    pagination: z.object({
        cursor: z.string().nullable().optional(),
        hasMore: z.boolean(),
        total: z.number(),
    }),
})
    .openapi("PaginatedResponse");
export const daosListResponseSchema = z
    .object({
    data: z.array(z.record(z.unknown())),
    pagination: z.object({
        cursor: z.string().nullable().optional(),
        hasMore: z.boolean(),
        total: z.number(),
    }),
    lastSync: z.string().nullable(),
    cached: z.boolean(),
})
    .openapi("DaosListResponse");
export const txStatusResponseSchema = z
    .object({
    hash: z.string(),
    state: z.enum([
        "PENDING",
        "CONFIRMED",
        "FAILED",
        "EXPIRED",
        "UNKNOWN",
    ]),
    status: z.string().optional(),
    attempts: z.number(),
    elapsedMs: z.number(),
    error: z.string().optional(),
    enqueuedAt: z.string().optional(),
    confirmedAt: z.string().nullable().optional(),
})
    .openapi("TxStatusResponse");
/** Path params are always strings on the wire, regardless of server-side coercion. */
function idParam(example, description) {
    return z.string().openapi({ example, description });
}
// The circuits route params are defined inline here (route-local, not part of
// validation/schemas.ts).
const circuitParamsSchema = z.object({
    dao: z.string().openapi({ example: "0", description: "DAO identifier" }),
    type: z
        .enum(["vote", "comment"])
        .openapi({ example: "vote", description: "Circuit type" }),
});
export const ENDPOINTS = [
    // ---- Health ----
    {
        method: "get",
        path: "/health",
        tag: "Health",
        summary: "Basic health check and RPC pool status",
        auth: false,
        rateLimit: null,
        responseExample: {
            status: "ok",
            rpc: { ok: true, pool: {} },
            db: { totalEvents: 0, daoCount: 0, lastLedger: 0 },
        },
        responseSchema: healthResponseSchema,
    },
    {
        method: "get",
        path: "/ready",
        tag: "Health",
        summary: "Readiness check (verifies RPC connectivity)",
        auth: false,
        rateLimit: null,
        responseExample: { status: "ready" },
        responseSchema: readyResponseSchema,
        errorStatuses: [503],
    },
    {
        method: "get",
        path: "/config",
        tag: "Health",
        summary: "Public configuration for frontend clients",
        auth: false,
        rateLimit: null,
        responseExample: {
            votingContract: "C...",
            networkPassphrase: "Test SDF Network ; September 2015",
            ipfsEnabled: true,
        },
        responseSchema: configResponseSchema,
    },
    {
        method: "get",
        path: "/db/stats",
        tag: "Health",
        summary: "Database diagnostics (full detail requires auth)",
        auth: true,
        rateLimit: null,
        responseExample: { queries: {}, tables: [], cache: {} },
    },
    // ---- Transactions ----
    {
        method: "get",
        path: "/tx/:hash",
        tag: "Transactions",
        summary: "Confirmation status for a transaction hash (polling fallback)",
        auth: false,
        rateLimit: "queryLimiter",
        params: { hash: idParam("a1b2c3...64hex", "Transaction hash") },
        responseExample: {
            hash: "a1b2c3...64hex",
            state: "PENDING",
            status: "NOT_FOUND",
            attempts: 1,
            elapsedMs: 2500,
        },
        responseSchema: txStatusResponseSchema,
        errorStatuses: [400],
    },
    {
        method: "get",
        path: "/tx/stats",
        tag: "Transactions",
        summary: "Confirmation queue and WebSocket hub diagnostics",
        auth: false,
        rateLimit: "queryLimiter",
        responseExample: {
            queue: { running: true, pending: 3, cached: 5 },
            websocket: { attached: true, connectedClients: 2, path: "/ws/confirmations", enabled: true },
        },
    },
    // ---- Voting ----
    {
        method: "post",
        path: "/vote",
        tag: "Voting",
        summary: "Submit an anonymous vote with a ZK proof",
        auth: true,
        rateLimit: "voteLimiter",
        body: voteSchema,
        responseExample: {
            success: true,
            txHash: "a1b2c3...64hex",
            status: "SUCCESS",
        },
        responseSchema: successResponseSchema,
        errorStatuses: [400, 401, 429, 500, 503, 504],
    },
    {
        method: "get",
        path: "/proposal/:daoId/:proposalId",
        tag: "Voting",
        summary: "Get proposal vote tallies",
        auth: false,
        rateLimit: "queryLimiter",
        params: {
            daoId: idParam("0", "DAO identifier"),
            proposalId: idParam("1", "Proposal identifier"),
        },
        responseExample: { daoId: 0, proposalId: 1, yesVotes: 12, noVotes: 3 },
    },
    {
        method: "get",
        path: "/root/:daoId",
        tag: "Voting",
        summary: "Get the current membership merkle root for a DAO",
        auth: false,
        rateLimit: "queryLimiter",
        params: { daoId: idParam("0", "DAO identifier") },
        responseExample: { daoId: 0, root: "0x..." },
    },
    // ---- Comments ----
    {
        method: "post",
        path: "/comment/anonymous",
        tag: "Comments",
        summary: "Submit an anonymous comment with a ZK proof",
        auth: true,
        rateLimit: "commentLimiter",
        body: anonymousCommentSchema,
        responseExample: { success: true, commentId: 42, txHash: "a1b2c3...64hex" },
        responseSchema: successResponseSchema,
        errorStatuses: [400, 401, 429, 500, 503, 504],
    },
    {
        method: "get",
        path: "/comment/challenge/:commitment",
        tag: "Comments",
        summary: "Get a proof-of-work challenge for a commitment (anti-spam)",
        auth: false,
        rateLimit: "queryLimiter",
        params: { commitment: idParam("0x1234...64hex", "Commitment hash") },
        responseExample: {
            serverId: "abc123",
            difficulty: 20,
            expiresAt: 1785200000000,
        },
    },
    {
        method: "get",
        path: "/comments/:daoId/:proposalId/nonce",
        tag: "Comments",
        summary: "Get the next comment nonce for a commitment",
        auth: false,
        rateLimit: "queryLimiter",
        params: {
            daoId: idParam("0", "DAO identifier"),
            proposalId: idParam("1", "Proposal identifier"),
        },
        responseExample: { nonce: 0 },
    },
    {
        method: "get",
        path: "/comments/:daoId/:proposalId",
        tag: "Comments",
        summary: "List comments for a proposal (paginated)",
        auth: false,
        rateLimit: "queryLimiter",
        params: {
            daoId: idParam("0", "DAO identifier"),
            proposalId: idParam("1", "Proposal identifier"),
        },
        query: {
            limit: z.number().int().min(1).max(500).optional().openapi({ example: 100 }),
            cursor: z.string().optional().openapi({ example: "eyJpIjoxMjN9" }),
        },
        responseExample: {
            data: [],
            pagination: { cursor: undefined, hasMore: false, total: 0 },
        },
        responseSchema: paginatedResponseSchema,
    },
    {
        method: "get",
        path: "/comment/:daoId/:proposalId/:commentId",
        tag: "Comments",
        summary: "Get a single comment",
        auth: false,
        rateLimit: "queryLimiter",
        params: {
            daoId: idParam("0", "DAO identifier"),
            proposalId: idParam("1", "Proposal identifier"),
            commentId: idParam("42", "Comment identifier"),
        },
        responseExample: {
            id: 42,
            daoId: 0,
            proposalId: 1,
            contentCid: "bafy...",
            isAnonymous: true,
        },
        errorStatuses: [404],
    },
    {
        method: "post",
        path: "/comment/edit",
        tag: "Comments",
        summary: "Edit a public (non-anonymous) comment",
        auth: true,
        rateLimit: "commentLimiter",
        body: editCommentSchema,
        responseExample: { success: true, txHash: "a1b2c3...64hex" },
        responseSchema: successResponseSchema,
        errorStatuses: [400, 401, 403, 500, 503],
    },
    {
        method: "post",
        path: "/comment/delete",
        tag: "Comments",
        summary: "Delete a public (non-anonymous) comment",
        auth: true,
        rateLimit: "commentLimiter",
        body: deleteCommentSchema,
        responseExample: { success: true, txHash: "a1b2c3...64hex" },
        responseSchema: successResponseSchema,
        errorStatuses: [400, 401, 403, 500, 503],
    },
    {
        method: "post",
        path: "/comment/flag",
        tag: "Comments",
        summary: "Flag a comment as spam (anti-spam, auto-hide at threshold)",
        auth: true,
        rateLimit: "commentLimiter",
        body: flagCommentSchema,
        responseExample: {
            success: true,
            hidden: false,
            flagCount: 1,
            threshold: 3,
        },
        errorStatuses: [400, 401, 500],
    },
    // ---- DAOs ----
    {
        method: "get",
        path: "/daos",
        tag: "DAOs",
        summary: "List cached DAOs with pagination, optionally including user membership role",
        auth: false,
        rateLimit: "queryLimiter",
        query: {
            user: z.string().optional().openapi({ example: "GABCDEF...", description: "Stellar address" }),
            limit: z.number().int().min(1).max(500).optional().openapi({ example: 100 }),
            cursor: z.string().optional().openapi({ example: "100" }),
        },
        responseExample: {
            data: [],
            pagination: { cursor: undefined, hasMore: false, total: 0 },
            lastSync: null,
            cached: true,
        },
        responseSchema: daosListResponseSchema,
    },
    {
        method: "get",
        path: "/dao/:daoId",
        tag: "DAOs",
        summary: "Get a single cached DAO",
        auth: false,
        rateLimit: "queryLimiter",
        params: { daoId: idParam("0", "DAO identifier") },
        responseExample: {
            dao: { id: 0, name: "Example DAO", creator: "GABCDEF..." },
            cached: true,
        },
        errorStatuses: [404],
    },
    {
        method: "post",
        path: "/daos/sync",
        tag: "DAOs",
        summary: "Trigger a manual DAO sync from the on-chain registry",
        auth: true,
        rateLimit: null,
        responseExample: { success: true, synced: 5 },
        errorStatuses: [401, 500],
    },
    // ---- IPFS ----
    {
        method: "get",
        path: "/ipfs/health",
        tag: "IPFS",
        summary: "IPFS pinning service health",
        auth: false,
        rateLimit: "queryLimiter",
        responseExample: { enabled: true, ok: true },
    },
    {
        method: "post",
        path: "/ipfs/image",
        tag: "IPFS",
        summary: 'Upload an image to IPFS (multipart/form-data, field "image")',
        auth: true,
        rateLimit: "ipfsUploadLimiter",
        responseExample: {
            cid: "bafybei...",
            size: 10240,
            filename: "photo.png",
            mimeType: "image/png",
        },
        errorStatuses: [400, 401, 429, 500, 503],
    },
    {
        method: "post",
        path: "/ipfs/metadata",
        tag: "IPFS",
        summary: "Upload proposal/comment metadata JSON to IPFS",
        auth: true,
        rateLimit: "ipfsUploadLimiter",
        responseExample: { cid: "bafybei...", size: 512 },
        errorStatuses: [400, 401, 429, 500, 503],
    },
    {
        method: "get",
        path: "/ipfs/:cid",
        tag: "IPFS",
        summary: "Retrieve JSON content pinned to IPFS",
        auth: false,
        rateLimit: "ipfsReadLimiter",
        params: { cid: idParam("bafybei...", "IPFS CID") },
        responseExample: { version: 1, body: "..." },
        errorStatuses: [404],
    },
    {
        method: "get",
        path: "/ipfs/image/:cid",
        tag: "IPFS",
        summary: "Retrieve an image pinned to IPFS",
        auth: false,
        rateLimit: "ipfsReadLimiter",
        params: { cid: idParam("bafybei...", "IPFS CID") },
        responseExample: "(binary image data)",
        errorStatuses: [404],
    },
    // ---- Events ----
    {
        method: "get",
        path: "/events/archived",
        tag: "Events",
        summary: "List historical event archives",
        auth: false,
        rateLimit: "queryLimiter",
        query: { daoId: z.string().optional().openapi({ example: "0" }) },
        responseExample: { archives: [], total: 0 },
    },
    {
        method: "get",
        path: "/events/archived/:archiveId",
        tag: "Events",
        summary: "Retrieve historical archived events",
        auth: false,
        rateLimit: "queryLimiter",
        params: {
            archiveId: idParam("archive_dao_0_1785200000000", "Archive identifier"),
        },
        responseExample: {
            archiveId: "archive_dao_0_1785200000000",
            events: [],
            total: 0,
        },
    },
    {
        method: "get",
        path: "/events/:daoId",
        tag: "Events",
        summary: "Get events for a DAO with cursor-based pagination",
        auth: false,
        rateLimit: "queryLimiter",
        params: { daoId: idParam("0", "DAO identifier") },
        query: {
            limit: z.number().int().min(1).max(500).optional().openapi({ example: 100 }),
            cursor: z.string().optional().openapi({ example: "eyJpIjoxMjN9" }),
            types: z.string().optional().openapi({ example: "vote_cast,proposal_created" }),
            orderBy: z.enum(['id', 'timestamp', 'ledger', 'type', 'verified', 'created_at']).optional().openapi({ example: "timestamp" }),
            orderDirection: z.enum(['ASC', 'DESC']).optional().openapi({ example: "DESC" }),
            cursorField: z.enum(['id', 'ledger', 'timestamp']).optional().openapi({ example: "id" }),
        },
        responseExample: {
            data: [],
            pagination: { cursor: undefined, hasMore: false, total: 0 },
        },
        responseSchema: paginatedResponseSchema,
    },
    {
        method: "get",
        path: "/indexer/status",
        tag: "Events",
        summary: "Event indexer status",
        auth: false,
        rateLimit: "queryLimiter",
        responseExample: { running: true, lastLedger: 0 },
    },
    {
        method: "get",
        path: "/indexer/daos",
        tag: "Events",
        summary: "List all indexed DAOs with event counts",
        auth: false,
        rateLimit: "queryLimiter",
        responseExample: { daos: [] },
    },
    {
        method: "post",
        path: "/events",
        tag: "Events",
        summary: "Manually insert an event (admin only)",
        auth: true,
        rateLimit: null,
        body: manualEventSchema,
        responseExample: { success: true },
        errorStatuses: [400, 401, 500],
    },
    {
        method: "post",
        path: "/events/notify",
        tag: "Events",
        summary: "Frontend notification of an unverified on-chain event",
        auth: true,
        rateLimit: "queryLimiter",
        body: notifyEventSchema,
        responseExample: {
            success: true,
            message: "Event queued for verification",
        },
        errorStatuses: [400, 401, 429, 500],
    },
    // ---- Bridge ----
    {
        method: "post",
        path: "/bridge/vote",
        tag: "Bridge",
        summary: "Submit a cross-chain (EVM -> Soroban) vote",
        auth: true,
        rateLimit: "voteLimiter",
        body: bridgeVoteSchema,
        responseExample: { success: true, txHash: "a1b2c3...64hex" },
        responseSchema: successResponseSchema,
        errorStatuses: [400, 401, 429, 500],
    },
    {
        method: "get",
        path: "/bridge/nullifier/:daoId/:proposalId/:nullifier",
        tag: "Bridge",
        summary: "Check whether a nullifier has already been used",
        auth: false,
        rateLimit: "queryLimiter",
        params: {
            daoId: idParam("0", "DAO identifier"),
            proposalId: idParam("1", "Proposal identifier"),
            nullifier: idParam("0x1234...", "Nullifier hash"),
        },
        responseExample: {
            daoId: 0,
            proposalId: 1,
            nullifier: "0x1234...",
            used: false,
        },
        errorStatuses: [404, 500],
    },
    {
        method: "post",
        path: "/bridge/relay",
        tag: "Bridge",
        summary: "Manually trigger cross-chain event relay (admin only)",
        auth: true,
        rateLimit: null,
        responseExample: { success: true },
        errorStatuses: [401, 500],
    },
    // ---- Payments (#597: POST /pay/batch existed in routes/pay.ts but had no
    // spec entry, so generated clients 404'd on the stale document) ----
    {
        method: "post",
        path: "/pay",
        tag: "Payments",
        summary: "Send a single XLM/USDC/EURC payment via the relayer",
        auth: true,
        rateLimit: "queryLimiter",
        body: payRequestSchema,
        responseExample: { hash: "a1b2c3...64hex" },
        errorStatuses: [400, 401, 429, 500],
    },
    {
        method: "post",
        path: "/pay/batch",
        tag: "Payments",
        summary: "Send up to 100 payment ops in one transaction (withSequenceLock)",
        auth: true,
        rateLimit: "queryLimiter",
        body: payBatchRequestSchema,
        responseExample: { hash: "a1b2c3...64hex", ops: 3 },
        errorStatuses: [400, 401, 429, 500],
    },
    // ---- Swap (#597) ----
    {
        method: "get",
        path: "/swap/quote",
        tag: "Swap",
        summary: "Quote XLM<->USDC/EURC via Horizon strict-send (Soroswap fallback)",
        auth: false,
        rateLimit: "queryLimiter",
        query: {
            from: paymentAssetSchema,
            to: paymentAssetSchema,
            amount: paymentAmountSchema,
        },
        responseExample: { destAmount: "9.8000000", path: [] },
        errorStatuses: [400],
    },
    {
        method: "post",
        path: "/swap/submit",
        tag: "Swap",
        summary: "Execute a path-payment swap via the relayer",
        auth: true,
        rateLimit: "queryLimiter",
        body: swapSubmitRequestSchema,
        responseExample: { hash: "a1b2c3...64hex" },
        errorStatuses: [400, 401, 429, 500],
    },
    // ---- Circuits ----
    {
        method: "get",
        path: "/circuits/:dao/:type/status",
        tag: "Circuits",
        summary: "Get the active/available ZK circuit versions for a DAO",
        auth: false,
        rateLimit: "queryLimiter",
        params: circuitParamsSchema.shape,
        responseExample: {
            daoId: 0,
            circuitType: "Vote",
            currentCircuit: "vote_v1",
            availableCircuits: [],
        },
    },
    // ---- Randomness ----
    {
        method: "post",
        path: "/randomness/seed",
        tag: "Randomness",
        summary: "Seed the VDF computation for a DAO/proposal set (admin action)",
        auth: true,
        rateLimit: null,
        responseExample: { success: true, nonce: "deadbeef..." },
        errorStatuses: [400, 401, 500],
    },
    {
        method: "post",
        path: "/randomness/contribute",
        tag: "Randomness",
        summary: "Submit a 32-byte random share from an independent authority",
        auth: true,
        rateLimit: null,
        responseExample: { success: true, received: 1, requiredShares: 3 },
        errorStatuses: [400, 401, 500],
    },
    {
        method: "post",
        path: "/randomness/finalize",
        tag: "Randomness",
        summary: "Finalize the ordering once required shares are received",
        auth: true,
        rateLimit: null,
        responseExample: { success: true, finalizedAt: 1722300000000 },
        errorStatuses: [400, 401, 500],
    },
    {
        method: "get",
        path: "/randomness/ordering/:daoId",
        tag: "Randomness",
        summary: "Get the finalized ordering for a DAO with verification data",
        auth: false,
        rateLimit: "queryLimiter",
        params: { daoId: idParam("0", "DAO identifier") },
        responseExample: {
            daoId: 0,
            finalizedAt: 1722300000000,
            ordering: [],
        },
        errorStatuses: [404, 500],
    },
    {
        method: "get",
        path: "/randomness/verify/:daoId",
        tag: "Randomness",
        summary: "Verify a finalized ordering without re-running the VDF",
        auth: false,
        rateLimit: "queryLimiter",
        params: { daoId: idParam("0", "DAO identifier") },
        responseExample: {
            daoId: 0,
            valid: true,
            checks: { vdfOutputValid: true, replayNonceValid: true },
        },
        errorStatuses: [404, 500],
    },
    // ---- Admin ----
    {
        method: "get",
        path: "/admin/audit-log",
        tag: "Admin",
        summary: "Paginated, hash-chain-verifiable audit log review (admin only)",
        auth: true,
        rateLimit: "queryLimiter",
        query: {
            limit: z.string().optional().openapi({ example: "50" }),
            offset: z.string().optional().openapi({ example: "0" }),
            action: z.string().optional().openapi({ example: "vote_relay" }),
            format: z.enum(["json", "cef"]).optional(),
            verify: z.enum(["true", "false"]).optional(),
        },
        responseExample: { logs: [], total: 0, limit: 50, offset: 0 },
        errorStatuses: [401, 500],
    },
    // ---- Remaining registered routers (registry/OpenAPI parity) ----
    // Every entry in routeRegistry must have at least one documented path so the
    // three mounts cannot silently drift from the published contract.
    {
        method: "get",
        path: "/metrics",
        tag: "Operations",
        summary: "Prometheus metrics scrape endpoint",
        auth: false,
        rateLimit: null,
        responseExample: { zkvote_requests_total: 0 },
        errorStatuses: [500],
    },
    {
        method: "get",
        path: "/analytics/:daoId",
        tag: "Analytics",
        summary: "Aggregated participation analytics for a DAO",
        auth: false,
        rateLimit: "queryLimiter",
        params: { daoId: idParam("0", "DAO identifier") },
        responseExample: { daoId: 0, participation: 0 },
        errorStatuses: [400, 404, 500],
    },
    {
        method: "get",
        path: "/remediation/log",
        tag: "Remediation",
        summary: "Query the append-only remediation log",
        auth: true,
        rateLimit: "queryLimiter",
        responseExample: { entries: [], total: 0 },
        errorStatuses: [400, 401, 500],
    },
    {
        method: "post",
        path: "/remediation/action",
        tag: "Remediation",
        summary: "Record a structured, replay-safe remediation action",
        auth: true,
        rateLimit: null,
        responseExample: { recorded: true },
        errorStatuses: [400, 401, 409, 500],
    },
    {
        method: "get",
        path: "/claim/treasury/:daoId",
        tag: "Claims",
        summary: "Treasury claim eligibility for a DAO",
        auth: false,
        rateLimit: "queryLimiter",
        params: { daoId: idParam("0", "DAO identifier") },
        responseExample: { daoId: 0, eligible: false },
        errorStatuses: [400, 404, 500],
    },
    {
        method: "get",
        path: "/auth/config",
        tag: "Auth",
        summary: "Current relayer auth configuration (master key only)",
        auth: true,
        rateLimit: null,
        responseExample: { authEnabled: true },
        errorStatuses: [401, 500],
    },
    {
        method: "post",
        path: "/qv/tally",
        tag: "Quadratic",
        summary: "Tally quadratic voting voice credits for a proposal",
        auth: false,
        rateLimit: "voteLimiter",
        responseExample: { tally: {} },
        errorStatuses: [400, 429, 500],
    },
    {
        method: "get",
        path: "/threshold/status",
        tag: "Threshold",
        summary: "Threshold cryptography service status",
        auth: false,
        rateLimit: null,
        responseExample: { ready: true },
        errorStatuses: [500],
    },
    {
        method: "get",
        path: "/audit/logs",
        tag: "Audit",
        summary: "Query redacted audit logs",
        auth: true,
        rateLimit: "queryLimiter",
        responseExample: { logs: [], total: 0 },
        errorStatuses: [400, 401, 500],
    },
    {
        method: "post",
        path: "/factory/create",
        tag: "Factory",
        summary: "Create a DAO through the async factory pipeline",
        auth: false,
        rateLimit: null,
        responseExample: { ticketId: "ticket-1" },
        errorStatuses: [400, 429, 500],
    },
    {
        method: "get",
        path: "/ramp/deposit",
        tag: "Ramp",
        summary: "Deposit instructions for the fiat on-ramp",
        auth: true,
        rateLimit: "queryLimiter",
        responseExample: { address: "GABCDEF234567..." },
        errorStatuses: [401, 500],
    },
    {
        method: "post",
        path: "/onboarding/funnel",
        tag: "Onboarding",
        summary: "Record an onboarding funnel event",
        auth: false,
        rateLimit: null,
        responseExample: { recorded: true },
        errorStatuses: [400, 429, 500],
    },
    {
        method: "get",
        path: "/notifications/channels",
        tag: "Notifications",
        summary: "List supported notification channels",
        auth: false,
        rateLimit: "queryLimiter",
        responseExample: { channels: [] },
        errorStatuses: [500],
    },
    {
        method: "get",
        path: "/prover/health",
        tag: "Prover",
        summary: "Distributed prover service health",
        auth: false,
        rateLimit: null,
        responseExample: { status: "ok", jobs: 0 },
        errorStatuses: [500],
    },
    {
        method: "post",
        path: "/api/v1/nova/aggregate",
        tag: "Nova",
        summary: "Aggregate Nova recursive proofs",
        auth: false,
        rateLimit: "voteLimiter",
        responseExample: { aggregate: "a1b2c3...64hex" },
        errorStatuses: [400, 429, 500],
    },
];
// ============================================
// SPEC BUILDER
// ============================================
const SECURITY_SCHEME = "RelayerAuth";
function toOpenApiPath(expressPath) {
    return expressPath.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, "{$1}");
}
export function buildOpenApiDocument() {
    const registry = new OpenAPIRegistry();
    registry.registerComponent("securitySchemes", SECURITY_SCHEME, {
        type: "apiKey",
        in: "header",
        name: "X-Relayer-Auth",
        description: "Shared relayer auth token (also accepted as `Authorization: Bearer <token>`). " +
            "There is currently one shared token per deployment, not per-user credentials.",
    });
    for (const ep of ENDPOINTS) {
        const responses = {
            200: {
                description: "Success",
                content: {
                    "application/json": {
                        schema: ep.responseSchema ?? z.any(),
                        example: ep.responseExample,
                    },
                },
            },
        };
        for (const status of ep.errorStatuses ?? []) {
            responses[status] = {
                description: `Error (HTTP ${status})`,
                content: { "application/json": { schema: errorResponseSchema } },
            };
        }
        registry.registerPath({
            method: ep.method,
            path: toOpenApiPath(ep.path),
            tags: [ep.tag],
            summary: ep.summary,
            description: ep.rateLimit
                ? `Rate limit: ${ep.rateLimit}.`
                : "No rate limit.",
            security: ep.auth ? [{ [SECURITY_SCHEME]: [] }] : [],
            request: {
                ...(ep.params ? { params: z.object(ep.params) } : {}),
                ...(ep.query ? { query: z.object(ep.query) } : {}),
                ...(ep.body
                    ? { body: { content: { "application/json": { schema: ep.body } } } }
                    : {}),
            },
            responses,
        });
    }
    const generator = new OpenApiGeneratorV31(registry.definitions);
    return generator.generateDocument({
        openapi: "3.1.0",
        info: {
            title: "ZK-VOTE Relayer API",
            version: "1.0.0",
            description: "Backend relayer for anonymous voting on Stellar/Soroban. Generated from route " +
                "definitions and Zod validation schemas — see backend/API.md for prose docs and " +
                "GET /api-docs for interactive documentation.",
        },
        servers: [
            { url: "http://localhost:3001", description: "Local development" },
        ],
    });
}
//# sourceMappingURL=openapi.js.map