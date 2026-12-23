/**
 * Rate Limiting Middleware
 *
 * Provides rate limiting with IP hashing for privacy.
 * Disabled in test mode (RELAYER_TEST_MODE=true) to allow test suite to run without rate limit interference.
 */
import type { Store, ClientRateLimitInfo, Options as RateLimitOptions } from "express-rate-limit";
import type { Request, Response, NextFunction, RequestHandler } from "express";
export declare const RATE_LIMIT_MAX_KEYS: number;
/**
 * Bounded in-process rate-limit store with LRU eviction (#598).
 *
 * express-rate-limit's default MemoryStore never evicts keys, so a flood of
 * distinct IPs (or hashed wallet buckets) grows memory without bound. This
 * store mirrors the MemoryStore semantics (sliding window hit counts) but
 * caps the key count and reports its size to `zkvote_rate_limit_store_size`.
 */
export declare class BoundedMemoryStore implements Store {
    readonly limiterName: string;
    private options;
    private hits;
    private readonly maxKeys;
    constructor(limiterName: string, maxKeys?: number);
    init(options: RateLimitOptions): void;
    private touch;
    private evictIfNeeded;
    private syncGauge;
    get size(): number;
    increment(key: string): Promise<ClientRateLimitInfo>;
    decrement(key: string): Promise<void>;
    resetKey(key: string): Promise<void>;
}
/** Total tracked keys across all bounded in-process limiters. */
export declare function getBoundedRateLimitStoreSize(): number;
/**
 * Strict CORS options for the `cors` middleware.
 * Validates against an exact list, restricts methods/headers, caches preflight.
 */
export declare const corsOptions: {
    origin(origin: string | undefined, callback: (err: Error | null, allow?: unknown) => void): void;
    methods: string[];
    allowedHeaders: string[];
    credentials: boolean;
    maxAge: number;
};
interface RateLimitMetricEntry {
    total: number;
    blocked: number;
}
export declare function updateRateLimitStoreMetric(now?: number): number;
/**
 * Get per-limiter request/block counts (in-process, resets on restart).
 * Surfaced via GET /health for authenticated callers.
 */
export declare function getRateLimitMetrics(): Record<string, RateLimitMetricEntry & {
    blockRate: number;
}>;
/**
 * Rate limiter for vote submissions per wallet address
 * Default 5 per minute per wallet address
 *
 * NOTE (#131): this and every limiter below use express-rate-limit's default
 * in-memory MemoryStore (or ClusterRateLimitStore when RELAYER_CLUSTER is
 * enabled, which only shares state across worker processes on the *same*
 * host). Neither is a true distributed store: when the backend runs as
 * multiple separate instances behind a load balancer (e.g. Fly.io scaling
 * across machines), each instance still counts independently, so the
 * effective limit is multiplied by the instance count. Fixing that requires
 * a shared external store (e.g. Redis via `rate-limit-redis`), which is a
 * new runtime dependency and real infra work — intentionally out of scope
 * for this pass. What's included here instead: both limiters now emit the
 * standard `RateLimit-*` headers plus the legacy `X-RateLimit-Remaining` /
 * `X-RateLimit-Reset` headers (previously only some limiters set the legacy
 * form), so clients can see and react to their remaining budget regardless
 * of which store ends up backing this later.
 */
export declare const walletRateLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Rate limiter for vote submissions
 * 10 votes per minute per wallet
 */
export declare const voteLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Rate limiter for general queries
 * 60 requests per minute per IP
 */
export declare const queryLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Rate limiter for IPFS uploads
 * 10 uploads per minute per IP
 */
export declare const ipfsUploadLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Rate limiter for IPFS reads (more generous, cached content)
 * 200 reads per minute per IP
 */
export declare const ipfsReadLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Rate limiter for comment submissions
 * 20 comments per minute per IP
 */
export declare const commentLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Graduated throttling — applied globally, ahead of the per-route hard limiters.
 * Adds an increasing delay once a client crosses 40 requests/minute, capped at
 * 3s, so clients slow down before they get hard-blocked by a route's limiter.
 */
export declare const graduatedSlowDown: (_req: Request, _res: Response, next: NextFunction) => void;
/**
 * Rate limiter for vote-to-earn claim submissions
 * 10 claims per minute per wallet (same as vote, anonymity-sensitive)
 */
export declare const claimLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Rate limiter for blind signature issuance (end-to-end RSA blind-signature
 * credentials). Limit is intentionally strict to prevent signature farming:
 * each voter should only need one blind signature per election/campaign.
 * Keyed by wallet address so rate limit buckets are tied to a pseudonymous
 * identity, never the raw IP.
 */
export declare const blindSignLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
interface PerMemberLimiterOptions {
    name: string;
    max: number;
    windowMs: number;
    message: string;
    onBlocked?: (req: Request, res: Response) => void;
}
/**
 * Build a per-member rate limiter (exports the `commitmentRegistrationLimiter`
 * singleton below). Exported as a factory so the {@link #371} route tests can
 * exercise real limiting behavior with a small window without test mode.
 */
export declare function createPerMemberLimiter(opts: PerMemberLimiterOptions): RequestHandler;
/**
 * Rate limiter for commitment registration submissions, keyed per member.
 * Config-driven (COMMITMENT_REGISTRATION_RATE_LIMIT /
 * COMMITMENT_REGISTRATION_RATE_WINDOW_MS); mirrors the on-chain per-member
 * cooldown in the membership-tree contract (#371).
 */
export declare const commitmentRegistrationLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Rate limiter for tally proof verification requests.
 * Verification is public (any observer can check final tallies), but the
 * endpoint performs expensive SNARK/pairing checks, so it is still capped.
 */
export declare const verifyTallyProofLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * Cost-based rate limiter for batch operations that amplify a single HTTP
 * request into multiple operations. Prevents bypass of per-IP limits via
 * batch endpoints (e.g., POST /pay/batch with 100 ops counts as 100 cost).
 *
 * Usage:
 *   router.post('/pay/batch', costBasedLimiter({ maxCost: 100 }), handler)
 *
 * The handler must call req.rateLimit.cost(n) to set the cost for the request.
 */
export declare function costBasedLimiter(opts: {
    name: string;
    maxCost: number;
    windowMs: number;
    message: string;
}): RequestHandler;
/**
 * Cost-based limiter for payment batch operations.
 * Max 100 operations per minute per IP (each op counts as 1 cost).
 */
export declare const paymentBatchCostLimiter: RequestHandler<import("express-serve-static-core").ParamsDictionary, any, any, import("qs").ParsedQs, Record<string, any>>;
/**
 * WebSocket rate limiter for WS connections.
 * Limits connections per IP to prevent WebSocket flooding.
 */
export declare const wsConnectionLimiter: (_req: Request, _res: Response, next: NextFunction) => void;
export {};
//# sourceMappingURL=rateLimit.d.ts.map