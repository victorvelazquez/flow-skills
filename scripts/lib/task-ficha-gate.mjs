// FS64: a task is created «ready». A `Pendiente` row of docs/ROADMAP.md that a commit adds or modifies must
// point to a ficha with the five sections of the panel:tareas block, and every item under `## Abierto` must
// carry its recommendation, so `/flow-next` can take it later without asking the decisions again.
// Rows the commit does not touch are never checked: older rows of each repository block nobody.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { fromDocs, safePath } from "./flow-pr-criteria.mjs";

export const ROADMAP_PATH = "docs/ROADMAP.md";
export const FICHA_SECTIONS = ["## Qué es", "## Decisiones", "## Cuidados", "## Plan propuesto", "## Abierto"];
// The ID charset of the panel:tareas block; anything else never becomes a path.
const TASK_ID = /^[A-Za-z][A-Za-z0-9._-]*$/;

function cells(line) {
  const parts = line.trim().split(/(?<!\\)\|/).map((cell) => cell.trim());
  return parts.slice(1, -1);
}

const isTableLine = (line) => line.trim().startsWith("|");
const isSeparator = (line) => /^\|(\s*:?-+:?\s*\|)+\s*$/.test(line.trim());

// Every data row of every table whose header has `ID` and `Estado` columns, keyed by its raw line.
export function roadmapRows(markdown) {
  const lines = markdown.split(/\r?\n/);
  const rows = [];
  let columns = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!isTableLine(line)) {
      columns = null;
      continue;
    }
    if (isSeparator(line)) continue;
    if (isSeparator(lines[index + 1] ?? "")) {
      columns = cells(line);
      continue;
    }
    if (!columns || columns[0] !== "ID" || !columns.includes("Estado")) continue;
    const values = cells(line);
    const field = (name) => values[columns.indexOf(name)] ?? "";
    rows.push({
      line: index + 1,
      raw: line.trim(),
      id: values[0].replace(/`/g, ""),
      // `**Pendiente**` and `` `Pendiente` `` are the same state, as /flow-pr reads them.
      estado: field("Estado").replace(/[*`_]/g, "").trim(),
      ficha: columns.includes("Ficha") ? field("Ficha") : "",
      notas: field("Notas"),
      // Every column by name, so /flow-next reads `Entrega`, `Depende de` and `Resultado visible` too.
      fields: Object.fromEntries(columns.map((name, at) => [name, values[at] ?? ""])),
    });
  }
  return rows;
}

// Rows `Pendiente` in the new roadmap whose line is not identical to the base one.
// Tokens of `Depende de` that name a row are dependencies; the rest (another project, a tool, a decision) only inform.
// Shared by /flow-next and /flow-avance, so both read the same order.
export function rowDependencies(row, rows) {
  const ids = new Set(rows.map((other) => other.id));
  const tokens = (row.fields["Depende de"] ?? "")
    .replace(/[`*_]/g, "")
    .split(/[\s,;]+/)
    .filter((token) => token && !/^(?:—|-|y|and)$/.test(token));
  return { table: tokens.filter((token) => ids.has(token)), informative: tokens.filter((token) => !ids.has(token)) };
}

export function openDependencies(row, rows) {
  const done = new Set(rows.filter((other) => other.estado === "Completada").map((other) => other.id));
  return rowDependencies(row, rows).table.filter((id) => !done.has(id));
}

export function touchedPendingRows(next, base) {
  const before = new Set(roadmapRows(base).map((row) => row.raw));
  return roadmapRows(next).filter((row) => row.estado === "Pendiente" && !before.has(row.raw));
}

// As /flow-pr reads it: a markdown link of docs/ROADMAP.md is relative to docs/, a code span to the repo root.
// `path` is null when the cited file is not a markdown file inside the repository.
function citedPath(text) {
  const link = text.match(/\]\(([^)\s]+)\)/);
  if (link) return { cited: link[1], path: fromDocs(link[1]) };
  const code = text.match(/`([^`]+)`/);
  if (code) return { cited: code[1], path: safePath(code[1]) };
  return null;
}

// The Ficha column wins, then a `Ficha: \`path\`` note, then the default place of the panel:tareas block.
export function fichaPath(row) {
  const fromColumn = row.ficha ? citedPath(row.ficha) : null;
  if (fromColumn) return fromColumn;
  const fromNotes = row.notas.match(/Ficha:?\s*(`[^`]+`)/);
  if (fromNotes) return citedPath(fromNotes[1]);
  const fallback = `odd/tasks/${row.id}.md`;
  return { cited: fallback, path: fallback, fallback: true };
}

export function sectionBody(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trimEnd() === heading);
  if (start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && /^#{1,2} /.test(line));
  return lines.slice(start + 1, end < 0 ? lines.length : end);
}

// A top-level item owns its continuation lines and sub-bullets, so a recommendation written below it counts.
export function openItems(text) {
  const items = [];
  for (const line of sectionBody(text, "## Abierto")) {
    if (/^(?:[-*]|\d+\.)\s+/.test(line)) items.push(line.replace(/^(?:[-*]|\d+\.)\s+/, "").trim());
    else if (items.length && line.trim()) items[items.length - 1] += `\n${line.trim()}`;
  }
  return items;
}

function openItemProblem(text) {
  const index = openItems(text).findIndex((item) => !/^nada\b/i.test(item) && !/recom(?:e|ie)nd/i.test(item));
  return index < 0 ? null : `has ## Abierto item ${index + 1} without a recommendation`;
}

export function isInside(root, target) {
  const relative = path.relative(root, target);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function isIgnored(root, relative) {
  return spawnSync("git", ["check-ignore", "-q", "--", relative], { cwd: root, shell: false }).status === 0;
}

export function fichaProblem(root, { cited, path: relative }) {
  if (!relative) return `${cited} is outside the repository`;
  const target = path.resolve(root, relative);
  if (!isInside(root, target)) return `${relative} is outside the repository`;
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) return `${relative} does not exist`;
  // A symbolic link could still point outside: compare real paths.
  if (!isInside(fs.realpathSync(root), fs.realpathSync(target))) return `${relative} is outside the repository`;
  if (isIgnored(root, relative)) return `${relative} is ignored by Git`;
  // Some editors write accents decomposed (NFD); the headings are compared composed.
  const text = fs.readFileSync(target, "utf8").normalize("NFC");
  const missing = FICHA_SECTIONS.filter((heading) => sectionBody(text, heading) === null);
  if (missing.length) return `${relative} lacks ${missing.join(", ")}`;
  const open = openItemProblem(text);
  return open ? `${relative} ${open}` : null;
}

// One `docs/ROADMAP.md:<line> <ID> (<problem>)` entry per failing row, in table order.
export function incompleteFichas(root, next, base) {
  const problems = [];
  for (const row of touchedPendingRows(next, base)) {
    const where = `${ROADMAP_PATH}:${row.line}`;
    if (!TASK_ID.test(row.id)) {
      problems.push(`${where} (the ID is not a valid task ID)`);
      continue;
    }
    const problem = fichaProblem(root, fichaPath(row));
    if (problem) problems.push(`${where} ${row.id} (${problem})`);
  }
  return problems;
}
