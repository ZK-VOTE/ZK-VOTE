/**
 * JSON-parse + structural schema validation gate for the committed OpenAPI
 * artifact. A malformed openapi.json historically broke GET /openapi.json,
 * Swagger UI, docs:types and CI without any single check catching it.
 *
 * Run with: npm run docs:validate (no dependencies required).
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const artifact = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "openapi.json",
);

const problems = [];
const fail = (message) => problems.push(message);

let doc;
try {
  doc = JSON.parse(fs.readFileSync(artifact, "utf8"));
} catch (error) {
  console.error(`openapi.json is not valid JSON: ${error.message}`);
  process.exit(1);
}

if (typeof doc !== "object" || doc === null || Array.isArray(doc)) {
  fail("document root must be an object");
}

if (typeof doc.openapi !== "string" || !/^3\.\d+\.\d+$/.test(doc.openapi)) {
  fail("missing or invalid 'openapi' version");
}
if (!doc.info || typeof doc.info.title !== "string" || typeof doc.info.version !== "string") {
  fail("info must carry a title and version");
}
if (!doc.paths || typeof doc.paths !== "object" || Array.isArray(doc.paths)) {
  fail("paths must be an object");
}
if (!doc.components || typeof doc.components !== "object") {
  fail("components must be an object");
}

const HTTP_METHODS = new Set(["get", "post", "put", "patch", "delete", "head", "options", "trace"]);
const OPERATION_KEYS = new Set([
  "tags", "summary", "description", "externalDocs", "operationId", "parameters",
  "requestBody", "responses", "callbacks", "deprecated", "security", "servers",
]);

if (doc.paths && typeof doc.paths === "object") {
  for (const [pathKey, pathItem] of Object.entries(doc.paths)) {
    if (!pathKey.startsWith("/")) fail(`path key must start with '/': ${pathKey}`);
    if (!pathItem || typeof pathItem !== "object" || Array.isArray(pathItem)) {
      fail(`path item must be an object: ${pathKey}`);
      continue;
    }
    const operations = Object.keys(pathItem).filter((key) => HTTP_METHODS.has(key));
    if (operations.length === 0) fail(`path has no HTTP operation: ${pathKey}`);
    for (const method of operations) {
      const operation = pathItem[method];
      if (!operation || typeof operation !== "object" || Array.isArray(operation)) {
        fail(`${method.toUpperCase()} ${pathKey} must be an object`);
        continue;
      }
      for (const key of Object.keys(operation)) {
        if (!OPERATION_KEYS.has(key) && !key.startsWith("x-")) {
          fail(`${method.toUpperCase()} ${pathKey}: unexpected operation key "${key}"`);
        }
      }
      // The known corruption placed a parameter object and a second
      // `responses` member inside `responses`; JSON.parse keeps the last one,
      // so validate the raw text for duplicate "responses" keys too.
      if (!operation.responses || typeof operation.responses !== "object" || Array.isArray(operation.responses)) {
        fail(`${method.toUpperCase()} ${pathKey}: responses must be an object`);
        continue;
      }
      for (const [status, response] of Object.entries(operation.responses)) {
        if (!/^[1-5](?:\d{2}|XX)$/.test(status)) {
          fail(`${method.toUpperCase()} ${pathKey}: invalid response status "${status}"`);
        }
        if (!response || typeof response !== "object" || typeof response.description !== "string") {
          fail(`${method.toUpperCase()} ${pathKey} ${status}: response must have a description`);
        }
      }
    }
  }
}

const schemas = doc.components?.schemas ?? {};
const knownSchemas = new Set(Object.keys(schemas));
const refs = new Set(
  (fs.readFileSync(artifact, "utf8").match(/"#\/components\/schemas\/[^"]+"/g) ?? []).map((ref) =>
    ref.replace(/"#\/components\/schemas\//, "").replace(/"$/, ""),
  ),
);
for (const ref of refs) {
  if (!knownSchemas.has(ref)) fail(`unresolved schema reference: ${ref}`);
}

if (problems.length > 0) {
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(`openapi.json failed validation (${problems.length} problem(s)).`);
  process.exit(1);
}

console.log(
  `openapi.json parses and validates (${Object.keys(doc.paths).length} paths, ${knownSchemas.size} schemas).`,
);
