/**
 * Data Availability schema definitions shared by the synchronous bootstrap
 * path and the Kysely migration layer.
 *
 * Every DA table is tenant-scoped and stores a content hash and a 32-byte
 * data root. Heights and numeric identifiers are converted to BigInt at the
 * repository boundary so values survive JSON/SQLite round-trips safely.
 */
import type { Database as DatabaseType } from "better-sqlite3";
export declare const DA_SCHEMA_MIGRATION = "001_da_availability";
export interface DaBlobTable {
    id: number;
    tenant_id: string;
    cid: string;
    namespace: string;
    da_root: string;
    content_hash: string;
    content_size: number;
    da_height: string;
    share_count: number;
    created_at: string;
}
export interface DaShareTable {
    id: number;
    tenant_id: string;
    da_root: string;
    share_index: number;
    data_hex: string;
    leaf_hash: string;
    created_at: string;
}
export interface ProposalDaTable {
    id: number;
    tenant_id: string;
    dao_id: string;
    proposal_id: string;
    content_cid: string;
    content_hash: string;
    da_root: string;
    da_height: number;
    bound_at: string;
}
export interface DataMigrationAuditTable {
    id: number;
    tenant_id: string;
    table_name: string;
    row_id: string;
    issue: string;
    before_value: string | null;
    backfilled_value: string | null;
    audited_at: string;
}
export interface DaSamplingAuditTable {
    id: number;
    tenant_id: string;
    cid: string | null;
    da_root: string;
    available: number;
    verified: number;
    sampled_indices: string;
    valid_samples: number;
    missing_samples: number;
    invalid_samples: number;
    error: string | null;
    duration_ms: number;
    sampled_at: string;
}
export interface DaDatabase {
    da_blobs: DaBlobTable;
    da_shares: DaShareTable;
    proposal_da: ProposalDaTable;
    data_migration_audit: DataMigrationAuditTable;
    da_sampling_audit: DaSamplingAuditTable;
}
export interface DaBlobRecord {
    id: number;
    tenantId: string;
    cid: string;
    namespace: string;
    daRoot: string;
    contentHash: string;
    contentSize: bigint;
    daHeight: bigint;
    shareCount: number;
    createdAt: string;
}
export interface ProposalDaRecord {
    id: number;
    tenantId: string;
    daoId: bigint;
    proposalId: bigint;
    contentCid: string;
    contentHash: string;
    daRoot: string;
    daHeight: bigint;
    boundAt: string;
}
export interface DataMigrationAuditRecord {
    id: number;
    tenantId: string;
    tableName: string;
    rowId: string;
    issue: string;
    beforeValue: string | null;
    backfilledValue: string | null;
    auditedAt: string;
}
export interface DaSamplingAuditRecord {
    id: number;
    tenantId: string;
    cid: string | null;
    daRoot: string;
    available: boolean;
    verified: boolean;
    sampledIndices: number[];
    validSamples: number;
    missingSamples: number;
    invalidSamples: number;
    error: string | null;
    durationMs: number;
    sampledAt: string;
}
export declare function rowToDaBlob(row: DaBlobTable): DaBlobRecord;
export declare function rowToProposalDa(row: ProposalDaTable): ProposalDaRecord;
export declare function rowToMigrationAudit(row: DataMigrationAuditTable): DataMigrationAuditRecord;
export declare function rowToSamplingAudit(row: DaSamplingAuditTable): DaSamplingAuditRecord;
/**
 * Raw DDL matching 001_da_availability.ts. Used by synchronous bootstrap
 * (initDb consumers in tests) and as a schema-parity reference.
 */
export declare const DA_SCHEMA_STATEMENTS: string[];
/**
 * Synchronously ensure the base tenant columns and DA tables exist.
 * This mirrors the Kysely migration so code paths that call initDb() in
 * unit tests still have a usable schema. `npm run migrate:parity` asserts
 * the two definitions remain identical.
 */
export declare function ensureDaSchemaSync(database: DatabaseType): void;
export declare function createTenantColumnsSync(database: DatabaseType): void;
export declare function backfillAndAuditNullsSync(database: DatabaseType): void;
//# sourceMappingURL=da-schema.d.ts.map