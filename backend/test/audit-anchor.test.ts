/** External anchoring of the audit hash chain (#1098). */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  decodeAnchor,
  encodeAnchor,
  findAnchorMismatch,
} from "../src/services/audit-anchor.ts";
import { verifyAuditChain } from "../src/services/audit.ts";
import type { AuditLogRow } from "../src/services/db.ts";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const cutoff = now - 90 * DAY;

const row = (id: number, hash: string, prev: string, ageDays = 1) =>
  ({
    id,
    hash: hash.repeat(64),
    prev_hash: prev === "genesis" ? prev : prev.repeat(64),
    timestamp: new Date(now - ageDays * DAY).toISOString(),
  }) as AuditLogRow;

const anchorOf = (r: AuditLogRow) => decodeAnchor(encodeAnchor(r))!;

const rows = [row(1, "a", "genesis"), row(2, "b", "a"), row(3, "c", "b")];

test("anchor encoding round-trips within ManageData's 64 bytes", () => {
  const value = encodeAnchor(rows[2]);
  assert.ok(value.length <= 64);
  assert.deepEqual(decodeAnchor(value), {
    id: 3,
    rowTimeMs: Date.parse(rows[2].timestamp),
    hash: rows[2].hash,
  });
  assert.equal(decodeAnchor(Buffer.alloc(40)), null);
});

test("an untouched log matches its anchors", () => {
  assert.equal(findAnchorMismatch(rows, rows.map(anchorOf), cutoff), null);
});

test("a rewritten row is detected", () => {
  const rewritten = [rows[0], rows[1], row(3, "d", "b")];
  assert.equal(
    findAnchorMismatch(rewritten, [anchorOf(rows[2])], cutoff)?.id,
    3,
  );
});

test("truncating the tail or the head is detected", () => {
  const anchors = rows.map(anchorOf).reverse();
  assert.equal(findAnchorMismatch(rows.slice(0, 2), anchors, cutoff)?.id, 3);
  assert.equal(findAnchorMismatch(rows.slice(1), anchors, cutoff)?.id, 1);
  assert.equal(findAnchorMismatch([], anchors, cutoff)?.id, 3);
});

test("archived rows are accepted, but the first kept row must follow them", () => {
  const old = row(1, "a", "genesis", 120);
  assert.equal(
    findAnchorMismatch(rows.slice(1), [anchorOf(old)], cutoff),
    null,
  );
  assert.equal(
    findAnchorMismatch([row(2, "b", "e")], [anchorOf(old)], cutoff)?.id,
    2,
  );
});

test("a rotated chain still verifies from its first retained row", () => {
  const link = (id: number, prev_hash: string) => {
    const r = {
      id,
      timestamp: new Date(now).toISOString(),
      action: "a",
      endpoint: "POST /x",
      auth_token_id: null,
      ip_hash: null,
      request_id: null,
      params: null,
      status_code: 200,
      prev_hash,
    };
    // Same field order as insertAuditLog, so the chain format is pinned here.
    const hash = createHash("sha256")
      .update(
        JSON.stringify({
          timestamp: r.timestamp,
          action: r.action,
          endpoint: r.endpoint,
          authTokenId: r.auth_token_id,
          ipHash: r.ip_hash,
          requestId: r.request_id,
          params: r.params,
          statusCode: r.status_code,
          prevHash: prev_hash,
        }),
      )
      .digest("hex");
    return { ...r, hash } as AuditLogRow;
  };

  const first = link(5, "f".repeat(64));
  assert.equal(verifyAuditChain([first, link(6, first.hash)]).valid, true);
  assert.equal(verifyAuditChain([link(1, "f".repeat(64))]).valid, false);
});
