#!/usr/bin/env node
/**
 * Admin export of an election audit bundle (#1092).
 *
 * Usage: ZKVOTE_MASTER_KEY=... node scripts/audit/export-bundle.mjs <daoId> <proposalId> <out-dir>
 * ZKVOTE_RELAYER_URL defaults to http://localhost:3001.
 * The key is read from the environment so it never appears in the process list.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const [daoId, proposalId, outDir] = process.argv.slice(2);
const key = process.env.ZKVOTE_MASTER_KEY;
if (!outDir || !key) {
  process.stderr.write("usage: ZKVOTE_MASTER_KEY=... export-bundle.mjs <daoId> <proposalId> <out-dir>\n");
  process.exit(2);
}

const base = process.env.ZKVOTE_RELAYER_URL ?? "http://localhost:3001";
const url = `${base}/audit/bundles/${encodeURIComponent(daoId)}/${encodeURIComponent(proposalId)}`;
const res = await fetch(url, { headers: { "x-master-key": key } });
if (!res.ok) {
  process.stderr.write(`export failed: HTTP ${res.status} ${await res.text()}\n`);
  process.exit(1);
}

const { files } = await res.json();
mkdirSync(outDir, { recursive: true });
for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(outDir, basename(name)), content);
}
process.stdout.write(`wrote ${Object.keys(files).length} files to ${outDir}\n`);
