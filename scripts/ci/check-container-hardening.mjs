#!/usr/bin/env node
// Fails CI when a compose service or image drops the runtime hardening baseline.
import { readFileSync } from "node:fs";
import yaml from "js-yaml";

const REQUIRED_LIMITS = ["mem_limit", "cpus", "pids_limit"];
const failures = [];

const compose = yaml.load(readFileSync("docker-compose.yml", "utf8"));
for (const [name, svc] of Object.entries(compose.services ?? {})) {
  const capDrop = (svc.cap_drop ?? []).map((c) => String(c).toUpperCase());
  if (!capDrop.includes("ALL")) failures.push(`${name}: cap_drop must include ALL`);
  if (!(svc.security_opt ?? []).includes("no-new-privileges:true"))
    failures.push(`${name}: security_opt must include no-new-privileges:true`);
  if (svc.privileged) failures.push(`${name}: privileged is not allowed`);
  for (const key of REQUIRED_LIMITS) {
    if (svc[key] === undefined) failures.push(`${name}: ${key} is required`);
  }
}

// Last USER directive in a Dockerfile must exist and must not be root.
function checkNonRootUser(dockerfile) {
  const users = readFileSync(dockerfile, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => /^USER\s+/i.test(l));
  const last = users.at(-1)?.split(/\s+/)[1];
  if (!last) failures.push(`${dockerfile}: no USER directive`);
  else if (["root", "0"].includes(last)) failures.push(`${dockerfile}: final USER is ${last}`);
}
checkNonRootUser("frontend/Dockerfile");
checkNonRootUser("backend/Dockerfile");

if (failures.length) {
  console.error("Container hardening check failed:");
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("Container hardening check passed.");
