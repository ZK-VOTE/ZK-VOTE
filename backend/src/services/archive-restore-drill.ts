/**
 * Scheduled restore drill for event archives (#1090).
 *
 * Each run samples a few archives and restores each into a throwaway in-memory
 * database. The live database is only read. Failures increment a counter that
 * monitoring/prometheus/archival-alerts.yml watches.
 *
 * Complexity: sampling is O(k) expected time and space, with k fixed at
 * DRILL_SAMPLE_SIZE. Each sample is O(e log e) time and O(e) space for e
 * events in the archive (the commitment sorts them).
 */

import fs from "fs";
import Database from "better-sqlite3";
import {
  computeStateCommitment,
  getArchiveIndex,
  insertArchivedRows,
  manifestPathFor,
  verifyArchivedState,
  type ArchiveManifest,
  type ArchiveRecord,
} from "./archival.js";
import { getDb } from "./db.js";
import { WatermarkScheduler } from "./indexer-scheduler.js";
import { log } from "./logger.js";
import { archiveRestoreDrillTotal } from "./metrics.js";

export const DRILL_SAMPLE_SIZE = 3;
export const DRILL_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface DrillSampleResult {
  archiveId: string;
  daoId: number;
  passed: boolean;
  reason?: string;
}

export interface DrillRunResult {
  sampled: number;
  passed: number;
  failed: number;
  results: DrillSampleResult[];
}

/**
 * Pick up to `k` distinct items uniformly at random.
 * Expected O(k) time and O(k) space when k <= items.length.
 */
export function sampleRecords<T>(items: readonly T[], k: number, random: () => number = Math.random): T[] {
  const want = Math.min(k, items.length);
  const picked = new Set<number>();
  while (picked.size < want) {
    picked.add(Math.floor(random() * items.length));
  }
  return [...picked].map((i) => items[i]!);
}

/**
 * Restore one archive into an in-memory scratch database that has the live
 * partition's exact schema, then compare what comes back out with the registry
 * record and manifest (both captured from the indexer at archival time), and
 * with any of those rows the indexer still holds.
 */
function drillOne(record: ArchiveRecord): DrillSampleResult {
  const base = { archiveId: record.archive_id, daoId: record.dao_id };
  const fail = (reason: string): DrillSampleResult => ({ ...base, passed: false, reason });

  const { valid, reason, events } = verifyArchivedState(record.archive_id);
  if (!valid || !events) return fail(reason ?? "verification failed");

  let manifest: ArchiveManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPathFor(record.file_path), "utf8"));
  } catch {
    return fail("manifest is missing or unreadable");
  }
  if (manifest.checksum !== record.checksum || manifest.commitment !== record.commitment) {
    return fail("manifest does not match the registry record");
  }

  const live = getDb();
  const tableName = `events_${Number(record.dao_id)}`;
  const schema = live
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?")
    .get(tableName) as { sql: string } | undefined;
  if (!schema) return fail(`indexer table ${tableName} does not exist`);

  const scratch = new Database(":memory:");
  try {
    scratch.exec(schema.sql);
    insertArchivedRows(scratch, tableName, events);
    const restored = scratch.prepare(`SELECT * FROM ${tableName}`).all() as Array<{ id: number }>;
    if (restored.length !== manifest.eventCount) {
      return fail(`restored ${restored.length} rows, manifest has ${manifest.eventCount}`);
    }
    if (computeStateCommitment(restored) !== manifest.commitment) {
      return fail("restored rows do not reproduce the state commitment");
    }

    const findLive = live.prepare(`SELECT * FROM ${tableName} WHERE id = ?`);
    for (const row of restored) {
      const current = findLive.get(row.id);
      if (current && computeStateCommitment([current]) !== computeStateCommitment([row])) {
        return fail(`row ${row.id} differs from the indexer`);
      }
    }
    return { ...base, passed: true };
  } catch (err) {
    return fail(`scratch restore failed: ${(err as Error).message}`);
  } finally {
    scratch.close();
  }
}

/** Run one drill cycle over a random sample of archives. */
export function runRestoreDrill(random: () => number = Math.random): DrillRunResult {
  const sample = sampleRecords(getArchiveIndex(), DRILL_SAMPLE_SIZE, random);
  const results = sample.map(drillOne);

  for (const r of results) {
    archiveRestoreDrillTotal.inc({ result: r.passed ? "passed" : "failed" });
    if (!r.passed) {
      log("error", "archive_restore_drill_failed", { archiveId: r.archiveId, reason: r.reason });
    }
  }
  const passed = results.filter((r) => r.passed).length;
  log("info", "archive_restore_drill_complete", { sampled: results.length, passed });
  return { sampled: results.length, passed, failed: results.length - passed, results };
}

let drillScheduler: WatermarkScheduler | null = null;

/** Start the scheduled drill. Calling it again replaces the existing schedule. */
export function startRestoreDrillTask(intervalMs: number = DRILL_INTERVAL_MS): void {
  void stopRestoreDrillTask();
  drillScheduler = new WatermarkScheduler({
    intervalMs,
    runCycle: async (signal) => {
      if (signal.aborted) return;
      runRestoreDrill();
    },
    onOverrun: (skippedRuns, reason) => {
      log("warn", "archive_restore_drill_skipped", { skippedRuns, reason });
    },
    onError: (error) => {
      archiveRestoreDrillTotal.inc({ result: "error" });
      log("error", "archive_restore_drill_error", { error: error.message });
    },
  });
  drillScheduler.start();
  log("info", "archive_restore_drill_started", { intervalMs });
}

/** Stop the drill, resolving once any in-flight cycle has unwound. */
export async function stopRestoreDrillTask(): Promise<void> {
  const scheduler = drillScheduler;
  if (!scheduler) return;
  drillScheduler = null;
  await scheduler.stop();
  log("info", "archive_restore_drill_stopped");
}
