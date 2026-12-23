import { Kysely } from "kysely";
import type { Database as SqliteDatabase } from "better-sqlite3";
import type { DB } from "../generated/db-types.js";
/**
 * Kysely entry point for the relay (#1072).
 *
 * The dialect is chosen by `DB_BACKEND` (issue #305) instead of being hardwired
 * to SQLite. On the default `sqlite` backend Kysely reuses the existing
 * better-sqlite3 write connection rather than opening its own; on `postgres`
 * it builds a lazily connected `pg` pool, so nothing reaches the database at
 * import time.
 *
 * Dependency inversion: this module no longer imports `db.ts` (the historical
 * db.ts ↔ kysely.ts import cycle). The SQLite handle is supplied through an
 * injected provider — `setSqliteDatabaseProvider()` — wired from the module
 * that owns the connection lifecycle (`db.ts` boot / the composition root).
 * Queries attempted before the wiring fail loudly instead of silently
 * resolving an undefined handle.
 */
/** Lazy source of the shared better-sqlite3 write handle. */
export type SqliteDatabaseProvider = () => SqliteDatabase;
/**
 * Wire the SQLite handle used by the shared Kysely instance. Called once from
 * the database boot path; the Kysely construction itself stays lazy so this
 * module remains import-cycle-free and side-effect free.
 */
export declare function setSqliteDatabaseProvider(provider: SqliteDatabaseProvider): void;
/** Options accepted by `createEventKysely`. */
export interface CreateEventKyselyOptions {
    /** Lazy provider of the shared better-sqlite3 write handle. */
    sqliteDatabase: SqliteDatabaseProvider;
}
/**
 * Construct a Kysely handle over the event database. This is the only Kysely
 * construction path; the module-level `kysely` singleton below is built from
 * it with the boot-wired provider.
 */
export declare function createEventKysely(options: CreateEventKyselyOptions): Kysely<DB>;
/** The shared, lazily-connected Kysely handle for the event database. */
export declare const kysely: Kysely<DB>;
//# sourceMappingURL=kysely.d.ts.map