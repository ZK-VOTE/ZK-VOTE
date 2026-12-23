import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDirectory = mkdtempSync(join(tmpdir(), "zkvote-da-topology-"));
process.env.ZK_VOTE_DB_PATH = join(tempDirectory, "topology.sqlite");
process.env.DA_TENANT_ID = "dao-alpha";

const { resetDbConnection, initDb } = await import("../src/services/db.ts");
const { commitContent, getStoredBlob } = await import("../src/services/da-storage.ts");

after(() => {
  resetDbConnection();
  rmSync(tempDirectory, { recursive: true, force: true });
});

test("persistent DA schema isolates tenants and keeps decimal BigInt identifiers", () => {
  const db = initDb();
  const alpha = commitContent("bafy-alpha", Buffer.from("tenant scoped payload"));
  assert.ok(getStoredBlob(alpha.daRoot));

  process.env.DA_TENANT_ID = "dao-beta";
  assert.equal(getStoredBlob(alpha.daRoot), null);
  const beta = commitContent("bafy-alpha", Buffer.from("tenant scoped payload"));
  assert.equal(beta.daRoot, alpha.daRoot);
  assert.ok(getStoredBlob(beta.daRoot));

  const columns = db.prepare("PRAGMA table_info(proposal_da)").all();
  assert.ok(columns.some((column) => column.name === "dao_id" && column.type === "TEXT"));
  assert.ok(columns.some((column) => column.name === "proposal_id" && column.type === "TEXT"));
});
