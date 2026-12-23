import type { DaVerificationResult, ShareFetcher } from "./da-light-client.js";
export interface StoredDaBlob {
    cid: string;
    namespace: string;
    daRoot: string;
    contentHash: string;
    size: number;
    daHeight: bigint;
}
export declare function commitContent(cid: string, content: Buffer): StoredDaBlob;
export declare function getStoredBlob(daRoot: string): StoredDaBlob | null;
export declare function countStoredBlobs(): number;
export declare function getStoredContent(daRoot: string): Buffer | null;
export declare function recordSamplingAudit(result: DaVerificationResult, cid?: string | null): void;
export declare const fetchStoredShare: ShareFetcher;
export declare function clearDaStorageForTests(): void;
//# sourceMappingURL=da-storage.d.ts.map