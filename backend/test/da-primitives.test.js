import assert from "node:assert/strict";
import test from "node:test";
import {
  buildShareProof,
  encodeBlob,
  reconstructBlob,
  shareLeafHash,
  verifyShareProof,
} from "../src/services/da-erasure.ts";
import { DaLightClient } from "../src/services/da-light-client.ts";

const content = Buffer.from("proposal metadata: erasure recovery test");
const encoded = encodeBlob(content, "ab".repeat(29));
const inputs = encoded.shares.map((data, index) => ({ index, data }));
const leaves = inputs.map(({ index, data }) => shareLeafHash(encoded.namespace, index, data));

test("four independent shards reconstruct the original blob", () => {
  const reconstructed = reconstructBlob([inputs[0], inputs[2], inputs[4], inputs[5]], content.length);
  assert.deepEqual(reconstructed, content);
});

test("share inclusion proofs reject modified payloads", () => {
  const proof = buildShareProof(leaves, 2);
  assert.equal(proof.root, encoded.daRoot);
  const changed = Buffer.from(encoded.shares[2]);
  changed[0] ^= 0xff;
  const changedLeaf = shareLeafHash(encoded.namespace, 2, changed);
  assert.notDeepEqual(changedLeaf, leaves[2]);
  assert.equal(verifyShareProof(encoded.namespace, 2, changed, proof.siblings, encoded.daRoot), false);
});

test("availability sampling tolerates at most two unavailable shares", async () => {
  const verify = async (missing) => {
    const client = new DaLightClient({
      randomIndex: () => 0,
      shareFetcher: async (_root, index) => {
        if (missing.has(index)) return null;
        return {
          index,
          data: encoded.shares[index],
          proof: buildShareProof(leaves, index).siblings,
          namespace: encoded.namespace,
          root: encoded.daRoot,
        };
      },
    });
    return client.verifyAvailability({
      root: encoded.daRoot,
      namespace: encoded.namespace,
      contentHash: encoded.contentHash,
      size: encoded.size,
    });
  };

  assert.equal((await verify(new Set([5]))).verified, true);
  assert.equal((await verify(new Set([4, 5]))).verified, true);
  assert.equal((await verify(new Set([3, 4, 5]))).verified, false);
});
