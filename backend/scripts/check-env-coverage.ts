#!/usr/bin/env tsx
/**
 * check-env-coverage — every env read must be declared (#1078).
 *
 * Three static guarantees, all derived from the single `envSchema` in
 * src/config-schema.ts:
 *
 *  1. Every `validatedEnv.KEY` / `process.env.KEY` read in backend/src (and
 *     backend/scripts) references a key declared in the schema.
 *  2. Every schema key appears in backend/.env.example (as `KEY=` or a
 *     commented `# KEY=`), so the generated example always covers 100% of
 *     the schema.
 *  3. Every `import.meta.env.VITE_*` read in frontend/src appears in
 *     frontend/.env.example.
 *
 * Runs in CI (`npm run env:coverage`); no tests, no network, no install.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { configSchema } from "../src/config-schema.js";

const BACKEND_ROOT = resolve(new URL("..", import.meta.url).pathname);

/** Reads that are tooling/process-level, not application configuration. */
const PROCESS_ONLY_KEYS = new Set([
  "GITHUB_STEP_SUMMARY",
]);

/** Vite built-ins exposed on import.meta.env that need no declaration. */
const VITE_BUILTINS = new Set(["MODE", "DEV", "PROD", "BASE_URL", "SSR"]);

function listFiles(dir: string, exts: string[], acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      listFiles(full, exts, acc);
    } else if (exts.some((ext) => entry.endsWith(ext))) {
      acc.push(full);
    }
  }
  return acc;
}

function collectReads(
  files: string[],
  patterns: RegExp[],
): Map<string, string[]> {
  const reads = new Map<string, string[]>();
  for (const file of files) {
    const source = readFileSync(file, "utf-8");
    for (const pattern of patterns) {
      const scanner = new RegExp(pattern.source, "g");
      let match: RegExpExecArray | null;
      while ((match = scanner.exec(source)) !== null) {
        const key = match[1];
        if (!reads.has(key)) reads.set(key, []);
        reads.get(key)!.push(file);
      }
    }
  }
  return reads;
}

const backendSources = [
  ...listFiles(join(BACKEND_ROOT, "src"), [".ts"]),
  ...listFiles(join(BACKEND_ROOT, "scripts"), [".ts", ".mjs"]),
].filter((file) => !file.endsWith(join("scripts", "check-env-coverage.ts")));

const backendReads = collectReads(backendSources, [
  /validatedEnv\.([A-Z0-9_]+)/,
  /process\.env\.([A-Z0-9_]+)/,
]);

const schemaKeys = new Set(Object.keys(configSchema.shape as Record<string, unknown>));

const undeclared: Array<{ key: string; where: string[] }> = [];
for (const [key, where] of backendReads) {
  if (PROCESS_ONLY_KEYS.has(key)) continue;
  if (!schemaKeys.has(key)) {
    undeclared.push({ key, where: where.map((f) => f.slice(BACKEND_ROOT.length + 1)) });
  }
}

const envExample = readFileSync(join(BACKEND_ROOT, ".env.example"), "utf-8");
const documentedBackend = new Set(
  (envExample.match(/^[# ]*([A-Z0-9_]+)=/gm) ?? []).map((line) =>
    line.trim().replace(/^#+\s*/, "").replace(/=$/, ""),
  ),
);

const missingFromExample: string[] = [];
for (const key of schemaKeys) {
  if (!documentedBackend.has(key)) missingFromExample.push(key);
}

const frontendSrc = join(BACKEND_ROOT, "..", "frontend");
const frontendFiles = [
  ...listFiles(join(frontendSrc, "src"), [".ts", ".tsx"]),
  ...listFiles(frontendSrc, [".ts"]),
];

const viteReads = collectReads(frontendFiles, [
  /import\.meta\.env\.([A-Z0-9_]+)/,
]);

const frontendExamplePath = join(frontendSrc, ".env.example");
const frontendExample = readFileSync(frontendExamplePath, "utf-8");
const documentedFrontend = new Set(
  (frontendExample.match(/^[# ]*(VITE_[A-Z0-9_]+)=/gm) ?? []).map((line) =>
    line.trim().replace(/^#+\s*/, "").replace(/=$/, ""),
  ),
);

const undeclaredVite: string[] = [];
for (const [key] of viteReads) {
  if (VITE_BUILTINS.has(key)) continue;
  if (!documentedFrontend.has(key)) undeclaredVite.push(key);
}

let failed = false;

if (undeclared.length > 0) {
  failed = true;
  console.error("\nBackend env reads missing from envSchema (#1078):");
  for (const entry of undeclared) {
    console.error(`  ${entry.key}`);
    for (const where of entry.where.slice(0, 3)) {
      console.error(`    read in: ${where}`);
    }
  }
  console.error("\nDeclare them in backend/src/config-schema.ts with a safe default.");
}

if (missingFromExample.length > 0) {
  failed = true;
  console.error("\nSchema keys missing from backend/.env.example (#1078):");
  for (const key of missingFromExample.sort()) {
    console.error(`  ${key}`);
  }
  console.error("\nRun: npm run config:generate");
}

if (undeclaredVite.length > 0) {
  failed = true;
  console.error("\nFrontend VITE_* reads missing from frontend/.env.example (#1078):");
  for (const key of [...new Set(undeclaredVite)].sort()) {
    console.error(`  ${key}`);
  }
}

console.log(
  `\nEnv coverage: schema keys=${schemaKeys.size}, backend reads=${backendReads.size},` +
    ` VITE reads=${viteReads.size}.`,
);

if (failed) process.exit(1);
console.log("All environment reads are declared and documented.");
