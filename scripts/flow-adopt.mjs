#!/usr/bin/env node
/**
 * scripts/flow-adopt.mjs — whether a repository is «en condiciones» for the flow, per profile (FS68a), and the
 * adoption that puts it there (FS68b): blocks, hook, and the padrón of the panel profile (FS68c).
 *
 * Usage:
 *   node flow-adopt.mjs --check [--profile panel,sala,piloto]   Read-only; `base` is always checked
 *   node flow-adopt.mjs --plan  [--profile ...]                 Read-only: the blocks, the hook and the padrón it would
 *                                                               write, and the obsolete files and repeated sections
 *   node flow-adopt.mjs --apply [--profile ...] [--block a,b] [--hook] [--padron] [--tasks]   Writes only what was
 *                                                               confirmed
 *
 * --apply never deletes: it appends missing blocks, replaces outdated ones between their markers, creates
 * .git/hooks/pre-commit only when no hook exists, writes only the padrón line of docs/ORQUESTACION.md and, with
 * --tasks (FS68d), creates docs/ROADMAP.md or appends to it one migrated row, with a new ficha, per OpenSpec change
 * with unchecked steps. Obsolete instruction files, repeated AGENTS.md sections and the other old task sources are
 * only named. Anything it cannot apply is an error before the first write.
 *
 * Reads the working tree of the repository it runs in, so a check right after an adoption sees what it wrote.
 * Each check carries `id`, `profile`, `level` (`required` | `recommended`), `status` (`pass` | `fail` | `outdated`),
 * `detail` and `remedy` (null when it passes). `ready` is true when every required check passes.
 * Exit codes: 0 ready, 1 not ready, 2 error (bad arguments, unknown profile, not a Git repository).
 * repo-panel consumes this JSON: change its shape only with a new `schema`.
 */
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { applyBlocks, blockRegions, compareBlocks, loadCatalog, offeredBlocks, publicReport } from "./lib/agents-blocks.mjs";
import { DEFAULT_BRANCH_ORDER, runFileSafe } from "./lib/helpers.mjs";
import { tasksPlan, tasksWrites } from "./lib/adopt-tasks.mjs";
import { FICHA_SECTIONS, ROADMAP_PATH, fichaPath, fichaProblem, roadmapRows, rowDependencies } from "./lib/task-ficha-gate.mjs";

const SCHEMA = "flow-adopt/v1";
const TEMPLATES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "templates", "agents");
const HOOK_TEMPLATE = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "templates", "hooks", "pre-commit");
const HEADER_LINES = ["**Dónde está:**", "**Qué sigue:**", "**Qué lo bloquea:**"];
const STATES = ["Pendiente", "En curso", "Completada", "Bloqueada"];
const TABLE_COLUMNS = ["ID", "Entrega", "Depende de", "Estado"];
const TASK_ID = /^[A-Za-z][A-Za-z0-9._-]*$/;
const PADRON_FILE = "docs/ORQUESTACION.md";
const PADRON_LINE = /^[ \t]*(?:[-*][ \t]+)?\*\*Padrón del panel:\*\*[ \t]*v?(\d+(?:\.\d+)*)[ \t]*\r?$/m;
const OPEN_STATES = new Set(["Pendiente", "En curso"]);
// Files that give agents other instructions; the blocks of AGENTS.md replace them (repo-panel INSTALL.md, step 5).
const OBSOLETE_FILES = [
  ".cursorrules",
  ".cursor/rules",
  ".github/copilot-instructions.md",
  ".github/PULL_REQUEST_TEMPLATE.md",
  ".github/pull_request_template.md",
  ".windsurfrules",
  "CLAUDE.md",
  "GEMINI.md",
  "ai-instructions.md",
];
// Titles of AGENTS.md sections a block already says, as repo-panel's checks.js knows them; one outside the blocks repeats it.
const LEFTOVER_TITLES = new Set(["estados", "comando siguiente", "al terminar una unidad", "memoria", "avisos a dirección", "órdenes de dirección", "órdenes y pases de dirección", "tamaño", "verificación según el riesgo", "contratos entre proyectos", "comandos del propietario", "comandos de la persona", "informar en pantalla", "reporte de unidad", "orquestación"]);
const LEFTOVER_PREFIXES = ["puerta", "antes de escribir el primer archivo"];
const BLOCK_REGION = /<!-- ([a-z]+:[a-z]+) v\d+(?:\.\d+)* -->[\s\S]*?<!-- \/\1 -->/g;

function finish(result, status) {
  process.stdout.write(`${JSON.stringify({ schema: SCHEMA, ...result }, null, 2)}\n`);
  process.exit(status);
}

function git(...args) {
  return runFileSafe("git", args, { env: { ...process.env, LANG: "C", LC_ALL: "C" } });
}

// Strict UTF-8, as /flow-base reads AGENTS.md: a broken file is an error, never a silently mangled pass.
function readText(root, relative) {
  const file = path.join(root, relative);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file)).normalize("NFC");
  } catch {
    throw new Error(`${relative} is not valid UTF-8; fix its encoding and run the check again`);
  }
}

function check(id, profile, level, problem, remedy, status = "fail") {
  return problem
    ? { id, profile, level, status, detail: problem, remedy }
    : { id, profile, level, status: "pass", detail: null, remedy: null };
}

// Strict on purpose: repo-panel builds this command line, and an ignored argument would report a repo as ready
// without checking what was asked.
const USAGE = "--check | --plan | --apply [--block a,b] [--hook] [--padron] [--tasks], each with an optional --profile panel,sala,piloto";
const MODES = new Set(["--check", "--plan", "--apply"]);

function listValue(args, at, what) {
  const value = args[at + 1] ?? "";
  const names = value.split(",").map((name) => name.trim()).filter(Boolean);
  if (names.length === 0 || value.startsWith("--")) throw new Error(`${args[at]} needs a value: ${what}, comma separated`);
  return names;
}

function parseArguments(args) {
  const options = { mode: null, profiles: null, blocks: null, hook: false, padron: false, tasks: false };
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at];
    if (MODES.has(arg) && options.mode === null) options.mode = arg.slice(2);
    else if (arg === "--profile" && options.profiles === null) {
      options.profiles = listValue(args, at, "panel, sala or piloto");
      at += 1;
    } else if (arg === "--block" && options.blocks === null) {
      options.blocks = listValue(args, at, "block names from --plan");
      at += 1;
    } else if (arg === "--hook" && !options.hook) options.hook = true;
    else if (arg === "--padron" && !options.padron) options.padron = true;
    else if (arg === "--tasks" && !options.tasks) options.tasks = true;
    else throw new Error(`Unexpected or repeated argument ${arg}; usage: ${USAGE}`);
  }
  if (options.mode === null) throw new Error(`Nothing to do; usage: ${USAGE}`);
  if (options.mode !== "apply" && (options.blocks || options.hook || options.padron || options.tasks))
    throw new Error(`--block, --hook, --padron and --tasks go only with --apply; usage: ${USAGE}`);
  if (options.mode === "apply" && !options.blocks && !options.hook && !options.padron && !options.tasks)
    throw new Error("--apply needs --block <names>, --hook, --padron, --tasks or a mix");
  return options;
}

function blockChecks(agents, catalog) {
  return compareBlocks(agents, catalog).flatMap((block) => {
    const template = catalog.templates.find((entry) => entry.name === block.name);
    if (!template.inProfiles) return [];
    const remedy = `Install or update ${block.name} with /flow-base --agents-blocks --profile ${template.profile}`;
    if (block.status === "missing") return [check(block.name, template.profile, "required", `AGENTS.md has no ${block.name} block`, remedy)];
    if (block.status === "malformed")
      return [check(block.name, template.profile, "required", `The ${block.name} block is duplicated, unclosed or wraps another block`, `Fix its markers by hand, then: ${remedy}`)];
    if (block.status === "outdated")
      return [check(block.name, template.profile, "required", `${block.name} is v${block.local}; the catalog has v${block.template}`, remedy, "outdated")];
    return [check(block.name, template.profile, "required", null)];
  });
}

function headerProblem(roadmap) {
  const lines = roadmap.split(/\r?\n/);
  const found = HEADER_LINES.map((start) => lines.findIndex((line) => line.startsWith(start)));
  const missing = HEADER_LINES.filter((_, index) => found[index] < 0);
  if (missing.length) return `docs/ROADMAP.md lacks the header lines ${missing.join(", ")}`;
  const ordered = found.every((index, at) => at === 0 || index > found[at - 1]);
  return ordered ? null : `The header lines of docs/ROADMAP.md are not in the order ${HEADER_LINES.join(", ")}`;
}

function tableProblem(roadmap) {
  const header = roadmap.split(/\r?\n/).find((line) => /^\|\s*ID\s*\|/.test(line.trim()));
  if (!header) return "docs/ROADMAP.md has no task table (a header row starting with | ID |)";
  const columns = header.trim().split("|").map((cell) => cell.trim());
  const missing = TABLE_COLUMNS.filter((name) => !columns.includes(name));
  if (missing.length) return `The task table lacks the columns ${missing.join(", ")}`;
  const problems = [];
  const seen = new Set();
  for (const row of roadmapRows(roadmap)) {
    if (!TASK_ID.test(row.id)) problems.push(`line ${row.line}: ${row.id} is not a valid task ID`);
    if (seen.has(row.id)) problems.push(`line ${row.line}: ${row.id} appears more than once`);
    seen.add(row.id);
    if (!STATES.includes(row.estado)) problems.push(`line ${row.line}: ${row.id} has state ${row.estado || "(empty)"}, not one of ${STATES.join(", ")}`);
  }
  return problems.length ? problems.join("; ") : null;
}

// Only open rows: a Completada row created before the fichas existed blocks nobody.
function fichasProblem(root, roadmap) {
  const problems = roadmapRows(roadmap)
    .filter((row) => OPEN_STATES.has(row.estado) && TASK_ID.test(row.id))
    .flatMap((row) => {
      const problem = fichaProblem(root, fichaPath(row));
      return problem ? [`${row.id} (${problem})`] : [];
    });
  return problems.length ? problems.join("; ") : null;
}

// FS68d, from verificar-adopcion.sh: a cycle means no row of it can ever be taken.
function cycleProblem(roadmap) {
  const rows = roadmapRows(roadmap);
  const edges = new Map(rows.map((row) => [row.id, rowDependencies(row, rows).table]));
  const state = new Map();
  const visit = (id, trail) => {
    if (state.get(id) === "done") return null;
    if (state.get(id) === "open") return [...trail.slice(trail.indexOf(id)), id];
    state.set(id, "open");
    for (const next of edges.get(id) ?? []) {
      const cycle = visit(next, [...trail, id]);
      if (cycle) return cycle;
    }
    state.set(id, "done");
    return null;
  };
  for (const row of rows) {
    const cycle = visit(row.id, []);
    if (cycle) return `Dependency cycle: ${cycle.join(" → ")}`;
  }
  return null;
}

// A | inside a cell, raw or escaped, shifts the columns for every reader that splits the row on |.
function cellsProblem(roadmap) {
  const rows = roadmapRows(roadmap);
  const problems = rows
    // More cells than columns: a row that leaves out its trailing empty cells has fewer, and that is fine.
    .filter((row) => row.raw.includes("\\|") || row.raw.split("|").length - 2 > Object.keys(row.fields).length)
    .map((row) => `line ${row.line}: ${row.id}`);
  return problems.length ? `Rows with a | inside a cell: ${problems.join("; ")}` : null;
}

const isHeaderOrTable = (line) => HEADER_LINES.some((start) => line.startsWith(start)) || line.trim().startsWith("|");

// Template marks left unfilled, like <ID>; code spans and <br> are ordinary text.
function placeholdersProblem(roadmap) {
  const found = roadmap
    .split(/\r?\n/)
    .filter(isHeaderOrTable)
    .flatMap((line) => line.replace(/`[^`]*`/g, "").match(/<(?!br\s*\/?>)[^<>\s][^<>]*>/gi) ?? []);
  return found.length ? `Unfilled marks in the header or the table: ${[...new Set(found)].join(", ")}` : null;
}

// Table lines with no header row of their own, as after a blank line: no reader sees them as rows.
function looseRowsProblem(roadmap) {
  const lines = roadmap.split(/\r?\n/);
  const loose = [];
  for (let at = 0; at < lines.length; at += 1) {
    if (!lines[at].trim().startsWith("|") || lines[at - 1]?.trim().startsWith("|")) continue;
    const headed = /^\|(\s*:?-+:?\s*\|)+\s*$/.test(lines[at + 1]?.trim() ?? "");
    if (!headed) loose.push(`line ${at + 1}`);
  }
  return loose.length ? `Table lines outside any table: ${loose.join(", ")}` : null;
}

function publishedProblem(base, roadmap) {
  if (!base) return "origin has no base branch to compare docs/ROADMAP.md with";
  const remote = git("show", `origin/${base}:${ROADMAP_PATH}`);
  if (!remote.ok) return `docs/ROADMAP.md is not in origin/${base}`;
  const local = roadmap.replace(/\r\n/g, "\n").trimEnd();
  return remote.stdout.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").normalize("NFC").trimEnd() === local ? null : `docs/ROADMAP.md differs from origin/${base}`;
}

function roadmapChecks(root, base) {
  const roadmap = readText(root, ROADMAP_PATH);
  const noRoadmap = roadmap === null ? "docs/ROADMAP.md does not exist" : null;
  const fichaRemedy = `Give each open row a ficha with ${FICHA_SECTIONS.join(", ")}, as the panel:tareas block says`;
  return [
    check("roadmap-file", "base", "required", noRoadmap, "Create docs/ROADMAP.md with its three header lines and the task table"),
    check("roadmap-header", "base", "required", noRoadmap ?? headerProblem(roadmap), `Write ${HEADER_LINES.join(", ")} at the top of docs/ROADMAP.md, each on its own line`),
    check("roadmap-table", "base", "required", noRoadmap ?? tableProblem(roadmap), `Use the columns ${TABLE_COLUMNS.join(", ")}, unique IDs and one of ${STATES.join(", ")} as state`),
    check("roadmap-cells", "base", "required", noRoadmap ?? cellsProblem(roadmap), "Write the | inside those cells another way, such as / or a word"),
    check("roadmap-dependency-cycle", "base", "required", noRoadmap ?? cycleProblem(roadmap), "Remove one dependency of the cycle in the Depende de column"),
    check("fichas", "base", "required", noRoadmap ?? fichasProblem(root, roadmap), fichaRemedy),
    check("roadmap-placeholders", "base", "recommended", noRoadmap ?? placeholdersProblem(roadmap), "Replace each mark with its real value"),
    check("roadmap-loose-rows", "base", "recommended", noRoadmap ?? looseRowsProblem(roadmap), "Move those rows into the task table, without blank lines in between"),
    check("roadmap-published", "base", "recommended", noRoadmap ?? publishedProblem(base, roadmap), "Deliver docs/ROADMAP.md with /flow-commit and /flow-pr"),
  ];
}

function hookCheck(root) {
  const hook = git("rev-parse", "--git-path", "hooks/pre-commit");
  const exists = hook.ok && fs.existsSync(path.resolve(root, hook.stdout));
  return check(
    "pre-commit-hook",
    "base",
    "recommended",
    exists ? null : "No pre-commit hook rejects commits on the base branch",
    "Install a pre-commit hook that rejects commits on the base branch in .git/hooks/pre-commit",
  );
}

// Exact names: on a case-insensitive disk existsSync would report both pull request templates for one file.
function existsExactly(root, relative) {
  const parent = path.join(root, path.dirname(relative));
  return fs.existsSync(parent) && fs.readdirSync(parent).includes(path.basename(relative));
}

function obsoleteFiles(root) {
  return OBSOLETE_FILES.filter((relative) => existsExactly(root, relative)).sort();
}

// Level 2 to 4 headings of AGENTS.md outside the block regions whose title a block already says.
function leftoverSections(agents) {
  if (agents === null) return [];
  // The plan reads AGENTS.md raw: without this a BOM or an NFD title would make --plan and --check disagree.
  return agents
    .replace(/^\uFEFF/, "")
    .normalize("NFC")
    .replace(BLOCK_REGION, "")
    .split(/\r?\n/)
    .flatMap((line) => {
      const heading = /^#{2,4}\s+(.*?)\s*#*\s*$/.exec(line)?.[1];
      if (!heading) return [];
      const title = heading.toLowerCase().replace(/`/g, "").replace(/[\s.:;,!?]+$/, "").trim();
      return LEFTOVER_TITLES.has(title) || LEFTOVER_PREFIXES.some((prefix) => title.startsWith(prefix)) ? [heading] : [];
    });
}

function noticeChecks(root, agents) {
  const obsolete = obsoleteFiles(root);
  const leftovers = leftoverSections(agents);
  return [
    check(
      "obsolete-instructions",
      "base",
      "recommended",
      obsolete.length ? `Files that give agents other instructions: ${obsolete.join(", ")}` : null,
      "The AGENTS.md blocks replace them: do not follow them; /flow-adopt never deletes them, remove them by hand once nothing in them is needed",
    ),
    check(
      "leftover-sections",
      "base",
      "recommended",
      leftovers.length ? `AGENTS.md sections outside the blocks that a block already says: ${leftovers.join("; ")}` : null,
      "Replace each section with the block that says it, keeping only the repo's own lines; /flow-adopt never deletes them",
    ),
  ];
}

function padronCheck(root, expected) {
  const remedy = `Write the line - **Padrón del panel:** ${expected} in ${PADRON_FILE}`;
  const text = readText(root, PADRON_FILE);
  const version = text === null ? null : PADRON_LINE.exec(text)?.[1];
  if (!version) return check("padron", "panel", "required", `${PADRON_FILE} has no **Padrón del panel:** line`, remedy);
  if (version !== expected)
    return check("padron", "panel", "required", `The padrón is ${version}; the catalog expects ${expected}`, remedy, "outdated");
  return check("padron", "panel", "required", null);
}

function expectedPadron() {
  return JSON.parse(fs.readFileSync(path.join(TEMPLATES_DIR, "profiles.json"), "utf8")).profiles.panel.padron;
}

function profileChecks(root, agents, profiles) {
  const checks = [];
  if (profiles.includes("panel")) {
    const ignored = git("check-ignore", "-q", "--", ".panel/state.json").ok;
    checks.push(check("panel-ignored", "panel", "required", ignored ? null : ".panel/ is not ignored by Git", "Add .panel/ to .git/info/exclude (never to .gitignore)"));
    checks.push(padronCheck(root, expectedPadron()));
  }
  if (profiles.includes("sala")) {
    const regions = blockRegions(agents, "orquestacion:ciclo");
    checks.push(check(
      "sala-region",
      "sala",
      "required",
      regions?.has("SALA") ? null : "The orquestacion:ciclo block has no SALA region",
      "Reinstall orquestacion:ciclo with /flow-base --agents-blocks --profile sala",
    ));
  }
  return checks;
}

function baseBranch() {
  return DEFAULT_BRANCH_ORDER.find((name) => git("rev-parse", "-q", "--verify", `refs/remotes/origin/${name}`).ok) ?? null;
}

function repositoryRoot() {
  const top = git("rev-parse", "--show-toplevel");
  if (!top.ok) throw new Error(`Not inside a Git repository: ${process.cwd()}`);
  const root = path.resolve(top.stdout);
  process.chdir(root);
  return root;
}

// What the hook part of the adoption can do. Never "replace": an existing hook is the repo's own and stays.
function hookPlan(root, base) {
  const hook = git("rev-parse", "--git-path", "hooks/pre-commit");
  if (!hook.ok) throw new Error(`Cannot locate the hooks directory: ${hook.stderr || hook.stdout}`);
  const file = path.resolve(root, hook.stdout);
  const hooksPath = git("config", "--get", "core.hooksPath");
  if (fs.lstatSync(file, { throwIfNoEntry: false }))
    return { status: "present", path: file, detail: "A pre-commit hook already exists; /flow-adopt never replaces it. Make sure it rejects commits on the base branch." };
  if (hooksPath.ok && hooksPath.stdout)
    return { status: "unavailable", path: file, detail: `core.hooksPath is set to ${hooksPath.stdout}, so Git would not run .git/hooks/pre-commit` };
  if (!base) return { status: "unavailable", path: file, detail: "origin has none of the branches dev, develop, development, main, master; push the base branch first" };
  return { status: "missing", path: file, detail: `Would install a hook that rejects commits on ${base}` };
}

// Raw strict UTF-8, without the NFC normalization of the check: the apply writes this text back.
function readAgentsForWrite(root) {
  const file = path.join(root, "AGENTS.md");
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error("AGENTS.md is a symbolic link; update its blocks by hand");
  if (!fs.existsSync(file)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
  } catch {
    throw new Error("AGENTS.md is not valid UTF-8; fix its encoding and run the adoption again");
  }
}

// Next to the target and renamed, so a failure never leaves a half-written file.
function writeWhole(root, relative, text) {
  const file = path.join(root, relative);
  const temporary = `${file}.flow-adopt-${process.pid}.tmp`;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(temporary, text, { flag: "wx" });
    fs.renameSync(temporary, file);
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    throw error;
  }
}

// `wx` fails if a hook appeared since the plan: even then, an existing hook is never overwritten.
function installHook(file, base) {
  const text = fs.readFileSync(HOOK_TEMPLATE, "utf8").replaceAll("__BASE_BRANCH__", base);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { flag: "wx", mode: 0o755 });
}

// Raw, like AGENTS.md: the padrón and the task migration write the rest of the file back untouched.
function readForWrite(root, relative, byHand) {
  const file = path.join(root, relative);
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${relative} is a symbolic link; ${byHand}`);
  if (!fs.existsSync(file)) return null;
  if (!fs.statSync(file).isFile()) throw new Error(`${relative} is not a file; move it away and run the adoption again`);
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
  } catch {
    throw new Error(`${relative} is not valid UTF-8; fix its encoding and run the adoption again`);
  }
}

const readPadronForWrite = (root) => readForWrite(root, PADRON_FILE, "write the padrón by hand");
const readRoadmapForWrite = (root) => readForWrite(root, ROADMAP_PATH, "migrate the tasks by hand");

// Numeric, part by part, so 1.10 is newer than 1.9: a newer padrón is never lowered, like a newer block.
function compareVersions(left, right) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let at = 0; at < Math.max(a.length, b.length); at += 1) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) - (b[at] ?? 0);
  return 0;
}

// Only the panel profile has a padrón; without it the plan says null.
function padronPlan(root, profiles) {
  if (!profiles.includes("panel")) return null;
  const expected = expectedPadron();
  readPadronForWrite(root);
  // Read like --check (BOM dropped, NFC), so the plan never asks for a padrón the check already passes.
  const found = PADRON_LINE.exec(readText(root, PADRON_FILE) ?? "")?.[1] ?? null;
  const order = found === null ? null : compareVersions(found, expected);
  const status = order === null ? "missing" : order === 0 ? "present" : order < 0 ? "outdated" : "newer";
  return { status, file: PADRON_FILE, found, expected };
}

// Creates the file, or changes only the version of its padrón line, or appends that line: every other line stays.
function padronText(raw, expected, profiles) {
  const line = `- **Padrón del panel:** ${expected}`;
  // The BOM goes back in front untouched; without stripping it the first line never matches PADRON_LINE.
  const bom = raw?.startsWith("\uFEFF") ? "\uFEFF" : "";
  const current = raw === null ? null : raw.slice(bom.length);
  if (current !== null && !PADRON_LINE.test(current) && PADRON_LINE.test(current.normalize("NFC")))
    throw new Error(`The padrón line of ${PADRON_FILE} is not in NFC form; write ${line} by hand`);
  if (current === null) {
    const date = new Date().toISOString().slice(0, 10);
    return `# Orquestación\n\n- **Adopción:** ${date}\n- **Perfiles:** ${profiles.join(", ")}\n${line}\n`;
  }
  if (PADRON_LINE.test(current))
    return bom + current.replace(PADRON_LINE, (match, version) => {
      const at = match.lastIndexOf(version);
      return `${match.slice(0, at)}${expected}${match.slice(at + version.length)}`;
    });
  const eol = current.includes("\r\n") ? "\r\n" : "\n";
  const separator = current === "" || current.endsWith("\n") ? "" : eol;
  return `${bom}${current}${separator}${line}${eol}`;
}

function adoptionState(root, catalog) {
  const base = baseBranch();
  const agents = readAgentsForWrite(root);
  const blocks = compareBlocks(agents, catalog);
  return {
    base,
    agents,
    blocks,
    offer: offeredBlocks(blocks),
    hook: hookPlan(root, base),
    padron: padronPlan(root, catalog.profiles),
    obsolete: obsoleteFiles(root),
    leftovers: leftoverSections(agents),
    tasks: tasksPlan(root, readRoadmapForWrite(root)),
  };
}

function runPlan(options) {
  const root = repositoryRoot();
  const catalog = loadCatalog(TEMPLATES_DIR, options.profiles ?? []);
  const { base, blocks, offer, hook, padron, obsolete, leftovers, tasks } = adoptionState(root, catalog);
  const tasksPending = tasks.roadmap === "missing" || tasks.migrate.length > 0;
  const pending = offer.length > 0 || hook.status === "missing" || ["missing", "outdated"].includes(padron?.status) || tasksPending;
  const nextAction = pending ? "ask-adopt" : "done";
  finish({ mode: "plan", root, base, profiles: catalog.profiles, blocks: publicReport(blocks), offer, hook, padron, obsolete, leftovers, tasks, nextAction }, 0);
}

function runApply(options) {
  const root = repositoryRoot();
  const catalog = loadCatalog(TEMPLATES_DIR, options.profiles ?? []);
  const { base, agents, hook, padron, tasks } = adoptionState(root, catalog);
  if (options.hook && hook.status !== "missing") throw new Error(`The pre-commit hook was not installed: ${hook.detail}`);
  if (options.padron && padron === null) throw new Error("--padron needs --profile panel: the padrón belongs to the panel profile");
  if (options.padron && padron.status === "present") throw new Error(`The padrón is already ${padron.expected} in ${PADRON_FILE}; nothing to write`);
  if (options.padron && padron.status === "newer")
    throw new Error(`The padrón ${padron.found} in ${PADRON_FILE} is newer than the catalog's ${padron.expected}; /flow-adopt never lowers it`);
  // Every text is produced, and so every refusal raised, before the first write: nothing is ever half applied.
  const blocks = options.blocks ? applyBlocks(agents, catalog, options.blocks) : { applied: [] };
  const padronFile = options.padron ? padronText(readPadronForWrite(root), padron.expected, catalog.profiles) : null;
  const migration = options.tasks ? tasksWrites(root, readRoadmapForWrite(root), tasks) : null;
  if (options.blocks) writeWhole(root, "AGENTS.md", blocks.text);
  if (options.hook) installHook(hook.path, base);
  if (options.padron) writeWhole(root, PADRON_FILE, padronFile);
  // The fichas first: a failure then leaves no roadmap row pointing to a missing ficha.
  for (const ficha of migration?.fichas ?? []) writeWhole(root, ficha.path, ficha.text);
  if (migration) writeWhole(root, migration.roadmap.path, migration.roadmap.text);
  const after = adoptionState(root, catalog);
  const installed = options.hook ? { ...after.hook, status: "installed", detail: `Rejects commits on ${base}` } : after.hook;
  const written = options.padron ? { ...after.padron, status: "written" } : after.padron;
  const migrated = migration && { roadmap: migration.roadmap.status, migrated: migration.migrated, fichas: migration.fichas.map((ficha) => ficha.path) };
  finish({ mode: "apply", root, base, profiles: catalog.profiles, applied: blocks.applied, hook: installed, padron: written, tasks: migrated, offer: after.offer, nextAction: "check" }, 0);
}

function summarize(checks, level) {
  const scoped = checks.filter((entry) => entry.level === level);
  return { pass: scoped.filter((entry) => entry.status === "pass").length, total: scoped.length };
}

function runCheck(options) {
  const root = repositoryRoot();
  const catalog = loadCatalog(TEMPLATES_DIR, options.profiles ?? []);
  const agents = readText(root, "AGENTS.md");
  const base = baseBranch();
  const checks = [
    check("base-branch", "base", "required", base ? null : "origin has none of the branches dev, develop, development, main, master", "Push the base branch to origin"),
    check("agents-file", "base", "required", agents === null ? "AGENTS.md does not exist" : null, "Create AGENTS.md and install the blocks with /flow-base --agents-blocks"),
    ...blockChecks(agents, catalog),
    ...roadmapChecks(root, base),
    hookCheck(root),
    check(
      "old-marker",
      "base",
      "recommended",
      /<!--\s*orquestacion:bloque\b/.test(agents ?? "") ? "AGENTS.md still has the old orquestacion:bloque marker" : null,
      "Remove the old orquestacion:bloque section once the blocks that replace it are installed",
    ),
    ...noticeChecks(root, agents),
    ...profileChecks(root, agents, catalog.profiles),
  ];
  const required = summarize(checks, "required");
  const ready = required.pass === required.total;
  finish({ mode: "check", root, base, profiles: catalog.profiles, ready, summary: { required, recommended: summarize(checks, "recommended") }, checks }, ready ? 0 : 1);
}

const RUNNERS = { check: runCheck, plan: runPlan, apply: runApply };

try {
  const options = parseArguments(process.argv.slice(2));
  RUNNERS[options.mode](options);
} catch (error) {
  finish({ outcome: "error", error: error.message }, 2);
}
