import { sql } from "kysely";
import { DA_SCHEMA_STATEMENTS, backfillAndAuditNullsSync, createTenantColumnsSync, } from "../services/da-schema.js";
/** Apply the tenant-scoped DA tables and auditable legacy backfills. */
export async function up(kysely, sqlite) {
    // SQLite's ALTER TABLE lacks ADD COLUMN IF NOT EXISTS; the shared helper
    // checks PRAGMA table_info before issuing each additive change.
    createTenantColumnsSync(sqlite);
    for (const statement of DA_SCHEMA_STATEMENTS) {
        await sql.raw(statement).execute(kysely);
    }
    backfillAndAuditNullsSync(sqlite);
}
//# sourceMappingURL=001_da_availability.js.map