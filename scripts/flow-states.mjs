#!/usr/bin/env node
/**
 * scripts/flow-states.mjs — the computed states of docs/ROADMAP.md, answered in JSON (FS69a). Writes nothing.
 *
 * Usage:
 *   node flow-states.mjs               `En revisión` from the open pull requests of `gh`, `Lista` from a branch with
 *                                      work and `En curso` from a branch without work, for every row that is not
 *                                      `Completada` or `Bloqueada`, and the next row free to take. Without Git
 *                                      coverage or without `gh`, a row is «no cubierto». Local refs only: it never fetches.
 *   node flow-states.mjs --sala <dir>  The queue of the room of `<dir>/sala.json` (FS69b): every open task of every
 *                                      member in waves, by dependencies between members with prefixes (`CORE-E09`),
 *                                      and why each other task waits.
 *
 * `outcome` is `ok`, `no-roadmap` or `no-sala` (exit 1) or `error` (exit 2).
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { runFileSafe } from "./lib/helpers.mjs";
import { STATES_SCHEMA, computeStates } from "./lib/roadmap-states.mjs";
import { cola, loadSala } from "./lib/sala-cola.mjs";
import { ROADMAP_PATH, roadmapRows } from "./lib/task-ficha-gate.mjs";

function finish(result, status = 0) {
  process.stdout.write(`${JSON.stringify({ schema: STATES_SCHEMA, ...result }, null, 2)}\n`);
  process.exit(status);
}

function salaQueue(dir) {
  const loaded = loadSala(path.resolve(dir));
  if (!loaded.ok) finish({ outcome: loaded.error.code === "no_sala" ? "no-sala" : "error", error: loaded.error.message }, loaded.error.code === "no_sala" ? 1 : 2);
  finish({ outcome: "ok", at: new Date().toISOString(), ...cola(loaded.sala) });
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === "--sala" && args.length === 2) salaQueue(args[1]);
  if (args.length) finish({ outcome: "error", error: "flow-states.mjs takes no arguments, or --sala <dir>" }, 2);
  const top = runFileSafe("git", ["rev-parse", "--show-toplevel"]);
  if (!top.ok) finish({ outcome: "error", error: `Not inside a Git repository: ${top.output}` }, 2);
  const root = path.resolve(top.stdout);
  const file = path.join(root, ROADMAP_PATH);
  const rows = fs.existsSync(file) ? roadmapRows(fs.readFileSync(file, "utf8")) : [];
  if (!rows.length) finish({ outcome: "no-roadmap", reason: `${ROADMAP_PATH} is missing or has no table with ID and Estado columns` }, 1);
  finish({ outcome: "ok", ...computeStates(root, rows) });
}

try {
  main();
} catch (error) {
  // An unreadable roadmap: say which, never a stack trace instead of JSON.
  finish({ outcome: "error", error: error.message }, 2);
}
