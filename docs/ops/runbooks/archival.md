# Runbook: event archival and restore drill

Archival moves old indexed events into compressed archive files (`archive_records` registry). It runs on the `ARCHIVAL_INTERVAL_MS` schedule and is started and stopped by the server process (`backend/src/index.ts`). It is disabled in test mode.

The restore drill runs every 24 hours. It samples 3 archives at random and verifies each file's checksum, state commitment and event count against its registry record. It never writes to the live database.

## Metrics and alerts

- `zkvote_archival_runs_total{status}`: `success`, `failed`, `cancelled`.
- `zkvote_archival_duration_seconds`: run duration.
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
