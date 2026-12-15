#!/usr/bin/env node
/**
 * scripts/flow-next.mjs — the mechanical part of /flow-next, answered in JSON (FS50).
 *
 * Usage:
 *   node flow-next.mjs [<ID>] [--confirm]   Gate, selection and the checkable readiness conditions; writes nothing
 *   node flow-next.mjs ?                     Only report the row that would be taken, even when the gate fails
 *   node flow-next.mjs --start <ID>          Move that row of docs/ROADMAP.md to `En curso` (the only write)
 *
 * `outcome` tells the agent what to do: `candidate` (no checkable condition blocks: the agent still judges an open
 * decision, the size, AGENTS.md, an irreversible effect and the risk), `ask`, `verify-migrated`, `in-progress`,
 * `none`, `not-takeable`, `too-many-screens`, `gate-failed`, `no-roadmap` or `started`.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { DEFAULT_BRANCH_ORDER, runFileSafe } from "./lib/helpers.mjs";
import { ROADMAP_PATH, fichaPath, isInside, openItems, roadmapRows, sectionBody } from "./lib/task-ficha-gate.mjs";
import { countPendingScreens, readUiConfig } from "./lib/ui-rules.mjs";

const SCHEMA = "flow-next/v1";
const MIGRATED = "Migrada; sin verificar";
const MAX_PENDING_SCREENS = 10;
const MAX_NOTES = 400;

function git(...args) {
  return runFileSafe("git", args, { env: { ...process.env, LANG: "C", LC_ALL: "C" } });
}

function finish(result, status = 0) {
  process.stdout.write(`${JSON.stringify({ schema: SCHEMA, ...result }, null, 2)}\n`);
  process.exit(status);
}

// The ciclo gate: on the base branch, nothing changed or staged, no stash, and the base equal to its remote after a fetch.
function checkGate() {
  const fetched = git("fetch", "-q", "origin");
  const base = DEFAULT_BRANCH_ORDER.find((name) => git("rev-parse", "-q", "--verify", `refs/remotes/origin/${name}`).ok);
  const branch = git("symbolic-ref", "-q", "--short", "HEAD").stdout || null;
  const missing = [];
  if (!fetched.ok) missing.push("fetch");
  if (!base || branch !== base) missing.push("base-branch");
  if (git("status", "--porcelain=v1", "--untracked-files=normal").stdout) missing.push("clean-tree");
  if (git("rev-parse", "-q", "--verify", "refs/stash").ok) missing.push("no-stash");
  if (base && git("rev-parse", "HEAD").stdout !== git("rev-parse", `refs/remotes/origin/${base}`).stdout) missing.push("up-to-date");
  return { ok: missing.length === 0, branch, base: base ?? null, missing, ...(fetched.ok ? {} : { fetchError: fetched.output }) };
}

const clean = (text) => text.replace(/[`*_]/g, "").trim();

// Tokens of `Depende de` that name a row are dependencies; the rest (another project, a tool, a decision) only inform.
function dependencies(row, rows) {
  const ids = new Set(rows.map((other) => other.id));
  const tokens = clean(row.fields["Depende de"] ?? "").split(/[\s,;]+/).filter((token) => token && !/^(?:—|-|y|and)$/.test(token));
  return { table: tokens.filter((token) => ids.has(token)), informative: tokens.filter((token) => !ids.has(token)) };
}

function openDependencies(row, rows) {
  const done = new Set(rows.filter((other) => other.estado === "Completada").map((other) => other.id));
  return dependencies(row, rows).table.filter((id) => !done.has(id));
}

function readFicha(root, row) {
  const cited = fichaPath(row);
  const target = cited.path ? path.resolve(root, cited.path) : null;
  // A symbolic link could still point outside: compare real paths, as the ficha gate of /flow-commit does.
  const exists = Boolean(
    target && isInside(root, target) && fs.existsSync(target) && fs.statSync(target).isFile() &&
      isInside(fs.realpathSync(root), fs.realpathSync(target)),
  );
  const text = exists ? fs.readFileSync(target, "utf8").normalize("NFC") : "";
  const specs = sectionBody(text, "## Specs") ?? [];
  return {
    path: cited.path ?? cited.cited,
    exists,
    cited: !cited.fallback,
    hasCriteria: sectionBody(text, "## Criterios") !== null || specs.some((line) => /\bS\d+\b/.test(line)),
    open: sectionBody(text, "## Abierto") === null ? [] : openItems(text).filter((item) => !/^nada\b/i.test(item)),
    isUi: /^Tipo:\s*interfaz\s*$/m.test(text),
  };
}

function pendingScreens(root) {
  const ui = readUiConfig(root);
  return ui.present ? countPendingScreens(root, ui.config) : null;
}

// The blocking conditions a script can check; the agent judges the others.
function blockingConditions(row, ficha, confirm) {
  const blocking = [];
  if (!clean(row.fields.Entrega ?? "")) blocking.push("missing-entrega");
  if ("Resultado visible" in row.fields && !clean(row.fields["Resultado visible"])) blocking.push("missing-resultado-visible");
  if (ficha.cited && !ficha.exists) blocking.push("ficha-not-found");
  if (ficha.open.length) blocking.push("open-decisions");
  if (confirm) blocking.push("confirm");
  return blocking;
}

function rowReport(row, rows, ficha) {
  const notas = row.notas.length > MAX_NOTES ? `${row.notas.slice(0, MAX_NOTES)}…` : row.notas;
  const { isUi, cited, ...fichaReport } = ficha;
  return {
    row: { id: row.id, line: row.line, estado: row.estado, entrega: row.fields.Entrega ?? "", notas, dependencies: dependencies(row, rows) },
    ficha: fichaReport,
  };
}

// Which row the command would take, or why none: the outcome before the checkable readiness conditions.
function select(rows, id) {
  if (id) {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) return { outcome: "not-takeable", reason: `${id} is not a row of ${ROADMAP_PATH}` };
    if (row.estado !== "Pendiente") return { outcome: "not-takeable", reason: `${id} is ${row.estado}, not Pendiente` };
    const open = openDependencies(row, rows);
    return open.length ? { outcome: "not-takeable", reason: `${id} waits on ${open.join(", ")}` } : { row };
  }
  const inProgress = rows.filter((row) => row.estado === "En curso").map((row) => row.id);
  if (inProgress.length) return { outcome: "in-progress", inProgress };
  const pending = rows.filter((row) => row.estado === "Pendiente");
  const row = pending.find((candidate) => openDependencies(candidate, rows).length === 0);
  if (row) return { row };
  return {
    outcome: "none",
    waiting: pending.map((candidate) => ({ id: candidate.id, openDependencies: openDependencies(candidate, rows) })),
    blocked: rows.filter((candidate) => candidate.estado === "Bloqueada").map((candidate) => candidate.id),
  };
}

function assess(root, rows, row, confirm) {
  const ficha = readFicha(root, row);
  const report = rowReport(row, rows, ficha);
  if (clean(row.notas).startsWith(MIGRATED)) return { outcome: "verify-migrated", ...report };
  const screens = ficha.isUi || /^\[ui\]/.test(row.notas.trim()) ? pendingScreens(root) : null;
  if (screens && screens.count > MAX_PENDING_SCREENS) return { outcome: "too-many-screens", ...report, pendingScreens: screens };
  const blocking = blockingConditions(row, ficha, confirm);
  return { outcome: blocking.length ? "ask" : "candidate", ...report, blocking };
}

function writeInProgress(root, row) {
  const file = path.join(root, ROADMAP_PATH);
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split("\n");
  const at = row.line - 1;
  const cells = lines[at].split(/(?<!\\)\|/);
  const column = Object.keys(row.fields).indexOf("Estado") + 1;
  cells[column] = cells[column].replace(/\S(?:.*\S)?/, "En curso");
  lines[at] = cells.join("|");
  fs.writeFileSync(file, lines.join("\n"));
}

function main() {
  const args = process.argv.slice(2);
  const start = args.indexOf("--start");
  const startId = start >= 0 ? args[start + 1] : null;
  if (start >= 0 && !startId) finish({ outcome: "error", error: "--start needs a row ID: node flow-next.mjs --start <ID>" }, 2);
  const report = args.includes("?");
  // `?` skips the gate; with --start it would write past it.
  if (start >= 0 && report) finish({ outcome: "error", error: "--start writes and ? only reports: use one of them" }, 2);
  const confirm = args.includes("--confirm");
  const id = startId ?? args.find((arg) => arg !== "?" && !arg.startsWith("--")) ?? null;
  const mode = startId ? "start" : report ? "report" : "take";

  const top = git("rev-parse", "--show-toplevel");
  if (!top.ok) finish({ mode, outcome: "error", error: `Not inside a Git repository: ${top.output}` }, 2);
  const root = path.resolve(top.stdout);
  const gate = checkGate();
  const file = path.join(root, ROADMAP_PATH);
  const rows = fs.existsSync(file) ? roadmapRows(fs.readFileSync(file, "utf8")) : [];
  if (!rows.length) finish({ mode, gate, outcome: "no-roadmap", reason: `${ROADMAP_PATH} is missing or has no table with ID and Estado columns` }, 1);
  if (!gate.ok && !report) finish({ mode, gate, outcome: "gate-failed", row: null }, 1);

  const selection = select(rows, id);
  if (!selection.row) finish({ mode, gate, ...selection }, report ? 0 : 1);
  const result = assess(root, rows, selection.row, confirm);
  if (mode !== "start") finish({ mode, gate, ...result });
  if (result.outcome === "verify-migrated" || result.outcome === "too-many-screens") finish({ mode, gate, ...result }, 1);
  writeInProgress(root, selection.row);
  finish({ mode, gate, ...result, outcome: "started" });
}

try {
  main();
} catch (error) {
  // An unreadable roadmap, ficha or .flow/ui.json: say which, never a stack trace instead of JSON.
  finish({ outcome: "error", error: error.message }, 2);
}
