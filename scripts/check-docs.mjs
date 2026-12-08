#!/usr/bin/env node
/**
 * Phase 0 documentation integrity check.
 *
 * Verifies:
 *  - every relative Markdown link resolves to an existing file/directory
 *  - the schema table catalog has unique table names
 *  - every table in the catalog appears in an ER diagram (and vice versa)
 *  - event names are unique, well-formed, and present in docs/EVENTS.md
 *  - permission keys are unique, well-formed, and the role matrix is complete
 *  - every FEATURES.md row uses the allowed status vocabulary
 *  - .env.example keys are unique
 *
 * Run from anywhere: node scripts/check-docs.mjs
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "coverage",
  "playwright-report",
  "test-results",
  ".turbo",
  "_site",
]);

const errors = [];
const warnings = [];
const fail = (message) => errors.push(message);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".env.example") {
      if (SKIP_DIRS.has(entry.name)) continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function read(relPath) {
  const abs = join(ROOT, relPath);
  if (!existsSync(abs)) {
    fail(`missing required file: ${relPath}`);
    return "";
  }
  return readFileSync(abs, "utf8");
}

function block(text, start, end) {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  if (from === -1 || to === -1) {
    fail(`missing markers ${start} / ${end}`);
    return "";
  }
  return text.slice(from + start.length, to);
}

function dedupeCheck(label, values) {
  const seen = new Map();
  for (const value of values) {
    seen.set(value, (seen.get(value) ?? 0) + 1);
  }
  for (const [value, count] of seen) {
    if (count > 1) fail(`duplicate ${label}: ${value} (${count}x)`);
  }
  return seen;
}

// ---------------------------------------------------------------------------
// Files and links
// ---------------------------------------------------------------------------
const files = walk(ROOT);
const mdFiles = files.filter((f) => f.endsWith(".md"));
const envFile = join(ROOT, ".env.example");

let linkCount = 0;
const linkRe = /\[[^\]]*\]\(([^)]+)\)/g;
for (const file of mdFiles) {
  const text = readFileSync(file, "utf8");
  for (const match of text.matchAll(linkRe)) {
    let target = match[1].trim();
    if (!target || /^(https?:|mailto:|tel:|data:|#)/i.test(target)) continue;
    if (target.startsWith("<") && target.includes(">")) {
      target = target.slice(1, target.indexOf(">"));
    }
    target = target.split(/\s+/)[0];
    const hashIndex = target.indexOf("#");
    if (hashIndex >= 0) target = target.slice(0, hashIndex);
    if (!target) continue;
    let decoded = target;
    try {
      decoded = decodeURIComponent(target);
    } catch {
      warnings.push(`${relative(ROOT, file)}: could not decode link ${target}`);
    }
    const abs = resolve(dirname(file), decoded);
    linkCount++;
    if (!existsSync(abs)) {
      fail(
        `${relative(ROOT, file)}: broken relative link "${target}" -> ${relative(ROOT, abs)}`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Schema catalog and ER coverage
// ---------------------------------------------------------------------------
const architecture = read("ARCHITECTURE.md");
const catalogText = block(
  architecture,
  "<!-- TABLE_CATALOG_START -->",
  "<!-- TABLE_CATALOG_END -->",
);
const tables = [];
for (const line of catalogText.split(/\r?\n/)) {
  const match = line.match(/^\|\s*`([a-z][a-z0-9_]*)`\s*\|/);
  if (match) tables.push(match[1]);
}
if (tables.length === 0) fail("schema table catalog is empty");
const tableSet = dedupeCheck("table", tables);

const erEntities = new Set();
const mermaidRe = /```mermaid\r?\n([\s\S]*?)```/g;
for (const match of architecture.matchAll(mermaidRe)) {
  const diagram = match[1];
  if (!/^\s*erDiagram\b/m.test(diagram)) continue;
  for (const line of diagram.split(/\r?\n/)) {
    if (/^\s*[A-Z][A-Z0-9_]+\s*\{\s*$/.test(line)) {
      erEntities.add(line.trim().split(/\s+/)[0]);
    }
    if (line.includes("--") || line.includes("..")) {
      for (const token of line.match(/\b[A-Z][A-Z0-9_]+\b/g) ?? []) {
        erEntities.add(token);
      }
    }
  }
}
for (const entity of erEntities) {
  const name = entity.toLowerCase();
  if (!tableSet.has(name)) {
    fail(`ER diagram entity ${entity} has no catalog table`);
  }
}
for (const table of tableSet.keys()) {
  if (!erEntities.has(table.toUpperCase())) {
    fail(`catalog table ${table} is missing from all ER diagrams`);
  }
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
const eventsText = block(
  read("docs/EVENTS.md"),
  "<!-- EVENT_TABLE_START -->",
  "<!-- EVENT_TABLE_END -->",
);
const events = [];
for (const line of eventsText.split(/\r?\n/)) {
  const match = line.match(/^\|\s*`([a-z][a-z0-9_.]+)`\s*\|/);
  if (!match) continue;
  const name = match[1];
  events.push(name);
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/.test(name)) {
    fail(`invalid event name: ${name}`);
  }
  const cells = line.split("|").map((cell) => cell.trim());
  if (cells.length < 7) {
    fail(`event row has too few columns: ${name}`);
  }
}
if (events.length === 0) fail("event catalog is empty");
dedupeCheck("event", events);

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------
const permissionsText = block(
  read("docs/PERMISSIONS.md"),
  "<!-- PERMISSION_TABLE_START -->",
  "<!-- PERMISSION_TABLE_END -->",
);
const permissions = [];
for (const line of permissionsText.split(/\r?\n/)) {
  const match = line.match(/^\|\s*`([^`]+)`\s*\|/);
  if (!match) continue;
  const key = match[1];
  permissions.push(key);
  if (!/^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/.test(key)) {
    fail(`invalid permission key: ${key}`);
  }
  const cells = line.split("|").map((cell) => cell.trim());
  const body = cells.slice(1, -1);
  if (body.length !== 6) {
    fail(`permission row must have 6 cells: ${key} has ${body.length}`);
    continue;
  }
  for (const roleCell of body.slice(2)) {
    if (roleCell !== "yes" && roleCell !== "no") {
      fail(`permission role cell must be yes/no: ${key} -> "${roleCell}"`);
    }
  }
}
if (permissions.length === 0) fail("permission catalog is empty");
dedupeCheck("permission", permissions);

// ---------------------------------------------------------------------------
// FEATURES statuses
// ---------------------------------------------------------------------------
const featureText = read("FEATURES.md");
const allowedStatuses = new Set(["Done", "In progress", "Planned", "Won't do"]);
const statusCounts = {};
for (const line of featureText.split(/\r?\n/)) {
  if (!line.trim().startsWith("|")) continue;
  const cells = line.split("|").map((cell) => cell.trim());
  const body = cells.slice(1, -1);
  if (body.length < 3) continue;
  if (body[0] === "Feature" || /^[-\s:]+$/.test(body[0])) continue;
  const status = body[1];
  if (!allowedStatuses.has(status)) {
    fail(`invalid FEATURES.md status "${status}" for "${body[0]}"`);
    continue;
  }
  statusCounts[status] = (statusCounts[status] ?? 0) + 1;
}
if (Object.keys(statusCounts).length === 0) fail("no feature rows found");
for (const bad of ["In Progress", "done", "WIP", "N/A"]) {
  if (featureText.includes(`| ${bad} |`)) {
    fail(`non-standard feature status used: ${bad}`);
  }
}

// ---------------------------------------------------------------------------
// Environment keys
// ---------------------------------------------------------------------------
let envKeys = [];
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z][A-Z0-9_]*)=/);
    if (match) envKeys.push(match[1]);
  }
  dedupeCheck("env key", envKeys);
} else {
  fail("missing .env.example");
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
const result = {
  markdownFiles: mdFiles.length,
  linksChecked: linkCount,
  tables: tables.length,
  erEntities: erEntities.size,
  events: events.length,
  permissions: permissions.length,
  featureStatuses: statusCounts,
  envKeys: envKeys.length,
};

console.log("RareFinds docs check");
for (const [key, value] of Object.entries(result)) {
  console.log(`  ${key}: ${JSON.stringify(value)}`);
}

for (const warning of warnings) console.log(`  warning: ${warning}`);

if (errors.length > 0) {
  console.error(`\nFAIL (${errors.length} error(s))`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exitCode = 1;
} else {
  console.log("\nPASS: documentation contracts are internally consistent.");
}
