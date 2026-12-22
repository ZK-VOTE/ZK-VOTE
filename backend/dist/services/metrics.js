import { Counter, Gauge, Histogram, Registry, collectDefaultMetrics } from "prom-client";
export const metricsRegistry = new Registry();
metricsRegistry.setDefaultLabels({ service: "zkvote-backend" });
collectDefaultMetrics({ register: metricsRegistry, prefix: "zkvote_" });
export const daSamplingTotal = new Counter({
    name: "zkvote_da_sampling_total",
    help: "DA availability sampling attempts by outcome",
    labelNames: ["result"],
    registers: [metricsRegistry],
});
export const daSamplingDuration = new Histogram({
    name: "zkvote_da_sampling_duration_seconds",
    help: "DA availability sampling duration in seconds",
    labelNames: ["result"],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10],
    registers: [metricsRegistry],
});
export const daStoredBlobs = new Gauge({
    name: "zkvote_da_stored_blobs",
    help: "Number of proposal blobs committed to the configured DA store",
    registers: [metricsRegistry],
});
export async function renderMetrics() {
    return metricsRegistry.metrics();
}
//# sourceMappingURL=metrics.js.map