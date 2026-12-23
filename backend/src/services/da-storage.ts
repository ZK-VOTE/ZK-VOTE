import crypto from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3";
import { initDb } from "./db.js";
import {
  buildShareProof,
  encodeBlob,
  namespaceForCid,
  reconstructBlob,
  sha256Hex,
  type EncodedBlob,
} from "./da-erasure.js";
import type {
  DaVerificationResult,
  ShareFetcher,
  ShareResponse,
} from "./da-light-client.js";

export interface StoredDaBlob {
  cid: string;
  namespace: string;
  daRoot: string;
  contentHash: string;
  size: number;
  daHeight: bigint;
}

function database(): DatabaseType {
  const db = initDb();
  db.exec(`
    CREATE TABLE IF NOT EXISTS da_blobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      cid TEXT NOT NULL,
      namespace TEXT NOT NULL,
      da_root TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      content_size INTEGER NOT NULL,
      da_height TEXT NOT NULL DEFAULT '0',
      share_count INTEGER NOT NULL DEFAULT 6,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (tenant_id, cid), UNIQUE (tenant_id, da_root)
    );
    CREATE TABLE IF NOT EXISTS da_shares (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tenant_id TEXT NOT NULL DEFAULT 'default',
      da_root TEXT NOT NULL,
      share_index INTEGER NOT NULL,
      data_hex TEXT NOT NULL,
      leaf_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (tenant_id, da_root, share_index)
    );
  `);
  return db;
}

function defaultTenant(): string {
  return process.env.DA_TENANT_ID?.trim() || "default";
}

function storeEncodedBlob(
  db: DatabaseType,
  cid: string,
  encoded: EncodedBlob,
): void {
  const tenantId = defaultTenant();
  const insertBlob = db.prepare(`
    INSERT INTO da_blobs
      (tenant_id, cid, namespace, da_root, content_hash, content_size, da_height, share_count)
    VALUES (?, ?, ?, ?, ?, ?, '0', ?)
    ON CONFLICT(tenant_id, cid) DO UPDATE SET
      namespace=excluded.namespace, da_root=excluded.da_root,
      content_hash=excluded.content_hash, content_size=excluded.content_size,
      share_count=excluded.share_count
  `);
  const insertShare = db.prepare(`
    INSERT INTO da_shares (tenant_id, da_root, share_index, data_hex, leaf_hash)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id, da_root, share_index) DO UPDATE SET
      data_hex=excluded.data_hex, leaf_hash=excluded.leaf_hash
  `);
  const tx = db.transaction(() => {
    insertBlob.run(
      tenantId,
      cid,
      encoded.namespace,
      encoded.daRoot,
      encoded.contentHash,
      encoded.size,
      encoded.shares.length,
    );
    encoded.shares.forEach((share, index) => {
      insertShare.run(
        tenantId,
        encoded.daRoot,
        index,
        share.toString("hex"),
        encoded.leafHashes[index],
      );
    });
  });
  tx();
}

export function commitContent(cid: string, content: Buffer): StoredDaBlob {
  if (!Buffer.isBuffer(content) || content.length === 0)
    throw new Error("DA content must be a non-empty Buffer");
  const encoded = encodeBlob(content, namespaceForCid(cid));
  storeEncodedBlob(database(), cid, encoded);
  return {
    cid,
    namespace: encoded.namespace,
    daRoot: encoded.daRoot,
    contentHash: encoded.contentHash,
    size: encoded.size,
    daHeight: 0n,
  };
}

export function getStoredBlob(daRoot: string): StoredDaBlob | null {
  const row = database()
    .prepare(
      `
    SELECT cid, namespace, da_root, content_hash, content_size, da_height
    FROM da_blobs WHERE tenant_id = ? AND da_root = ?
  `,
    )
    .get(defaultTenant(), daRoot) as
    | {
        cid: string;
        namespace: string;
        da_root: string;
        content_hash: string;
        content_size: number;
        da_height: string;
      }
    | undefined;
  if (!row) return null;
  return {
    cid: row.cid,
    namespace: row.namespace,
    daRoot: row.da_root,
    contentHash: row.content_hash,
    size: row.content_size,
    daHeight: BigInt(row.da_height),
  };
}

export function countStoredBlobs(): number {
  const row = database()
    .prepare("SELECT COUNT(*) AS count FROM da_blobs WHERE tenant_id = ?")
    .get(defaultTenant()) as { count: number };
  return row.count;
}

export function getStoredContent(daRoot: string): Buffer | null {
  const blob = getStoredBlob(daRoot);
  if (!blob) return null;
  const rows = database()
    .prepare(
      `
    SELECT share_index, data_hex FROM da_shares
    WHERE tenant_id = ? AND da_root = ? ORDER BY share_index
  `,
    )
    .all(defaultTenant(), daRoot) as Array<{
    share_index: number;
    data_hex: string;
  }>;
  try {
    const content = reconstructBlob(
      rows.map((row) => ({
        index: row.share_index,
        data: Buffer.from(row.data_hex, "hex"),
      })),
      blob.size,
    );
    return sha256Hex(content) === blob.contentHash ? content : null;
  } catch {
    return null;
  }
}

export function recordSamplingAudit(
  result: DaVerificationResult,
  cid: string | null = null,
): void {
  database()
    .prepare(
      `
    INSERT INTO da_sampling_audit
      (tenant_id, cid, da_root, available, verified, sampled_indices,
       valid_samples, missing_samples, invalid_samples, error, duration_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    )
    .run(
      defaultTenant(),
      cid,
      result.root,
      result.available ? 1 : 0,
      result.verified ? 1 : 0,
      JSON.stringify(result.sampledIndices),
      result.validSamples,
      result.missingSamples,
      result.invalidSamples,
      result.error ?? null,
      result.durationMs,
    );
}

export const fetchStoredShare: ShareFetcher = async (
  root,
  index,
  namespace,
): Promise<ShareResponse | null> => {
  const db = database();
  const blob = db
    .prepare(
      `
    SELECT namespace FROM da_blobs WHERE tenant_id = ? AND da_root = ?
  `,
    )
    .get(defaultTenant(), root) as { namespace: string } | undefined;
  if (!blob || blob.namespace !== namespace) return null;
  const rows = db
    .prepare(
      `
    SELECT share_index, data_hex FROM da_shares
    WHERE tenant_id = ? AND da_root = ? ORDER BY share_index
  `,
    )
    .all(defaultTenant(), root) as Array<{
    share_index: number;
    data_hex: string;
  }>;
  const shares = rows.map((row) => ({
    index: row.share_index,
    data: Buffer.from(row.data_hex, "hex"),
  }));
  const target = shares.find((share) => share.index === index);
  if (!target || shares.length !== 6) return null;
  const leaves = shares.map((share) => {
    const prefix = Buffer.from("zkvote.da.leaf.v1:");
    const indexBytes = Buffer.alloc(4);
    indexBytes.writeUInt32BE(share.index);
    return crypto
      .createHash("sha256")
      .update(
        Buffer.concat([
          prefix,
          Buffer.from(namespace, "utf8"),
          indexBytes,
          share.data,
        ]),
      )
      .digest();
  });
  const proof = buildShareProof(leaves, index);
  if (proof.root !== root) return null;
  return { index, data: target.data, proof: proof.siblings, namespace, root };
};

export function clearDaStorageForTests(): void {
  const db = database();
  db.prepare("DELETE FROM da_shares WHERE tenant_id = ?").run(defaultTenant());
  db.prepare("DELETE FROM da_blobs WHERE tenant_id = ?").run(defaultTenant());
}
