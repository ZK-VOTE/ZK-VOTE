# Runbook: event archival and restore drill

Archival moves old indexed events into compressed archive files (`archive_records` registry). It runs on the `ARCHIVAL_INTERVAL_MS` schedule and is started and stopped by the server process (`backend/src/index.ts`). It is disabled in test mode.

The restore drill runs every 24 hours. It samples 3 archives at random and restores each into an in-memory scratch database with the live table's schema. The restored count and state commitment must match the manifest, and any of those rows still in the indexer must be identical. It never writes to the live database.

## Retention and compaction policy

- **Hot:** events stay in the live tables for `ARCHIVAL_AGE_DAYS` (default 90), and only events of closed proposals are archived.
- **Verify before compaction:** the archive is written through a temp file and fsync, re-read, and compared with the selected rows. Live rows are deleted only after that passes; the WAL is then checkpointed.
- **Cold:** every archive has a `<file>.manifest.json` and a `retainUntil` date, `ARCHIVE_RETENTION_DAYS` (default 365) after creation.
- **Expiry:** archives are election evidence and are never deleted automatically. After `retainUntil`, an operator may remove them if the latest drill passed.

## Metrics and alerts

- `zkvote_archival_runs_total{status}`: `success`, `failed`, `cancelled`.
- `zkvote_archival_duration_seconds`: run duration.
- `zkvote_archival_last_success_timestamp_seconds`: lag is `time()` minus this value.
- `zkvote_archive_restore_drill_total{result}`: `passed`, `failed`, `error`.

Alerts are in `monitoring/prometheus/archival-alerts.yml`.

## archival-failing

1. Read the logs for `periodic_archival_failed` or `archival_job_failed`.
2. Check free disk space in the archive directory and the database file size.
3. Fix the cause. The next scheduled run retries from the existing watermark.

## archival-stalled

1. Confirm the process is running and `archival_task_started` was logged at boot.
2. If the process restarted often, check for `archival_run_skipped` (a run overran the interval).

## restore-drill-mismatch

1. Find the archive id in the log line `archive_restore_drill_failed`.
2. Read its `reason`. A checksum mismatch means the file changed on disk after it was written. Treat as tampering until proven otherwise: keep the file, do not delete it, and escalate.
3. Re-run the drill manually with `runRestoreDrill()` from a one-off script to confirm the result.

## Stopping cleanly

On `SIGTERM`, the server stops the drill and then archival before closing the database. An in-flight archive batch is aborted, and its temporary file is removed. No manual step is needed.
