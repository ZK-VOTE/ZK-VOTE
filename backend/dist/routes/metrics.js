import { Router } from "express";
import { renderMetrics, metricsRegistry } from "../services/metrics.js";
const router = Router();
router.get("/metrics", async (_req, res, next) => {
    try {
        res.setHeader("Content-Type", metricsRegistry.contentType);
        res.end(await renderMetrics());
    }
    catch (error) {
        next(error);
    }
});
export default router;
//# sourceMappingURL=metrics.js.map