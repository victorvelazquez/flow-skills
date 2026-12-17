// FS68d: the tasks a repository kept in another system, as `/flow-adopt` finds and migrates them to docs/ROADMAP.md.
// Only OpenSpec changes are structured enough for the script: each one with unchecked steps becomes a `Pendiente` row
// whose Notas start with «Migrada; sin verificar», so /flow-next verifies it before anyone implements it. Every other
// source is only reported; the agent migrates it following the skill. Nothing here ever deletes the old system.
import fs from "node:fs";
import path from "node:path";

import { ROADMAP_PATH, isInside, roadmapRows } from "./task-ficha-gate.mjs";

const CHANGES_DIR = "openspec/changes";
const TASK_ID = /^[A-Za-z][A-Za-z0-9._-]*$/;
const UNCHECKED = /^\s*[-*]\s+\[ \]\s*(.*)$/;
const CHECKED = /^\s*[-*]\s+\[[xX]\]/;
// Sources the agent migrates by hand: a folder of plans, or a list or board kept in a file at the root.
const AGENT_SOURCES = ["planning/", "ROADMAP.md", "TODO.md", "TASKS.md", "BACKLOG.md"];

function steps(text) {
  const lines = text.split(/\r?\n/);
  const pending = lines.map((line) => UNCHECKED.exec(line)?.[1]).filter((step) => step !== undefined);
  const done = lines.filter((line) => CHECKED.test(line)).length;
  return { pending, total: pending.length + done };
}

// Active changes only: `archive/` holds the changes OpenSpec already closed.
function openSpecChanges(root) {
  const dir = path.join(root, CHANGES_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== "archive" && fs.existsSync(path.join(dir, entry.name, "tasks.md")))
    .map((entry) => {
      const file = `${CHANGES_DIR}/${entry.name}/tasks.md`;
      return { name: entry.name, file, ...steps(fs.readFileSync(path.join(root, file), "utf8")) };
    });
}

// A name that starts with a digit migrates under a prefixed ID; one that still is not a valid ID goes to the agent.
function taskId(name) {
  const id = TASK_ID.test(name) ? name : `OS-${name}`;
  return TASK_ID.test(id) ? id : null;
}

function agentSources(root) {
  return AGENT_SOURCES.filter((relative) => {
    const stat = fs.statSync(path.join(root, relative), { throwIfNoEntry: false });
    return relative.endsWith("/") ? stat?.isDirectory() : stat?.isFile();
  }).map((relative) => ({ path: relative, migratedBy: "agent" }));
}

// What the plan says: the sources found, who migrates each one, and the rows the script would add.
export function tasksPlan(root, roadmap) {
  const known = new Set(roadmap === null ? [] : roadmapRows(roadmap).map((row) => row.id));
  const changes = openSpecChanges(root).map((change) => ({ ...change, id: taskId(change.name) }));
  // Two changes under one ID, or one under U0 of a new roadmap, would be one row for two tasks: none migrates.
  const claims = new Map(roadmap === null ? [["U0", 1]] : []);
  for (const change of changes) if (change.id && change.pending.length) claims.set(change.id, (claims.get(change.id) ?? 0) + 1);
  const migrate = [];
  const sources = agentSources(root);
  for (const change of changes) {
    const id = change.id;
    const migratedBy =
      change.pending.length === 0
        ? "nothing-pending"
        : !id
          ? "invalid-id"
          : known.has(id)
            ? "already-in-roadmap"
            : claims.get(id) > 1
              ? "duplicate-id"
              : "script";
    sources.push({ path: change.file, migratedBy });
    if (migratedBy === "script") migrate.push({ id, change: change.file, unchecked: change.pending.length, total: change.total, ficha: `odd/tasks/${id}.md` });
  }
  sources.sort((left, right) => (left.path < right.path ? -1 : 1));
  return { roadmap: roadmap === null ? "missing" : "present", sources, migrate };
}

const NEW_COLUMNS = ["ID", "Entrega", "Resultado visible", "Depende de", "Estado", "Notas", "Ficha"];

function rowLine(columns, item) {
  const values = {
    ID: item.id,
    Entrega: `Cambio de OpenSpec \`${item.change.split("/")[2]}\``,
    "Resultado visible": "Por verificar",
    "Depende de": "—",
    Estado: "Pendiente",
    Notas: `Migrada; sin verificar si ya se implementó (${item.unchecked} de ${item.total} pasos sin marcar). Origen: \`${item.change}\``,
    Ficha: `\`${item.ficha}\``,
  };
  return `| ${columns.map((name) => values[name] ?? "").join(" | ")} |`;
}

// A new roadmap starts with the adoption itself as row U0, as repo-panel's INSTALL.md writes it.
function newRoadmap(items) {
  const date = new Date().toISOString().slice(0, 10);
  const adoption = `| U0 | Adoptar la Orquestación | \`/flow-adopt --check\` da \`ready\` | — | Completada | Adoptado con \`/flow-adopt\` el ${date} | |`;
  const next = items.length
    ? "verificar con `/flow-next` las filas «Migrada; sin verificar»: si ya están hechas, pasan a `Completada` con la evidencia."
    : "crear la primera tarea como dice el bloque `panel:tareas`.";
  return [
    "# Roadmap",
    "",
    `**Dónde está:** adoptado con \`/flow-adopt\` el ${date}; ${items.length} tareas migradas de OpenSpec sin verificar.`,
    `**Qué sigue:** ${next}`,
    "**Qué lo bloquea:** nada.",
    "",
    `| ${NEW_COLUMNS.join(" | ")} |`,
    `| ${NEW_COLUMNS.map(() => "---").join(" | ")} |`,
    adoption,
    ...items.map((item) => rowLine(NEW_COLUMNS, item)),
    "",
  ].join("\n");
}

// The rows go right after the last line of the task table; every other line stays as it is.
function appendedRoadmap(roadmap, items) {
  const eol = roadmap.includes("\r\n") ? "\r\n" : "\n";
  const lines = roadmap.split(/\r?\n/);
  const header = lines.findIndex((line) => /^\|\s*ID\s*\|/.test(line.trim()) && /\|\s*Estado\s*\|/.test(line));
  if (header < 0) throw new Error(`${ROADMAP_PATH} has no task table (a header row with ID and Estado columns); add it, then migrate`);
  const columns = lines[header].trim().split("|").slice(1, -1).map((cell) => cell.trim());
  let end = header;
  while (end + 1 < lines.length && lines[end + 1].trim().startsWith("|")) end += 1;
  lines.splice(end + 1, 0, ...items.map((item) => rowLine(columns, item)));
  return lines.join(eol);
}

function fichaText(root, item) {
  const { pending } = steps(fs.readFileSync(path.join(root, item.change), "utf8"));
  const folder = path.posix.dirname(item.change);
  return [
    `# ${item.id} — cambio de OpenSpec migrado sin verificar`,
    "",
    "## Qué es",
    "",
    `El cambio de OpenSpec \`${folder}/\`, que \`/flow-adopt\` pasó a \`${ROADMAP_PATH}\` con ${item.unchecked} de ${item.total} pasos sin marcar. Nadie verificó todavía si ya está implementado: su detalle sigue en esa carpeta.`,
    "",
    "## Decisiones",
    "",
    "ninguna",
    "",
    "## Cuidados",
    "",
    "ninguno",
    "",
    "## Plan propuesto",
    "",
    `Propuesto por \`/flow-adopt\` al migrarlo: los pasos sin marcar de \`${item.change}\`.`,
    "",
    ...pending.map((step) => `- ${step}`),
    "",
    "## Abierto",
    "",
    "nada",
    "",
  ].join("\n");
}

// A linked folder anywhere on the way (a symlink or a Windows junction) must not take a write outside the repository.
function outsideProblem(root, relative) {
  const realRoot = fs.realpathSync(root);
  let probe = path.join(root, relative);
  while (!fs.lstatSync(probe, { throwIfNoEntry: false })) probe = path.dirname(probe);
  let real;
  try {
    real = fs.realpathSync(probe);
  } catch {
    return `${relative} goes through a broken link; remove it and migrate again`;
  }
  return real === realRoot || isInside(realRoot, real) ? null : `${relative} is outside the repository through a linked folder; /flow-adopt never writes there`;
}

// Every text is built, and every refusal raised, before the first write.
export function tasksWrites(root, roadmap, plan) {
  if (plan.roadmap === "present" && plan.migrate.length === 0) throw new Error(`Nothing to migrate: ${ROADMAP_PATH} exists and no OpenSpec change has unchecked steps left to move`);
  const outside = [ROADMAP_PATH, ...plan.migrate.map((item) => item.ficha)].map((relative) => outsideProblem(root, relative)).find(Boolean);
  if (outside) throw new Error(outside);
  const taken = plan.migrate.find((item) => fs.lstatSync(path.join(root, item.ficha), { throwIfNoEntry: false }));
  if (taken) throw new Error(`${taken.ficha} already exists; /flow-adopt never overwrites a ficha: move it or migrate ${taken.id} by hand`);
  const text = roadmap === null ? newRoadmap(plan.migrate) : appendedRoadmap(roadmap, plan.migrate);
  return {
    roadmap: { path: ROADMAP_PATH, text, status: roadmap === null ? "created" : "updated" },
    fichas: plan.migrate.map((item) => ({ path: item.ficha, text: fichaText(root, item) })),
    migrated: plan.migrate.map((item) => item.id),
  };
}
