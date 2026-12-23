import { ErrorCode } from "../types/index.js";
export declare class ApiError extends Error {
    statusCode: number;
    code: ErrorCode;
    details?: unknown;
    constructor(statusCode: number, code: ErrorCode, message: string, details?: unknown);
}
export interface MappedContractError {
    statusCode: number;
    code: ErrorCode;
    message: string;
}
/**
 * Maps on-chain contract error codes and messages (per docs/error-codes.md)
 * to structured HTTP status codes and ErrorCode enums, preventing raw 500s.
 */
export declare function mapContractError(err: unknown): MappedContractError | null;
//# sourceMappingURL=errors.d.ts.map