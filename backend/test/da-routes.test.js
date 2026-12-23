import assert from "node:assert/strict";
import { after, test } from "node:test";
import express from "express";
import request from "supertest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDirectory = mkdtempSync(join(tmpdir(), "zkvote-da-routes-"));
process.env.ZK_VOTE_DB_PATH = join(tempDirectory, "routes.sqlite");
process.env.DA_TENANT_ID = "route-test";
process.env.RELAYER_AUTH_TOKEN = "da-route-test-token";

const { resetDbConnection } = await import("../src/services/db.ts");
const daRoutes = (await import("../src/routes/da.ts")).default;
const metricsRoutes = (await import("../src/routes/metrics.ts")).default;
const app = express();
app.use(express.json({ limit: "100kb" }));
app.use(daRoutes);
app.use(metricsRoutes);

after(() => {
  resetDbConnection();
  rmSync(tempDirectory, { recursive: true, force: true });
});

test("DA API authenticates commits, proves availability, and serves reconstructed content", async () => {
  const content = Buffer.from(JSON.stringify({ version: 1, title: "route integration" }));
  const unauthorized = await request(app)
    .post("/da/commit")
    .send({ cid: "bafy-route-test", contentBase64: content.toString("base64") });
  assert.equal(unauthorized.status, 401);

  const commit = await request(app)
    .post("/da/commit")
    .set("X-Relayer-Auth", "da-route-test-token")
    .send({ cid: "bafy-route-test", contentBase64: content.toString("base64") });
  assert.equal(commit.status, 201);
  assert.equal(commit.body.verified, true);

  const availability = await request(app).get(`/da/${commit.body.daRoot}/availability`);
  assert.equal(availability.status, 200);
  assert.equal(availability.body.verified, true);

  const recovered = await request(app).get(`/da/${commit.body.daRoot}/content`);
  assert.equal(recovered.status, 200);
  assert.equal(recovered.headers["x-content-hash"], commit.body.contentHash);
  assert.deepEqual(recovered.body, JSON.parse(content.toString("utf8")));
});

test("Prometheus endpoint exports sampling and blob metrics", async () => {
  const response = await request(app).get("/metrics");
  assert.equal(response.status, 200);
  assert.match(response.text, /zkvote_da_sampling_total/);
  assert.match(response.text, /zkvote_da_sampling_duration_seconds/);
  assert.match(response.text, /zkvote_da_stored_blobs/);
});
