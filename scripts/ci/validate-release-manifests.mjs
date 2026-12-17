#!/usr/bin/env node
/**
 * Release/compatibility manifest validation (issue #1083, partial).
 * - Validates release-manifest.json structure and upgrade-matrix invariants.
 * - Validates releases/compatibility-manifest.json basic shape.
 * - Fails on forbidden/ambiguous upgrade paths or malformed manifests.
 *
 * No external deps; JSON-schema-lite checks only.
 */
import fs from 'node:fs';

function read(p){ return JSON.parse(fs.readFileSync(p,'utf8')); }
const failures=[];

function req(cond,msg){ if(!cond) failures.push(msg); }

try {
  const rel = read('release-manifest.json');
  req(rel.schemaVersion === '1', 'release-manifest.schemaVersion must be "1"');
  req(Array.isArray(rel.releases) && rel.releases.length>0, 'release-manifest.releases must be non-empty');
  const versions = new Set();
  for (const r of rel.releases||[]) {
    req(typeof r.version === 'string', 'release.version must be string');
    req(!versions.has(r.version), `duplicate release version ${r.version}`);
    versions.add(r.version);
    req(r.components && typeof r.components==='object', `release ${r.version} missing components`);
    req(r.compatibility && typeof r.compatibility==='object', `release ${r.version} missing compatibility`);
  }
  const seenEdges = new Set();
  for (const e of rel.upgradeMatrix||[]) {
    const k = `${e.from}->${e.to}`;
    req(!seenEdges.has(k), `duplicate upgrade edge ${k}`);
    seenEdges.add(k);
    req(typeof e.supported === 'boolean', `upgrade edge ${k} missing boolean supported`);
    req(e.from !== e.to, `upgrade edge ${k} cannot be self-edge`);
    // if supported is false, notes must exist (explain path)
    if (e.supported === false) req(typeof e.notes === 'string' && e.notes.length>0, `forbidden upgrade edge ${k} must include notes`);
    // versions referenced should exist
    req(versions.has(e.from), `upgrade edge from unknown version ${e.from}`);
    req(versions.has(e.to), `upgrade edge to unknown version ${e.to}`);
  }
  // ensure forbidden path is explicit? at least no supported edge marked as forbidden by omission is required; we only validate declared edges.
  console.log(`release-manifest.json: ${rel.releases.length} releases, ${(rel.upgradeMatrix||[]).length} upgrade edges OK`);
} catch (e) {
  failures.push(`release-manifest.json: ${e.message}`);
}

try {
  const c = read('releases/compatibility-manifest.json');
  req(c.schemaVersion === 1, 'compatibility-manifest.schemaVersion must be 1');
  req(c.contracts && typeof c.contracts==='object', 'compatibility-manifest.contracts missing');
  req(Array.isArray(c.upgradeOrder), 'compatibility-manifest.upgradeOrder missing');
  req(Array.isArray(c.rollbackOrder), 'compatibility-manifest.rollbackOrder missing');
  const names = Object.keys(c.contracts||{});
  for (const n of c.upgradeOrder||[]) req(names.includes(n), `upgradeOrder references unknown contract ${n}`);
  for (const n of c.rollbackOrder||[]) req(names.includes(n), `rollbackOrder references unknown contract ${n}`);
  for (const [name, def] of Object.entries(c.contracts||{})) {
    req(Number.isInteger(def.version), `${name}.version must be integer`);
    req(Number.isInteger(def.minVersion), `${name}.minVersion must be integer`);
    req(def.version >= def.minVersion, `${name}.version must be >= minVersion`);
  }
  console.log(`releases/compatibility-manifest.json: ${names.length} contracts OK`);
} catch (e) {
  failures.push(`releases/compatibility-manifest.json: ${e.message}`);
}

if (failures.length) {
  console.error('Manifest validation FAILED:');
  for (const f of failures) console.error(' - ' + f);
  process.exit(1);
}
console.log('Manifest validation passed.');
