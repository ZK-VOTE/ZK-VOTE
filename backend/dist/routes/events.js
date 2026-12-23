import { Router } from "express";
import { sseService } from "../services/sse.js";
import { webhookService } from "../services/webhook.js";
import { getTokenSnapshot } from "../services/token-snapshot.js";
import { getReadDb, isDbInitialized } from "../services/db.js";
import { authGuard } from "../middleware/auth.js";
import { appendAudit, deriveActor } from "../middleware/audit.js";
import { hashIp } from "../services/logger.js";
import { config } from "../config.js";
export const eventsRoutes = Router();
// GET /events/stream - public SSE stream, no auth required
eventsRoutes.get("/events/stream", (req, res) => {
    sseService.handleConnection(req, res);
});
// GET /events/token-snapshot - public read endpoint
eventsRoutes.get("/events/token-snapshot", (req, res) => {
    const { address, ledger } = req.query;
    if (!address || typeof address !== "string") {
        return res.status(400).json({ error: "address is required" });
    }
    const atLedger = ledger !== undefined ? parseInt(String(ledger), 10) : Number.MAX_SAFE_INTEGER;
    if (isNaN(atLedger) || atLedger < 0) {
        return res.status(400).json({ error: "ledger must be a non-negative integer" });
    }
    try {
        const snapshot = getTokenSnapshot(address, atLedger);
        res.json(snapshot);
    }
    catch (err) {
        res.status(500).json({ error: "snapshot query failed", detail: err.message });
    }
});
// All webhook management and DLQ routes require authentication.
// The tenant identity is derived from the authenticated credential.
eventsRoutes.use("/events/webhook", authGuard);
// POST /events/webhook
// Body: { url: string, eventTypes?: string[], daoIds?: string[], secret?: string, rateLimit?: number }
eventsRoutes.post("/events/webhook", async (req, res) => {
    const { url, eventTypes, daoIds, secret, rateLimit } = req.body;
    const tenantId = req.authClientId ?? req.authToken?.clientId;
    if (!tenantId) {
        return res.status(401).json({ error: "Tenant identity could not be established from credential" });
    }
    if (!url) {
        return res.status(400).json({ error: "url is required" });
    }
    try {
        const sub = await webhookService.registerWebhook(url, tenantId, eventTypes, daoIds, secret, rateLimit ? parseInt(String(rateLimit), 10) : 60);
        appendAudit({
            requestId: req.ctx || "",
            method: req.method,
            path: req.path,
            action: "webhook_register",
            actor: deriveActor(req),
            actorIpHash: config.logClientIp ? hashIp(req.ip) : undefined,
            requestBody: { url: sub.url, tenantId, eventTypes, daoIds },
            statusCode: 201,
        });
        // Never return the signing secret in list responses; return it only on registration.
        res.status(201).json({
            id: sub.id,
            url: sub.url,
            secret: sub.secret, // returned once at registration
            eventTypes: Array.from(sub.eventTypes),
            daoIds: Array.from(sub.daoIds),
            active: sub.active,
            rateLimitPerMinute: sub.rateLimitPerMinute,
        });
    }
    catch (err) {
        res.status(400).json({ error: err.message || "Failed to register webhook" });
    }
});
// DELETE /events/webhook/:id — tenant-scoped; cannot cross tenant boundaries
eventsRoutes.delete("/events/webhook/:id", (req, res) => {
    const { id } = req.params;
    const tenantId = req.authClientId ?? req.authToken?.clientId;
    if (!tenantId) {
        return res.status(401).json({ error: "Tenant identity could not be established from credential" });
    }
    const removed = webhookService.removeWebhook(id, tenantId);
    if (!removed) {
        return res.status(404).json({ error: "Subscription not found" });
    }
    appendAudit({
        requestId: req.ctx || "",
        method: req.method,
        path: req.path,
        action: "webhook_delete",
        actor: deriveActor(req),
        actorIpHash: config.logClientIp ? hashIp(req.ip) : undefined,
        requestBody: { id, tenantId },
        statusCode: 200,
    });
    res.json({ success: true, id });
});
// GET /events/webhook/subscriptions — returns only the caller's tenant subscriptions, secrets never included
eventsRoutes.get("/events/webhook/subscriptions", (req, res) => {
    const tenantId = req.authClientId ?? req.authToken?.clientId;
    if (!tenantId) {
        return res.status(401).json({ error: "Tenant identity could not be established from credential" });
    }
    const list = webhookService.listSubscriptions(tenantId);
    res.json({
        subscriptions: list.map((s) => ({
            id: s.id,
            url: s.url,
            // Signing secrets are never returned in list responses.
            eventTypes: Array.from(s.eventTypes),
            daoIds: Array.from(s.daoIds),
            active: s.active,
            rateLimitPerMinute: s.rateLimitPerMinute,
            createdAt: s.createdAt,
        })),
    });
});
// POST /events/webhook/dlq/replay — tenant-scoped DLQ replay
eventsRoutes.post("/events/webhook/dlq/replay", (req, res) => {
    const tenantId = req.authClientId ?? req.authToken?.clientId;
    if (!tenantId) {
        return res.status(401).json({ error: "Tenant identity could not be established from credential" });
    }
    const { daoId, eventType, limit } = req.body || {};
    const replayed = webhookService.replayDeadLetters({
        tenantId,
        daoId: daoId ? String(daoId) : undefined,
        eventType: eventType ? eventType : undefined,
        limit: limit ? parseInt(String(limit), 10) : undefined,
    });
    appendAudit({
        requestId: req.ctx || "",
        method: req.method,
        path: req.path,
        action: "webhook_dlq_replay",
        actor: deriveActor(req),
        actorIpHash: config.logClientIp ? hashIp(req.ip) : undefined,
        requestBody: { tenantId, daoId, eventType, replayed },
        statusCode: 200,
    });
    res.json({ success: true, replayed });
});
// GET /events/webhook/dlq — tenant-scoped DLQ summary
eventsRoutes.get("/events/webhook/dlq", (req, res) => {
    const tenantId = req.authClientId ?? req.authToken?.clientId;
    if (!tenantId) {
        return res.status(401).json({ error: "Tenant identity could not be established from credential" });
    }
    if (!isDbInitialized()) {
        return res.json({ deadLetters: [] });
    }
    try {
        const db = getReadDb();
        // Only return DLQ items that belong to the requesting tenant's subscriptions.
        const rows = db
            .prepare(`SELECT wo.id, wo.event_id, wo.event_type, wo.dao_id, wo.retry_count, wo.last_error, wo.created_at, wo.processed_at
         FROM webhook_outbox wo
         INNER JOIN webhook_subscriptions ws
           ON (ws.dao_ids = '' OR wo.dao_id IS NULL OR instr(',' || ws.dao_ids || ',', ',' || wo.dao_id || ',') > 0)
           AND (ws.event_types = '' OR instr(',' || ws.event_types || ',', ',' || wo.event_type || ',') > 0)
         WHERE wo.status = 'dead_letter'
           AND ws.tenant_id = ?
         ORDER BY wo.id DESC LIMIT 100`)
            .all(tenantId);
        res.json({ deadLetters: rows });
    }
    catch (err) {
        res.status(500).json({ error: "Failed to query dead letters", details: err.message });
    }
});
//# sourceMappingURL=events.js.map