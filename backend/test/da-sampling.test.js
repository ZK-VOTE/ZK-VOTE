import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDirectory = mkdtempSync(join(tmpdir(), "zkvote-da-"));
process.env.ZK_VOTE_DB_PATH = join(tempDirectory, "da-test.sqlite");
process.env.DA_TENANT_ID = "sampling-test";

const { resetDbConnection } = await import("../src/services/db.ts");
const { commitContent, fetchStoredShare, getStoredBlob } = await import("../src/services/da-storage.ts");
const { DaLightClient } = await import("../src/services/da-light-client.ts");
const { encodeBlob, namespaceForCid } = await import("../src/services/da-erasure.ts");

const body = Buffer.from(JSON.stringify({ version: 1, title: "Availability test" }));
const cid = "bafybeigdyrzt5sfp7udm7hu76uh5x6bgrt4h6qex4x5q7f6j2k3m4n5p6q";

after(() => {
  resetDbConnection();
  rmSync(tempDirectory, { recursive: true, force: true });
});

test("Pinata eviction fails before DA commit and sampled reconstruction passes after", async () => {
  const expected = encodeBlob(body, namespaceForCid(cid));
  const lightClient = new DaLightClient({ shareFetcher: fetchStoredShare, randomIndex: () => 0 });
  const request = {
    root: expected.daRoot,
    namespace: expected.namespace,
    contentHash: expected.contentHash,
    size: body.length,
  };
  // Simulate Pinata GC: the content exists at its CID, but the DA share store
  // has no shares yet, so Pinata alone cannot satisfy the availability gate.
  const noDaResult = await lightClient.verifyAvailability(request);
  assert.equal(noDaResult.verified, false);

  const commitment = commitContent(cid, body);
  assert.equal(commitment.daRoot, expected.daRoot);
  const persisted = getStoredBlob(commitment.daRoot);
  assert.ok(persisted);
  const result = await lightClient.verifyAvailability({
    root: persisted.daRoot,
    namespace: persisted.namespace,
    contentHash: persisted.contentHash,
    size: persisted.size,
  });
  assert.equal(result.verified, true);
  assert.equal(result.reconstructedHash, persisted.contentHash);
});

test("one hundred concurrent DA samples complete with no state leakage", async () => {
  const commitment = commitContent(cid, body);
  const blob = getStoredBlob(commitment.daRoot);
  assert.ok(blob);
  const requests = Array.from({ length: 100 }, async () => {
    const client = new DaLightClient({ shareFetcher: fetchStoredShare, randomIndex: () => 0 });
    return client.verifyAvailability({
      root: blob.daRoot,
      namespace: blob.namespace,
      contentHash: blob.contentHash,
      size: blob.size,
    });
  });
  const results = await Promise.all(requests);
  assert.equal(results.length, 100);
  assert.ok(results.every((result) => result.verified));
});
