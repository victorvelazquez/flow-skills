#!/usr/bin/env node
/**
 * scripts/flow-avance.mjs — the counting of /flow-avance, answered in JSON (FS56). Writes nothing.
 *
 * Usage:
 *   node flow-avance.mjs   Rows of docs/ROADMAP.md by state, the open rows ordered by their dependencies, the next row
 *                          (as /flow-next picks it) and the /flow-debt inventory; the agent only writes the report.
 *
 * `outcome` is `ok`, `no-roadmap` (exit 1) or `error` (exit 2).
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { runFileSafe } from "./lib/helpers.mjs";
import { ROADMAP_PATH, openDependencies, roadmapRows, rowDependencies } from "./lib/task-ficha-gate.mjs";

const SCHEMA = "flow-avance/v1";
const MAX_REASON = 400;
const DEBT_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "flow-debt.mjs");

function finish(result, status = 0) {
  process.stdout.write(`${JSON.stringify({ schema: SCHEMA, ...result }, null, 2)}\n`);
  process.exit(status);
}

function countByState(rows) {
  const counts = {};
  for (const row of rows) counts[row.estado] = (counts[row.estado] ?? 0) + 1;
  return counts;
}

// The open rows in dependency order: a row comes after the open rows it depends on, and ties keep the table order.
// Rows left in a cycle keep their table order at the end, marked, because no order can satisfy them.
function orderedRoute(rows) {
  const open = rows.filter((row) => row.estado !== "Completada");
  const placed = new Set();
  const route = [];
  let progressed = true;
  while (progressed) {
    progressed = false;
    const ready = open.find((row) => !placed.has(row.id) && openDependencies(row, rows).every((id) => placed.has(id)));
    if (ready) {
      placed.add(ready.id);
      route.push(ready);
      progressed = true;
    }
  }
  const cycle = open.filter((row) => !placed.has(row.id));
  return [...route.map((row) => ({ row, cycle: false })), ...cycle.map((row) => ({ row, cycle: true }))];
}

function routeEntry({ row, cycle }, rows) {
  const entry = {
    id: row.id,
    estado: row.estado,
    entrega: row.fields.Entrega ?? "",
    openDependencies: openDependencies(row, rows),
    informativeDependencies: rowDependencies(row, rows).informative,
    cycle,
  };
  if (row.estado !== "Bloqueada") return entry;
  const notas = row.notas.trim();
  return { ...entry, reason: notas.length > MAX_REASON ? `${notas.slice(0, MAX_REASON)}…` : notas };
}

// The same row /flow-next takes: the first Pendiente whose table dependencies are all Completada.
function nextRow(rows) {
  const row = rows.find((candidate) => candidate.estado === "Pendiente" && openDependencies(candidate, rows).length === 0);
  return row ? { id: row.id, entrega: row.fields.Entrega ?? "" } : null;
}

// Through `flow-debt list`, so the store keeps its own validation; archived items are neither listed nor counted.
function debtInventory(root) {
  const listed = runFileSafe(process.execPath, [DEBT_SCRIPT, "list", "--status", "all"], { cwd: root });
  let value;
  try {
    value = JSON.parse(listed.stdout);
  } catch {
    return { ok: false, error: `flow-debt list did not answer JSON (exit ${listed.status}): ${listed.output.slice(0, MAX_REASON)}` };
  }
  if (!listed.ok || value.ok !== true) return { ok: false, availability: value.availability ?? null, error: value.code ?? value.error ?? "flow-debt list failed" };
  const items = value.items ?? [];
  const withStatus = (status) => items.filter((item) => item.status === status);
  return {
    ok: true,
    availability: value.availability,
    counts: { pending: withStatus("pending").length, promoted: withStatus("promoted").length, done: withStatus("done").length },
    pending: withStatus("pending").map(({ id, draft }) => ({ id, title: draft?.title, priority: draft?.priority })),
    promoted: withStatus("promoted").map(({ id, draft, roadmapId }) => ({ id, title: draft?.title, roadmapId })),
  };
}

function main() {
  if (process.argv.length > 2) finish({ outcome: "error", error: "flow-avance.mjs takes no arguments" }, 2);
  const top = runFileSafe("git", ["rev-parse", "--show-toplevel"]);
  if (!top.ok) finish({ outcome: "error", error: `Not inside a Git repository: ${top.output}` }, 2);
  const root = path.resolve(top.stdout);
  const file = path.join(root, ROADMAP_PATH);
  const rows = fs.existsSync(file) ? roadmapRows(fs.readFileSync(file, "utf8")) : [];
  if (!rows.length) finish({ outcome: "no-roadmap", reason: `${ROADMAP_PATH} is missing or has no table with ID and Estado columns` }, 1);

  finish({
    outcome: "ok",
    counts: countByState(rows),
    total: rows.length,
    inProgress: rows.filter((row) => row.estado === "En curso").map((row) => row.id),
    next: nextRow(rows),
    route: orderedRoute(rows).map((entry) => routeEntry(entry, rows)),
    debt: debtInventory(root),
  });
}

try {
  main();
} catch (error) {
  // An unreadable roadmap: say which, never a stack trace instead of JSON.
  finish({ outcome: "error", error: error.message }, 2);
}
