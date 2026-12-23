#!/usr/bin/env node
/**
 * Contract event schema generator and drift gate (#1097).
 *
 * Reads every `#[contractevent]` struct from the compiled contract modules and
 * writes:
 *   - backend/src/generated/contract-events.ts
 *   - the event registry section of docs/EVENTS.md
 *
 *   node scripts/generate-event-types.mjs          # regenerate
 *   node scripts/generate-event-types.mjs --check  # CI: fail on any difference
 *
 * Regenerating refuses to record a changed event unless its schema version was
 * increased. O(source size) time and space.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TYPES_PATH = "backend/src/generated/contract-events.ts";
const DOCS_PATH = "docs/EVENTS.md";
const START = "<!-- event-registry:start -->";
const END = "<!-- event-registry:end -->";
/** Crates whose events must carry `schema_version` on the wire. */
const VERSIONED = new Set(["voting", "token"]);

const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const exists = (file) => fs.existsSync(path.join(ROOT, file));

/** `lib.rs` plus every non-test module it declares; dead files are ignored. */
function crateSources(srcDir) {
  const files = [];
  const visit = (file) => {
    const text = read(file);
    files.push(text);
    for (const [, name] of text.matchAll(/^(?:pub(?:\(crate\))? )?mod (\w+);/gm)) {
      const child = `${srcDir}/${name}.rs`;
      if (!/test/.test(name) && exists(child)) visit(child);
    }
  };
  visit(`${srcDir}/lib.rs`);
  return files;
}

function crates() {
  const dirs = fs
    .readdirSync(path.join(ROOT, "contracts"))
    .map((name) => ({ name, src: `contracts/${name}/src` }));
  dirs.push({ name: "bridge", src: "contracts/bridge/soroban/src" });
  return dirs
    .filter(({ src }) => exists(`${src}/lib.rs`))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const EVENT_RE =
  /#\[(?:soroban_sdk::)?contractevent\]\s*(?:#\[[^\]]*\]\s*)*pub struct (\w+)\s*\{(.*?)\n\}/gs;
const FIELD_RE = /^\s*pub (\w+)\s*:\s*(.+?),?\s*$/;

function parseFields(body) {
  const fields = [];
  let topic = false;
  for (const line of body.split("\n")) {
    if (/^\s*#\[topic\]/.test(line)) topic = true;
    const field = FIELD_RE.exec(line.replace(/^\s*#\[topic\]/, "").replace(/\/\/.*$/, ""));
    if (!field) continue;
    fields.push({ name: field[1], type: field[2].replace(/soroban_sdk::/g, ""), topic });
    topic = false;
  }
  return fields;
}

export function collectEvents() {
  const events = [];
  for (const { name: crate, src } of crates()) {
    const sources = crateSources(src);
    const version = Number(
      /const EVENT_SCHEMA_VERSION: u32 = (\d+);/.exec(sources.join("\n"))?.[1] ?? 1,
    );
    const seen = new Set();
    for (const source of sources) {
      for (const [, event, body] of source.matchAll(EVENT_RE)) {
        if (seen.has(event)) {
          console.warn(`warning: ${crate} declares ${event} twice; using the first`);
          continue;
        }
        seen.add(event);
        const fields = parseFields(body);
        const carries = fields.some((f) => f.name === "schema_version");
        if (VERSIONED.has(crate) && !carries) {
          throw new Error(`${crate}::${event} must carry a schema_version field`);
        }
        events.push({ crate, event, version: carries ? version : 1, fields });
      }
    }
  }
  return events;
}

// ── docs/EVENTS.md ──────────────────────────────────────────────────────────

const signature = (fields) =>
  fields.map((f) => `\`${f.topic ? "#" : ""}${f.name}: ${f.type}\``).join(" ");

export function renderRegistry(events) {
  return [
    START,
    "| Contract | Event | Version | Fields (`#` = topic) |",
    "|----------|-------|---------|--------|",
    ...events.map(
      (e) => `| ${e.crate} | \`${e.event}\` | ${e.version} | ${signature(e.fields)} |`,
    ),
    END,
  ].join("\n");
}

function parseRegistry(section) {
  const rows = new Map();
  for (const [, crate, event, version, fields] of section.matchAll(
    /^\| ([\w-]+) \| `(\w+)` \| (\d+) \| (.*) \|$/gm,
  )) {
    rows.set(`${crate}::${event}`, { version: Number(version), fields });
  }
  return rows;
}

/** Events whose fields changed or vanished without a new schema version. */
export function unversionedChanges(previous, events) {
  const next = new Map(events.map((e) => [`${e.crate}::${e.event}`, e]));
  const problems = [];
  for (const [key, old] of previous) {
    const event = next.get(key);
    if (!event) {
      problems.push(`${key} was removed (breaking: see the rollout procedure)`);
    } else if (signature(event.fields) !== old.fields && event.version <= old.version) {
      problems.push(`${key} changed; raise EVENT_SCHEMA_VERSION above ${old.version}`);
    }
  }
  return problems;
}

// ── TypeScript ──────────────────────────────────────────────────────────────

const camel = (s) => s.replace(/_(\w)/g, (_, c) => c.toUpperCase());
const pascal = (s) => camel(`_${s.replace(/-/g, "_")}`);

function tsType({ name, type }) {
  const list = /^Vec<(.+)>$/.exec(type);
  if (list) return `${tsType({ name, type: list[1] })}[]`;
  if (type === "bool") return "boolean";
  if (/^[ui]32$/.test(type)) return "number";
  if (name === "dao_id" || name === "proposal_id") return "number";
  if (/^([ui](64|128|256)|U256|Address|String|Symbol|Bytes|BytesN<\d+>)$/.test(type)) {
    return "string";
  }
  return "unknown";
}

export function renderTypes(events) {
  const counts = new Map();
  for (const e of events) counts.set(e.event, (counts.get(e.event) ?? 0) + 1);

  const names = [];
  const blocks = events.map((e) => {
    const name = counts.get(e.event) > 1 ? `${pascal(e.crate)}${e.event}` : e.event;
    names.push(name);
    const fields = e.fields.map((f) =>
      f.name === "schema_version"
        ? // Absent on events emitted before the field existed (version 1).
          "  schemaVersion?: number;"
        : `  ${camel(f.name)}: ${tsType(f)};`,
    );
    return [
      `/** ${e.crate}, schema version ${e.version} */`,
      `export interface ${name} {`,
      `  type: "${e.event}";`,
      ...fields,
      "}",
    ].join("\n");
  });

  return `// GENERATED FILE - do not edit.
// Regenerate with: node scripts/generate-event-types.mjs

export interface ContractEvent {
  topic: string[];
  data: unknown;
  contractId: string;
  ledger: number;
  txHash: string;
}

${blocks.join("\n\n")}

export type SmartContractEvent =
${names.map((n) => `  | ${n}`).join("\n")};

/**
 * Type guard to check if an event matches a specific type
 */
export function isEventType<T extends SmartContractEvent>(
  event: SmartContractEvent,
  type: T["type"],
): event is Extract<SmartContractEvent, { type: T["type"] }> {
  return event.type === type;
}

/**
 * Extract all events of a specific DAO from a list
 */
export function filterEventsByDao(
  events: SmartContractEvent[],
  daoId: number,
): SmartContractEvent[] {
  return events.filter((e) => "daoId" in e && e.daoId === daoId);
}

/**
 * Extract vote events for a proposal
 */
export function getProposalVotes(
  events: SmartContractEvent[],
  daoId: number,
  proposalId: number,
): VoteEvent[] {
  return events.filter(
    (e) =>
      e.type === "VoteEvent" &&
      e.daoId === daoId &&
      e.proposalId === proposalId,
  ) as VoteEvent[];
}
`;
}

// ── CLI ─────────────────────────────────────────────────────────────────────

function main(check) {
  const events = collectEvents();
  const docs = read(DOCS_PATH);
  const start = docs.indexOf(START);
  const end = docs.indexOf(END);
  if (start < 0 || end < 0) throw new Error(`${DOCS_PATH} has no ${START} section`);

  const registry = renderRegistry(events);
  const types = renderTypes(events);
  const nextDocs = docs.slice(0, start) + registry + docs.slice(end + END.length);
  const problems = unversionedChanges(parseRegistry(docs.slice(start, end)), events);

  if (check) {
    if (nextDocs !== docs) problems.push(`${DOCS_PATH} registry is out of date`);
    if (types !== read(TYPES_PATH)) problems.push(`${TYPES_PATH} is out of date`);
  }
  if (problems.length) {
    console.error(`Event schema drift:\n  ${problems.join("\n  ")}`);
    console.error("See 'Dual-version rollout procedure' in docs/EVENTS.md.");
    process.exit(1);
  }
  if (!check) {
    fs.writeFileSync(path.join(ROOT, DOCS_PATH), nextDocs);
    fs.writeFileSync(path.join(ROOT, TYPES_PATH), types);
  }
  console.log(`${events.length} contract events ${check ? "match" : "written"}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.includes("--check"));
}
