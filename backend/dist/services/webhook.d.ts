import { SSEEvent, EventType } from "./sse.js";
export interface WebhookSubscription {
    id: string;
    tenantId: string;
    url: string;
    secret: string;
    eventTypes: Set<EventType>;
    daoIds: Set<string>;
    active: boolean;
    rateLimitPerMinute: number;
    createdAt: string;
    updatedAt: string;
}
export interface WebhookDeliveryRecord {
    id?: number;
    outboxId: number;
    subscriptionId: string;
    attempt: number;
    statusCode?: number;
    responseBody?: string;
    error?: string;
    durationMs: number;
    createdAt?: string;
}
export interface OutboxItem {
    id: number;
    eventId: string;
    eventType: EventType;
    daoId?: string;
    payload: string;
    status: "pending" | "processing" | "delivered" | "dead_letter";
    retryCount: number;
    nextAttemptAt: number;
    lastError?: string;
    createdAt: string;
    processedAt?: string;
}
export declare function assertSafeWebhookUrl(urlString: string): Promise<void>;
export declare function signWebhookPayload(payloadString: string, secret: string, timestamp?: number): {
    signature: string;
    timestamp: number;
};
export declare function verifyWebhookSignature(payloadString: string, signatureHeader: string, timestampHeader: string | number, secret: string, toleranceSeconds?: number): boolean;
export declare class PersistentWebhookService {
    private rateLimiter;
    private processing;
    private timer;
    private readonly maxRetries;
    constructor();
    shutdown(): void;
    registerWebhook(url: string, tenantId: string, eventTypes?: EventType[], daoIds?: string[], secret?: string, rateLimitPerMinute?: number): Promise<WebhookSubscription>;
    removeWebhook(id: string, tenantId: string): boolean;
    listSubscriptions(tenantId: string): WebhookSubscription[];
    listAllSubscriptions(): WebhookSubscription[];
    notifyWebhooks(event: SSEEvent): Promise<string>;
    processOutbox(): Promise<void>;
    private recordDelivery;
    replayDeadLetters(options: {
        tenantId: string;
        daoId?: string;
        eventType?: string;
        limit?: number;
    }): number;
    private updateQueueDepthMetric;
}
export declare const webhookService: PersistentWebhookService;
//# sourceMappingURL=webhook.d.ts.map