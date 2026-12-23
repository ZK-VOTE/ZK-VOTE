/**
 * Swap Service — XLM <-> USDC/EURC via Horizon + Soroswap (real, no mock)
 */
import { type PaymentAsset } from "./payments.js";
export type SwapPair = `${PaymentAsset}/${PaymentAsset}`;
export declare function getQuote(sendAsset: PaymentAsset, destAsset: PaymentAsset, amount: string): Promise<{
    source: "horizon";
    degraded: boolean;
    sendAmount: string;
    sendStroops: string;
    sendSorobanAmount: string;
    destAmount: string;
    destStroops: string;
    destSorobanAmount: string;
    path: unknown[];
} | {
    path: never[];
    source: "soroswap";
    degraded: boolean;
    destAmount: string;
    destStroops: string;
    destSorobanAmount: string;
    contractId: string;
}>;
export declare function executeSwap(sendAsset: PaymentAsset, destAsset: PaymentAsset, sendAmount: string, destMin: string, destination: string): Promise<{
    hash: string;
}>;
export declare function getSoroswapQuote(sendAsset: PaymentAsset, destAsset: PaymentAsset, amount: string): Promise<{
    destAmount: string;
    destStroops: string;
    destSorobanAmount: string;
    contractId: string;
} | null>;
//# sourceMappingURL=swap.d.ts.map