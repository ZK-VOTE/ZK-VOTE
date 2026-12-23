import { type EndpointPool } from "./endpoint-pool.js";
type AnchorAsset = "USDC" | "EURC";
export declare const anchorPools: Record<AnchorAsset, EndpointPool<null>>;
/** Primary anchor URL for an asset (first configured mirror). */
export declare function anchorFor(asset: AnchorAsset): string;
export declare function validateInteractiveUrl(value: unknown, asset: AnchorAsset): string;
export declare function sanitizeAnchorResponse(payload: unknown, asset: AnchorAsset): Record<string, unknown>;
export declare function sep6Deposit(asset: AnchorAsset, account: string, amount: string): Promise<Record<string, unknown>>;
export declare function sep6Withdraw(asset: AnchorAsset, account: string, amount: string, dest: string): Promise<Record<string, unknown>>;
export declare function sep31Send(asset: AnchorAsset, payload: any): Promise<unknown>;
export {};
//# sourceMappingURL=anchor.d.ts.map