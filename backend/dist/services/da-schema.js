/**
 * Data Availability schema definitions shared by the synchronous bootstrap
 * path and the Kysely migration layer.
 *
 * Every DA table is tenant-scoped and stores a content hash and a 32-byte
 * data root. Heights and numeric identifiers are converted to BigInt at the
 * repository boundary so values survive JSON/SQLite round-trips safely.
 */
export const DA_SCHEMA_MIGRATION = "001_da_availability";
export function rowToDaBlob(row) {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        cid: row.cid,
        namespace: row.namespace,
        daRoot: row.da_root,
        contentHash: row.content_hash,
        contentSize: BigInt(row.content_size),
        daHeight: BigInt(row.da_height),
        shareCount: row.share_count,
        createdAt: row.created_at,
    };
}
export function rowToProposalDa(row) {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        daoId: BigInt(row.dao_id),
        proposalId: BigInt(row.proposal_id),
        contentCid: row.content_cid,
        contentHash: row.content_hash,
        daRoot: row.da_root,
        daHeight: BigInt(row.da_height),
        boundAt: row.bound_at,
    };
}
export function rowToMigrationAudit(row) {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        tableName: row.table_name,
        rowId: row.row_id,
        issue: row.issue,
        beforeValue: row.before_value,
        backfilledValue: row.backfilled_value,
        auditedAt: row.audited_at,
    };
}
export function rowToSamplingAudit(row) {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        cid: row.cid,
        daRoot: row.da_root,
        available: Boolean(row.available),
        verified: Boolean(row.verified),
        sampledIndices: JSON.parse(row.sampled_indices || "[]"),
        validSamples: row.valid_samples,
        missingSamples: row.missing_samples,
        invalidSamples: row.invalid_samples,
        error: row.error,
        durationMs: row.duration_ms,
        sampledAt: row.sampled_at,
    };
}
/**
 * Raw DDL matching 001_da_availability.ts. Used by synchronous bootstrap
 * (initDb consumers in tests) and as a schema-parity reference.
 */
export const DA_SCHEMA_STATEMENTS = [
    `CREATE TABLE IF NOT EXISTS da_blobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    cid TEXT NOT NULL,
    namespace TEXT NOT NULL,
    da_root TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    content_size INTEGER NOT NULL DEFAULT 0,
    da_height TEXT NOT NULL DEFAULT '0',
    share_count INTEGER NOT NULL DEFAULT 6,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT da_blobs_tenant_cid_unique UNIQUE (tenant_id, cid),
    CONSTRAINT da_blobs_tenant_root_unique UNIQUE (tenant_id, da_root)
  )`,
    `CREATE INDEX IF NOT EXISTS idx_da_blobs_cid ON da_blobs(cid)`,
    `CREATE INDEX IF NOT EXISTS idx_da_blobs_root ON da_blobs(da_root)`,
    `CREATE TABLE IF NOT EXISTS da_shares (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    da_root TEXT NOT NULL,
    share_index INTEGER NOT NULL,
    data_hex TEXT NOT NULL,
    leaf_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT da_shares_tenant_root_index_unique UNIQUE (tenant_id, da_root, share_index)
  )`,
    `CREATE INDEX IF NOT EXISTS idx_da_shares_root ON da_shares(da_root)`,
    `CREATE TABLE IF NOT EXISTS proposal_da (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    dao_id TEXT NOT NULL,
    proposal_id TEXT NOT NULL,
    content_cid TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    da_root TEXT NOT NULL,
    da_height TEXT NOT NULL DEFAULT '0',
    bound_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT proposal_da_tenant_dao_prop_unique UNIQUE (tenant_id, dao_id, proposal_id)
  )`,
    `CREATE INDEX IF NOT EXISTS idx_proposal_da_root ON proposal_da(da_root)`,
    `CREATE INDEX IF NOT EXISTS idx_proposal_da_cid ON proposal_da(content_cid)`,
    `CREATE TABLE IF NOT EXISTS data_migration_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    table_name TEXT NOT NULL,
    row_id TEXT NOT NULL,
    issue TEXT NOT NULL,
    before_value TEXT,
    backfilled_value TEXT,
    audited_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
    `CREATE INDEX IF NOT EXISTS idx_data_migration_audit_table ON data_migration_audit(table_name)`,
    `CREATE TABLE IF NOT EXISTS da_sampling_audit (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id TEXT NOT NULL DEFAULT 'default',
    cid TEXT,
    da_root TEXT NOT NULL,
    available INTEGER NOT NULL DEFAULT 0,
    verified INTEGER NOT NULL DEFAULT 0,
    sampled_indices TEXT NOT NULL DEFAULT '[]',
    valid_samples INTEGER NOT NULL DEFAULT 0,
    missing_samples INTEGER NOT NULL DEFAULT 0,
    invalid_samples INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    sampled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
    `CREATE INDEX IF NOT EXISTS idx_da_sampling_audit_root ON da_sampling_audit(da_root)`,
];
/**
 * Synchronously ensure the base tenant columns and DA tables exist.
 * This mirrors the Kysely migration so code paths that call initDb() in
 * unit tests still have a usable schema. `npm run migrate:parity` asserts
 * the two definitions remain identical.
 */
export function ensureDaSchemaSync(database) {
    createTenantColumnsSync(database);
    for (const statement of DA_SCHEMA_STATEMENTS) {
        database.exec(statement);
    }
    // Backfill / audit any NULL tenant_id or hash values in existing rows.
    backfillAndAuditNullsSync(database);
}
export function createTenantColumnsSync(database) {
    const tables = ["events", "daos"];
    for (const table of tables) {
        const columns = database
            .prepare(`PRAGMA table_info(${table})`)
            .all();
        if (!columns.some((c) => c.name === "tenant_id")) {
            database.exec(`ALTER TABLE ${table} ADD COLUMN tenant_id TEXT NOT NULL DEFAULT 'default'`);
        }
    }
}
function auditRow(database, table, rowId, issue, before, backfilled) {
    database
        .prepare(`INSERT INTO data_migration_audit
       (tenant_id, table_name, row_id, issue, before_value, backfilled_value)
       VALUES ('default', ?, ?, ?, ?, ?)`)
        .run(table, rowId, issue, before, backfilled);
}
export function backfillAndAuditNullsSync(database) {
    const tableHasColumn = (table, column) => {
        const cols = database
            .prepare(`PRAGMA table_info(${table})`)
            .all();
        return cols.some((c) => c.name === column);
    };
    if (tableHasColumn("events", "tenant_id")) {
        const rows = database
            .prepare("SELECT id FROM events WHERE tenant_id IS NULL")
            .all();
        for (const row of rows) {
            auditRow(database, "events", String(row.id), "null_tenant_id", null, "default");
        }
        database
            .prepare("UPDATE events SET tenant_id = 'default' WHERE tenant_id IS NULL")
            .run();
    }
    if (tableHasColumn("daos", "tenant_id")) {
        const rows = database
            .prepare("SELECT id FROM daos WHERE tenant_id IS NULL")
            .all();
        for (const row of rows) {
            auditRow(database, "daos", String(row.id), "null_tenant_id", null, "default");
        }
        database
            .prepare("UPDATE daos SET tenant_id = 'default' WHERE tenant_id IS NULL")
            .run();
    }
    if (tableHasColumn("da_blobs", "tenant_id")) {
        const rows = database
            .prepare("SELECT id FROM da_blobs WHERE tenant_id IS NULL OR content_hash IS NULL OR da_root IS NULL")
            .all();
        for (const row of rows) {
            auditRow(database, "da_blobs", String(row.id), "null_tenant_hash_root", null, "backfilled");
        }
        // content_hash is required for light-client verification. Legacy rows
        // without one are quarantined with an explicit sentinel rather than
        // silently treated as verified.
        database
            .prepare("UPDATE da_blobs SET tenant_id = COALESCE(tenant_id, 'default'), content_hash = COALESCE(content_hash, 'legacy-unavailable:' || COALESCE(da_root, 'unknown')) WHERE tenant_id IS NULL OR content_hash IS NULL")
            .run();
    }
    if (tableHasColumn("proposal_da", "tenant_id")) {
        const rows = database
            .prepare("SELECT id FROM proposal_da WHERE tenant_id IS NULL OR content_hash IS NULL OR da_root IS NULL")
            .all();
        for (const row of rows) {
            auditRow(database, "proposal_da", String(row.id), "null_tenant_hash_root", null, "backfilled");
        }
        database
            .prepare("UPDATE proposal_da SET tenant_id = COALESCE(tenant_id, 'default'), content_hash = COALESCE(content_hash, 'legacy-unavailable:' || COALESCE(da_root, 'unknown')) WHERE tenant_id IS NULL OR content_hash IS NULL")
            .run();
    }
}
//# sourceMappingURL=da-schema.js.map