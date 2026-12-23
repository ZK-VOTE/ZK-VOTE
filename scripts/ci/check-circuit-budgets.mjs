#!/usr/bin/env node
/**
 * Circuit constraint/artifact size budget gate (issue #1088).
 *
 * - Reads circuits/circuit-budgets.json.
 * - For each circuit, if build artifacts exist (r1cs/wasm/zkey), measures them.
 * - Fails on absolute-budget breach or growth-threshold breach vs recorded baseline.
 * - Emits a per-circuit delta report (markdown + json) to stdout / optional file.
 *
 * Modes:
 *   --check   (default) enforce budgets; exit 1 on breach
 *   --record  record measured sizes into the baseline fields (when artifacts exist)
 *
 * This script does not compile circuits; it measures existing artifacts.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const budgetPath = path.join(root, 'circuits', 'circuit-budgets.json');
const mode = process.argv.includes('--record') ? 'record' : 'check';
const reportJson = process.argv.includes('--report-json')
  ? process.argv[process.argv.indexOf('--report-json') + 1]
  : null;

function readJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }
function exists(p) { try { fs.accessSync(p); return true; } catch { return false; } }
function statSize(p) { return fs.statSync(p).size; }

function parseR1csConstraints(r1csPath) {
  // r1cs binary: magic "r1cs" (4) + version (4) + nSections (4) + ... section headers.
  // Section type 2 = constraints: nConstraints (8 bytes) in v1? This is format-dependent.
  // To avoid false parsing, fall back to null and rely on wasm/zkey budgets unless a
  // sidecar .constraints.txt / snarkjs json is present.
  const sidecarTxt = r1csPath.replace(/\.r1cs$/, '.r1cs.info.txt');
  if (exists(sidecarTxt)) {
    const m = fs.readFileSync(sidecarTxt, 'utf8').match(/# of Constraints:\s*(\d+)/i);
    if (m) return Number(m[1]);
  }
  const sidecarJson = r1csPath.replace(/\.r1cs$/, '.r1cs.json');
  if (exists(sidecarJson)) {
    try {
      const j = readJson(sidecarJson);
      if (typeof j.nConstraints === 'number') return j.nConstraints;
    } catch {}
  }
  return null;
}

const budget = readJson(budgetPath);
const circuits = budget.circuits || {};
const results = [];
let failures = [];

for (const [name, cfg] of Object.entries(circuits)) {
  const base = path.join(root, 'circuits', name);
  const wasm = `${base}.wasm`;
  const zkey = `${base}.zkey`;
  const r1cs = `${base}.r1cs`;
  // also check build/ subdir common layout
  const alt = (ext) => path.join(root, 'circuits', 'build', `${name}${ext}`);
  const wasmPath = exists(wasm) ? wasm : (exists(alt('.wasm')) ? alt('.wasm') : null);
  const zkeyPath = exists(zkey) ? zkey : (exists(alt('.zkey')) ? alt('.zkey') : null);
  const r1csPath = exists(r1cs) ? r1cs : (exists(alt('.r1cs')) ? alt('.r1cs') : null);

  const measured = {
    constraints: r1csPath ? parseR1csConstraints(r1csPath) : null,
    wasmBytes: wasmPath ? statSize(wasmPath) : null,
    zkeyBytes: zkeyPath ? statSize(zkeyPath) : null,
  };

  const baseline = cfg.baseline || {};
  const deltas = {};
  for (const k of ['constraints', 'wasmBytes', 'zkeyBytes']) {
    const m = measured[k];
    const b = baseline[k];
    const limit = cfg[k] || {};
    const max = limit.max;
    const pct = limit.maxGrowthPct ?? budget.defaultMaxGrowthPct ?? 15;
    let status = 'skipped';
    let deltaPct = null;
    if (m == null) {
      status = 'no-artifact';
    } else {
      status = 'ok';
      if (typeof b === 'number' && b > 0) {
        deltaPct = ((m - b) / b) * 100;
        if (deltaPct > pct) {
          status = 'breach-growth';
          failures.push(`${name}: ${k} grew ${deltaPct.toFixed(2)}% (${b} -> ${m}) > ${pct}%`);
        }
      }
      if (typeof max === 'number' && m > max) {
        status = 'breach-absolute';
        failures.push(`${name}: ${k} ${m} exceeds absolute max ${max}`);
      }
    }
    deltas[k] = { measured: m, baseline: typeof b === 'number' ? b : null, deltaPct, max, maxGrowthPct: pct, status };
  }

  if (mode === 'record') {
    if (!cfg.baseline) cfg.baseline = {};
    for (const k of ['constraints', 'wasmBytes', 'zkeyBytes']) {
      if (measured[k] != null) cfg.baseline[k] = measured[k];
    }
  }

  results.push({ circuit: name, measured, deltas, artifacts: { wasm: !!wasmPath, zkey: !!zkeyPath, r1cs: !!r1csPath } });
}

if (mode === 'record') {
  budget.generatedAt = new Date().toISOString();
  fs.writeFileSync(budgetPath, JSON.stringify(budget, null, 2) + '\n');
  console.log(`Recorded baselines where artifacts existed -> ${path.relative(root, budgetPath)}`);
}

const lines = [];
lines.push('# Circuit budget report');
lines.push('');
lines.push(`Mode: ${mode}`);
lines.push('');
lines.push('| Circuit | constraints | wasm bytes | zkey bytes | status |');
lines.push('|---|---:|---:|---:|---|');
for (const r of results) {
  const fmt = (k) => {
    const d = r.deltas[k];
    if (d.measured == null) return 'n/a';
    const delta = d.deltaPct == null ? '' : ` (${d.deltaPct >= 0 ? '+' : ''}${d.deltaPct.toFixed(2)}%)`;
    return `${d.measured}${delta}`;
  };
  const status = Object.values(r.deltas).some(d => String(d.status).startsWith('breach')) ? 'BREACH' :
                 Object.values(r.deltas).every(d => d.status === 'no-artifact') ? 'no-artifact' : 'ok';
  lines.push(`| ${r.circuit} | ${fmt('constraints')} | ${fmt('wasmBytes')} | ${fmt('zkeyBytes')} | ${status} |`);
}
lines.push('');
if (failures.length) {
  lines.push('## Breaches');
  for (const f of failures) lines.push(`- ${f}`);
} else {
  lines.push('No budget breaches detected (measured artifacts only).');
}
const report = lines.join('\n') + '\n';
console.log(report);

if (reportJson) {
  fs.writeFileSync(reportJson, JSON.stringify({ mode, failures, results }, null, 2));
}

if (mode === 'check' && failures.length) {
  process.exit(1);
}
