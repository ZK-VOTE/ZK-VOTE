#!/usr/bin/env node
/**
 * check-import-cycles — fail the build on module import cycles (#1072).
 *
 * Scans every TypeScript module under backend/src for relative imports
 * ("./x.js", "../x.js"), resolves them to sibling .ts files, builds the module
 * graph and reports every cycle. Dependency cycles (the historical
 * services/db.ts to services/kysely.ts pair) prevent deterministic unit tests
 * and clean injection, so CI fails when one appears. Cycles that are
 * knowingly unavoidable are allowlisted below with a justification recorded in
 * backend/docs/SINGLETONS.md; the allowlist is expected to shrink, never grow.
 *
 *   npm run cycles:check
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const ROOT = resolve(new URL("..", import.meta.url).pathname);

/** Remaining cycles, encoded as sorted "src/a.ts|src/b.ts" module pairs. */
const ALLOWED_CYCLE_PAIRS = new Set([
  // Add entries only with a documented justification in
  // backend/docs/SINGLETONS.md. The db.ts / kysely.ts pair must never return
  // here — that cycle is the reason this check exists.
]);

function listFiles(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      listFiles(full, acc);
    } else if (entry.endsWith(".ts")) {
      acc.push(full);
    }
  }
  return acc;
}

function resolveSpecifier(fromFile, specifier) {
  if (!specifier.startsWith(".")) return null;
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [`${base}.ts`, `${base}.tsx`, join(base, "index.ts")];
  for (const candidate of candidates) {
    try {
      if (statSync(candidate).isFile()) return candidate;
    } catch {
      /* not present */
    }
  }
  return null;
}

const IMPORT_RE = /(?:from\s+|import\()\s*["'](\.{1,2}\/[^"']+)["']/g;

const files = listFiles(join(ROOT, "src"));
const graph = new Map(files.map((file) => [file, new Set()]));

for (const file of files) {
  const source = readFileSync(file, "utf-8");
  let match;
  while ((match = IMPORT_RE.exec(source)) !== null) {
    const target = resolveSpecifier(file, match[1]);
    if (target) graph.get(file).add(target);
  }
}

function findCycles() {
  const cycles = [];
  const state = new Map(files.map((file) => [file, "new"]));
  const stack = [];

  function visit(node) {
    state.set(node, "onstack");
    stack.push(node);
    for (const next of graph.get(node) ?? []) {
      const status = state.get(next);
      if (status === "onstack") {
        const idx = stack.indexOf(next);
        cycles.push(stack.slice(idx).concat(next));
      } else if (status === "new") {
        visit(next);
      }
    }
    stack.pop();
    state.set(node, "done");
  }

  for (const file of files) {
    if (state.get(file) === "new") visit(file);
  }
  return cycles;
}

const cycles = findCycles();

function rel(file) {
  return file.slice(ROOT.length + 1);
}

function pairKey(a, b) {
  return [rel(a), rel(b)].sort().join("|");
}

const violations = [];
for (const cycle of cycles) {
  const nodes = cycle.slice(0, -1);
  const pairs = [];
  for (let i = 0; i < nodes.length; i += 1) {
    pairs.push(pairKey(nodes[i], nodes[(i + 1) % nodes.length]));
  }
  const unknown = pairs.filter((pair) => !ALLOWED_CYCLE_PAIRS.has(pair));
  if (unknown.length > 0) {
    violations.push({ cycle: nodes.map(rel).join(" -> "), pairs: unknown });
  }
}

console.log(`Import-cycle check: scanned ${files.length} backend/src modules.`);

if (violations.length > 0) {
  console.error("\nImport cycles detected (#1072):");
  for (const violation of violations) {
    console.error(`  ${violation.cycle}`);
    for (const pair of violation.pairs) {
      console.error(`    pair: ${pair}`);
    }
  }
  console.error(
    "\nInvert one dependency (inject a port/provider) or, if truly unavoidable," +
      " document it in backend/docs/SINGLETONS.md and allowlist the pair with a justification.",
  );
  process.exit(1);
}

console.log("No import cycles remain (allowlisted pairs: none).");
