import { Counter, Gauge, Histogram, Registry } from "prom-client";
export declare const metricsRegistry: Registry<"text/plain; version=0.0.4; charset=utf-8">;
export declare const daSamplingTotal: Counter<"result">;
export declare const daSamplingDuration: Histogram<"result">;
export declare const daStoredBlobs: Gauge<string>;
export declare function renderMetrics(): Promise<string>;
//# sourceMappingURL=metrics.d.ts.map