import { Kysely } from "kysely";
import { createDialect, resolveDbBackend } from "./dbDialect.js";
let sqliteProvider = null;
/**
 * Wire the SQLite handle used by the shared Kysely instance. Called once from
 * the database boot path; the Kysely construction itself stays lazy so this
 * module remains import-cycle-free and side-effect free.
 */
export function setSqliteDatabaseProvider(provider) {
    sqliteProvider = provider;
}
function currentSqliteDatabase() {
    if (!sqliteProvider) {
        throw new Error("Kysely sqlite provider is not wired; call setSqliteDatabaseProvider() during database boot (services/db.ts / composition-root) before issuing queries");
    }
    return sqliteProvider();
}
/**
 * Construct a Kysely handle over the event database. This is the only Kysely
 * construction path; the module-level `kysely` singleton below is built from
 * it with the boot-wired provider.
 */
export function createEventKysely(options) {
    return new Kysely({
        dialect: createDialect({
            backend: resolveDbBackend(),
            sqliteDatabase: options.sqliteDatabase,
        }),
    });
}
/** The shared, lazily-connected Kysely handle for the event database. */
export const kysely = createEventKysely({
    sqliteDatabase: currentSqliteDatabase,
});
//# sourceMappingURL=kysely.js.map