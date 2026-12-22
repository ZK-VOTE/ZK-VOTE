import assert from "node:assert/strict";
import { test } from "node:test";
import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";

const { up } = await import("../src/migrations/001_da_availability.ts");

test("Kysely migration backfills and audits legacy NULL tenant IDs idempotently", async () => {
  const sqlite = new Database(":memory:");
  sqlite.exec(`
    CREATE TABLE events (
      id INTEGER PRIMARY KEY,
      dao_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      data TEXT,
      ledger INTEGER,
      tx_hash TEXT,
      timestamp TEXT NOT NULL,
      verified INTEGER,
      tenant_id TEXT
    );
    CREATE TABLE daos (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      creator TEXT NOT NULL,
      tenant_id TEXT
    );
    INSERT INTO events (dao_id, type, timestamp, tenant_id) VALUES (1, 'proposal', 'now', NULL);
  `);
  const kysely = new Kysely({ dialect: new SqliteDialect({ database: sqlite }) });
  try {
    await up(kysely, sqlite);
    const event = sqlite.prepare("SELECT tenant_id FROM events WHERE id = 1").get();
    assert.equal(event.tenant_id, "default");
    const firstAuditCount = sqlite.prepare("SELECT COUNT(*) AS count FROM data_migration_audit WHERE table_name = 'events'").get().count;
    assert.equal(firstAuditCount, 1);

    await up(kysely, sqlite);
    const secondAuditCount = sqlite.prepare("SELECT COUNT(*) AS count FROM data_migration_audit WHERE table_name = 'events'").get().count;
    assert.equal(secondAuditCount, firstAuditCount);
  } finally {
    await kysely.destroy();
  }
});
