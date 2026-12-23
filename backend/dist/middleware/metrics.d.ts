/**
 * HTTP Request Metrics Middleware
 *
 * Records request count, latency histogram, and body size for every HTTP
 * request, plus the in-flight concurrency gauge that makes relay backpressure
 * visible (#323): a rising in-flight count alongside a widening indexer poll
 * interval is the signature of a pipeline that is shedding rather than
 * queueing.
 */
import type { Request, Response, NextFunction } from "express";
export declare function routeFamily(path: string): string;
export declare function metricsMiddleware(req: Request, res: Response, next: NextFunction): void;
//# sourceMappingURL=metrics.d.ts.map