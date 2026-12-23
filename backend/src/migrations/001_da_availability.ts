import type { Database as DatabaseType } from "better-sqlite3";
import { sql, type Kysely, type Transaction } from "kysely";
import {
  DA_SCHEMA_STATEMENTS,
  backfillAndAuditNullsSync,
  createTenantColumnsSync,
} from "../services/da-schema.js";

/** Apply the tenant-scoped DA tables and auditable legacy backfills. */
export async function up(
  kysely: Kysely<any> | Transaction<any>,
  sqlite: DatabaseType,
): Promise<void> {
  // SQLite's ALTER TABLE lacks ADD COLUMN IF NOT EXISTS; the shared helper
  // checks PRAGMA table_info before issuing each additive change.
  createTenantColumnsSync(sqlite);
  for (const statement of DA_SCHEMA_STATEMENTS) {
    await sql.raw(statement).execute(kysely);
  }
  backfillAndAuditNullsSync(sqlite);
}
