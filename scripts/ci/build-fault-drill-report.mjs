// Turns the fault-drill TAP output into JSON and Markdown reports (#1093).
import fs from "node:fs";
import path from "node:path";

const [tapPath, jsonPath] = process.argv.slice(2);
if (!tapPath || !jsonPath) throw new Error("usage: build-fault-drill-report.mjs <tap-file> <json-file>");
const tap = fs.existsSync(tapPath) ? fs.readFileSync(tapPath, "utf8") : "";

// Top-level TAP lines are the scenarios; indented ones are their assertions.
const scenarios = [...tap.matchAll(/^(not ok|ok) \d+ - (.+)$/gm)].map(([, status, name]) => ({
  name,
  result: status === "ok" ? "passed" : "failed",
}));
const passed = scenarios.length > 0 && scenarios.every((s) => s.result === "passed");
const report = {
  schemaVersion: 1,
  drill: "dependency-fault-injection",
  generatedAt: new Date().toISOString(),
  commit: process.env.GITHUB_SHA ?? null,
  result: passed ? "passed" : "failed",
  scenarios,
  note: "In-process fault injection with fake dependencies; no network or production credentials.",
};

fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2) + "\n");
fs.writeFileSync(
  jsonPath.replace(/\.json$/, ".md"),
  [
    "# Dependency fault-injection drill",
    "",
    `- Result: ${report.result}`,
    `- Generated: ${report.generatedAt}`,
    "",
    "## Scenarios",
    ...scenarios.map((s) => `- ${s.name}: ${s.result}`),
    "",
    report.note,
    "",
  ].join("\n"),
);
if (!passed) process.exit(1);
