# Frontend error reporting

The web app sends scrubbed errors as OTLP/HTTP JSON logs to
`{VITE_ERROR_REPORTING_ENDPOINT}/v1/logs`. An empty endpoint disables reporting.

## Collector

The browser posts cross-origin, so the collector must allow the app's origin:

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
        cors:
          allowed_origins: ["https://your-app.example"]
```

Serve it over HTTPS.

## Event contents

Error type, scrubbed message and stack, React component stack, request id, route
template, numeric DAO id, release (commit SHA), environment and the last 20
navigation and failed-API breadcrumbs. Wallet addresses, proof and nullifier
values, vote choices, URL queries and DAO or proposal names are removed.

## Sampling and limits

`VITE_ERROR_SAMPLE_RATE` (0 to 1) and `VITE_ERROR_MAX_PER_MINUTE` (per tab).

## Source maps

Set the repository variable `SOURCEMAP_R2_BUCKET` to a **private** R2 bucket (no
custom domain and no `r2.dev` access). The Cloudflare API token needs R2 write
access. The deploy uploads maps under `<commit sha>/` and deletes them from the
published site. To symbolicate a stack, download the maps for the event's release:

```bash
npx wrangler r2 object get <bucket>/<sha>/assets/<file>.js.map --file <file>.js.map --remote
```
