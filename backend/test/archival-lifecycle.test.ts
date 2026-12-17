import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addEvent, closeDb, getDb, initDb } from "../src/services/db.js";
import {
  manifestPathFor,
  restoreArchivedState,
  runArchivalJob,
  startArchivalTask,
  stopArchivalTask,
  getArchivalSchedulerStats,
} from "../src/services/archival.js";
import {
  runRestoreDrill,
  startRestoreDrillTask,
  stopRestoreDrillTask,
} from "../src/services/archive-restore-drill.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zkv-archival-"));
const DAO = 4242;
const count = () => (getDb().prepare(`SELECT COUNT(*) AS n FROM events_${DAO}`).get() as { n: number }).n;

test.before(() => {
  initDb(path.join(dir, "test.db"));
  const old = "2000-01-01T00:00:00.000Z";
  for (const [i, type] of ["proposal_created", "vote_cast", "proposal_closed"].entries()) {
    addEvent({ daoId: DAO, type, data: { proposalId: 1, i }, ledger: 100 + i, txHash: `tx${i}`, timestamp: old, verified: true });
  }
});

test.after(() => {
  closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
});

test("archival writes a manifest, keeps retention metadata, then deletes live rows", async () => {
  const before = count();
  const result = await runArchivalJob({ archiveDir: dir, ageDays: 1, retentionDays: 30 });
  assert.equal(result.success, true, result.error);
  const [record] = result.records;
  assert.ok(record);
  const manifest = JSON.parse(fs.readFileSync(manifestPathFor(record.file_path), "utf8"));
  assert.equal(manifest.eventCount, before);
  assert.equal(manifest.checksum, record.checksum);
  assert.equal(manifest.fromLedger, 100);
  assert.equal(manifest.toLedger, 102);
  assert.ok(Date.parse(manifest.retainUntil) > Date.now() + 29 * 86_400_000);
  assert.equal(count(), 0);
});

test("restore drill restores the sample into a scratch database without touching live rows", () => {
  const run = runRestoreDrill();
  assert.deepEqual([run.sampled, run.failed], [1, 0], JSON.stringify(run.results));
  assert.equal(count(), 0);
});

test("live restore puts the archived rows back", async () => {
  const id = (getDb().prepare("SELECT archive_id FROM archive_records").get() as { archive_id: string }).archive_id;
  const restored = await restoreArchivedState(id);
  assert.equal(restored.success, true, restored.error);
  assert.equal(count(), 3);
});

test("restore drill fails when the indexer row diverges from the archive", () => {
  getDb().prepare(`UPDATE events_${DAO} SET tx_hash = 'changed' WHERE ledger = 101`).run();
  const run = runRestoreDrill();
  assert.equal(run.failed, 1);
  assert.match(run.results[0]!.reason!, /differs from the indexer/);
});

test("restore drill fails on a tampered archive file", () => {
  const { file_path } = getDb().prepare("SELECT file_path FROM archive_records").get() as { file_path: string };
  fs.appendFileSync(file_path, "x");
  const run = runRestoreDrill();
  assert.equal(run.failed, 1);
});

test("scheduled tasks start and stop cleanly", async () => {
  startArchivalTask(60_000);
  startRestoreDrillTask(60_000);
  assert.ok(getArchivalSchedulerStats());
  await stopRestoreDrillTask();
  await stopArchivalTask();
  assert.equal(getArchivalSchedulerStats(), null);
});
