import crypto from "node:crypto";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import { createBaseSchema } from "../src/services/db.js";
import { ensureDaSchemaSync } from "../src/services/da-schema.js";
import { up } from "../src/migrations/001_da_availability.js";

function schemaSnapshot(database: Database.Database): string {
  const objects = database.prepare(`
    SELECT type, name, sql FROM sqlite_master
    WHERE type IN ('table', 'index') AND name NOT LIKE 'sqlite_%'
    ORDER BY type, name
  `).all() as Array<{ type: string; name: string; sql: string | null }>;
  return JSON.stringify(objects);
}

const migratedNative = new Database(":memory:");
const bootstrappedNative = new Database(":memory:");
const migrated = new Kysely<Record<string, never>>({ dialect: new SqliteDialect({ database: migratedNative }) });
try {
  createBaseSchema(migratedNative);
  createBaseSchema(bootstrappedNative);
  await up(migrated, migratedNative);
  ensureDaSchemaSync(bootstrappedNative);
  const migrationSnapshot = schemaSnapshot(migratedNative);
  const bootstrapSnapshot = schemaSnapshot(bootstrappedNative);
  if (migrationSnapshot !== bootstrapSnapshot) {
    throw new Error("Kysely migration and synchronous bootstrap schema differ");
  }
  const hash = crypto.createHash("sha256").update(migrationSnapshot).digest("hex");
  console.log(`DA schema parity verified: sha256:${hash}`);
} finally {
  await migrated.destroy();
  bootstrappedNative.close();
}
