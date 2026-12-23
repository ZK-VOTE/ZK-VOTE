import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const index = read("backend/src/index.ts");
const voting = read("backend/src/routes/voting.ts");
const composition = read("backend/src/composition-root.ts");
const docker = read("backend/Dockerfile");
const failures = [];

function exactOccurrences(source, pattern, expected, message) {
  const actual = source.match(pattern)?.length ?? 0;
  if (actual !== expected) failures.push(`${message}: expected ${expected}, found ${actual}`);
}

exactOccurrences(index, /^app\.use\(noStore, adminRoutes\);$/gm, 1, "unversioned admin route must mount once with noStore");
exactOccurrences(index, /^app\.use\(adminRoutes\);$/gm, 0, "unversioned admin route must not bypass noStore");
exactOccurrences(index, /^v1Router\.use\(noStore, adminRoutes\);$/gm, 1, "v1 admin route must mount once with noStore");
exactOccurrences(index, /^v2Router\.use\(noStore, adminRoutes\);$/gm, 1, "v2 admin route must mount once with noStore");
exactOccurrences(index, /^\s*services\.scheduler\.start\(\);$/gm, 1, "composition-root scheduler must start once");
exactOccurrences(index, /^\s*services\.scheduler\.stop\(\);$/gm, 1, "composition-root scheduler must stop once");

if (!/scheduler:\s*JobScheduler/.test(composition) || !/scheduler:\s*defaultJobScheduler/.test(composition)) {
  failures.push("composition root must return the singleton default JobScheduler");
}
if (!/router\.post\(\s*["']\/vote["'][\s\S]*?voteLimiter/.test(voting)) {
  failures.push("the actual POST /vote route must retain voteLimiter middleware");
}
if (!/CMD\s+\["node",\s*"dist\/index\.js"\]/.test(docker)) {
  failures.push("backend Docker image must start the inspected index composition root");
}

if (failures.length) {
  for (const failure of failures) console.error(`::error::${failure}`);
  process.exit(1);
}
console.log("Backend route, scheduler lifecycle, and Docker entrypoint wiring guards passed.");