# Issue #506 Monitoring Signals

The service exports metrics from its shared `prom-client@15.1.3` registry at
`/metrics`; Prometheus scrapes the backend through the existing relayer job.
Alert rules are in `prometheus/zkvote-alerts.yml` and are syntax-checked in CI.

| Metric | Bounded labels | Alert / operational response |
|---|---|---|
| `zkvote_proof_submissions_total` | `status`: confirmed, failed, rejected, error | Rejection spike: inspect redacted route correlation and contract simulation outcomes. `rejected` is intentionally generic, not proof-invalid classification. |
| `zkvote_vote_nullifier_conflicts_total` | None | Elevated duplicate receipt conflicts: investigate replay/idempotency and contract event state; values/IDs are not labels. This detects backend-known conflicts, not every on-chain conflict. |
| `zkvote_rate_limit_rejections_total` | `limiter`: fixed catalogue; unknown names collapse to `other` | Sustained saturation: inspect traffic and abuse signals; preserve configured limits until reviewed. |
| `zkvote_job_scheduler_runs_total` | `outcome`: success, failure, skipped | Failure: inspect `job_scheduler_tick_error`, DB availability, and maintenance/reconciliation status. |
| `zkvote_endpoint_healthy`, `zkvote_endpoint_latency_ewma_seconds`, `zkvote_endpoint_requests_total` | configured dependency/endpoint, operation class, outcome | Horizon unhealthy/error/latency: check endpoint pool and confirmation state. Never treat a timeout as a successful write; reconcile before retrying. |
| `zkvote_db_write_healthy` | None | Database write failure: protect pending work, inspect DB/WAL and migration status. Local WAL persistence does not mean Litestream/S3 replication is complete. |
| `zkvote_cross_tenant_denial_total` | bounded resource type and reason | Any increase: investigate authorization, cache keys, background jobs, and tenant context; preserve audit records. |
| `zkvote_http_requests_total`, `zkvote_http_request_duration_seconds` | method, normalized route, status | 5xx/p95 degradation: inspect service dependencies and route saturation. |

No wallet addresses, tenant IDs, DAO/proposal IDs, nullifiers, transaction
hashes, request text, or secrets are Prometheus labels. Access-log and Horizon
evidence must be correlated with redacted request/operation IDs under the
incident response policy. Alerts detect anomalies; they do not prove or prevent
cryptographic failures. Litestream remote-replication lag remains an external
operational signal and is not inferred from local database health.