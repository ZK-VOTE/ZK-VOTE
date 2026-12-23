import type { Database as DatabaseType } from "better-sqlite3";
import { type Kysely, type Transaction } from "kysely";
/** Apply the tenant-scoped DA tables and auditable legacy backfills. */
export declare function up(kysely: Kysely<any> | Transaction<any>, sqlite: DatabaseType): Promise<void>;
//# sourceMappingURL=001_da_availability.d.ts.map