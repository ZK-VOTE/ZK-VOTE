/**
 * Scheduled restore drill for event archives (#1090).
 *
 * Each run samples a few archive records and re-reads their files. A sample
 * passes only if the file's checksum and state commitment verify and the
 * decoded event count matches the record. Failures increment a counter that
 * the Prometheus alert in monitoring/prometheus/archival-alerts.yml watches.
 *
 * The drill never writes to the live database: verification reads the archive
 * file and the archive registry only.
 *
 * Complexity: sampling is O(k) expected time and O(k) space for k <= n
 * (random index draws into a set), with k fixed at DRILL_SAMPLE_SIZE. Each
 * sample costs one archive read, O(size of archive).
 */

import { getArchiveIndex, verifyArchivedState, type ArchiveRecord } from "./archival.js";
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

/** Verify one archive from its file, checksum, commitment and event count. */
function drillOne(record: ArchiveRecord): DrillSampleResult {
  const base = { archiveId: record.archive_id, daoId: record.dao_id };
  const verification = verifyArchivedState(record.archive_id);
  if (!verification.valid) {
    return { ...base, passed: false, reason: verification.reason ?? "verification failed" };
  }
  const decoded = verification.events?.length ?? -1;
  if (decoded !== record.event_count) {
    return {
      ...base,
      passed: false,
      reason: `event count mismatch: record ${record.event_count}, decoded ${decoded}`,
    };
  }
  return { ...base, passed: true };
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
