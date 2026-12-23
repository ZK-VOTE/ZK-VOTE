# Monitoring stack

`docker compose up` includes Prometheus and Grafana. Prometheus evaluates the rules in `prometheus/zkvote-alerts.yml`; Grafana loads the Prometheus datasource and the relayer dashboard from `grafana/provisioning/`.

Before starting the stack, set these values in the shell or a Compose `.env` file:

- `GRAFANA_ADMIN_PASSWORD`: a unique strong Grafana admin password.
- `RELAYER_METRICS_TOKEN_FILE`: path to a file containing exactly the backend `RELAYER_AUTH_TOKEN` value (no `Bearer ` prefix). The backend metrics route requires this bearer token.

The metrics-token file is mounted as a Docker secret into Prometheus and should not be committed. Grafana listens only on `127.0.0.1:3000`; Prometheus listens only on `127.0.0.1:9090`.
