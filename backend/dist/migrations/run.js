import Database from "better-sqlite3";
import { Kysely, SqliteDialect, sql } from "kysely";
import { getDbFilePath, createBaseSchema } from "../services/db.js";
import { up } from "./001_da_availability.js";
export async function runMigrations() {
    const sqlite = new Database(getDbFilePath());
    sqlite.pragma("journal_mode = WAL");
    createBaseSchema(sqlite);
    const db = new Kysely({
        dialect: new SqliteDialect({ database: sqlite }),
    });
    try {
        await sql `CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`.execute(db);
        const applied = (await db
            .selectFrom("schema_migrations")
            .select("name")
            .execute());
        if (!applied.some((row) => row.name === "001_da_availability")) {
            await db.transaction().execute(async (trx) => {
                await up(trx, sqlite);
                await trx
                    .insertInto("schema_migrations")
                    .values({ name: "001_da_availability" })
                    .execute();
            });
        }
    }
    finally {
        await db.destroy();
    }
}
if (import.meta.url === `file://${process.argv[1]}`) {
    runMigrations()
        .then(() => console.log("Database migrations are current"))
        .catch((error) => {
        console.error("Database migration failed", error);
        process.exitCode = 1;
    });
}
//# sourceMappingURL=run.js.map