#!/usr/bin/env node
/**
 * scripts/flow-adopt.mjs — whether a repository is «en condiciones» for the flow, per profile (FS68a), and the
 * adoption that puts it there (FS68b).
 *
 * Usage:
 *   node flow-adopt.mjs --check [--profile panel,sala,piloto]   Read-only; `base` is always checked
 *   node flow-adopt.mjs --plan  [--profile ...]                 Read-only: the blocks and the hook it would install
 *   node flow-adopt.mjs --apply [--profile ...] [--block a,b] [--hook]   Writes only what the person confirmed
 *
 * --apply never deletes: it appends missing blocks, replaces outdated ones between their markers and creates
 * .git/hooks/pre-commit only when no hook exists. Anything it cannot apply is an error before the first write.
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
import { FICHA_SECTIONS, ROADMAP_PATH, fichaPath, fichaProblem, roadmapRows } from "./lib/task-ficha-gate.mjs";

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
const USAGE = "--check | --plan | --apply [--block a,b] [--hook], each with an optional --profile panel,sala,piloto";
const MODES = new Set(["--check", "--plan", "--apply"]);

function listValue(args, at, what) {
  const value = args[at + 1] ?? "";
  const names = value.split(",").map((name) => name.trim()).filter(Boolean);
  if (names.length === 0 || value.startsWith("--")) throw new Error(`${args[at]} needs a value: ${what}, comma separated`);
  return names;
}

function parseArguments(args) {
  const options = { mode: null, profiles: null, blocks: null, hook: false };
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
    else throw new Error(`Unexpected or repeated argument ${arg}; usage: ${USAGE}`);
  }
  if (options.mode === null) throw new Error(`Nothing to do; usage: ${USAGE}`);
  if (options.mode !== "apply" && (options.blocks || options.hook)) throw new Error(`--block and --hook go only with --apply; usage: ${USAGE}`);
  if (options.mode === "apply" && !options.blocks && !options.hook) throw new Error("--apply needs --block <names>, --hook or both");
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

function roadmapChecks(root) {
  const roadmap = readText(root, ROADMAP_PATH);
  const noRoadmap = roadmap === null ? "docs/ROADMAP.md does not exist" : null;
  const fichaRemedy = `Give each open row a ficha with ${FICHA_SECTIONS.join(", ")}, as the panel:tareas block says`;
  return [
    check("roadmap-file", "base", "required", noRoadmap, "Create docs/ROADMAP.md with its three header lines and the task table"),
    check("roadmap-header", "base", "required", noRoadmap ?? headerProblem(roadmap), `Write ${HEADER_LINES.join(", ")} at the top of docs/ROADMAP.md, each on its own line`),
    check("roadmap-table", "base", "required", noRoadmap ?? tableProblem(roadmap), `Use the columns ${TABLE_COLUMNS.join(", ")}, unique IDs and one of ${STATES.join(", ")} as state`),
    check("fichas", "base", "required", noRoadmap ?? fichasProblem(root, roadmap), fichaRemedy),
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

function padronCheck(root, expected) {
  const remedy = `Write the line - **Padrón del panel:** ${expected} in ${PADRON_FILE}`;
  const text = readText(root, PADRON_FILE);
  const version = text === null ? null : PADRON_LINE.exec(text)?.[1];
  if (!version) return check("padron", "panel", "required", `${PADRON_FILE} has no **Padrón del panel:** line`, remedy);
  if (version !== expected)
    return check("padron", "panel", "required", `The padrón is ${version}; the catalog expects ${expected}`, remedy, "outdated");
  return check("padron", "panel", "required", null);
}

function profileChecks(root, agents, profiles) {
  const manifest = JSON.parse(fs.readFileSync(path.join(TEMPLATES_DIR, "profiles.json"), "utf8"));
  const checks = [];
  if (profiles.includes("panel")) {
    const ignored = git("check-ignore", "-q", "--", ".panel/state.json").ok;
    checks.push(check("panel-ignored", "panel", "required", ignored ? null : ".panel/ is not ignored by Git", "Add .panel/ to .git/info/exclude (never to .gitignore)"));
    checks.push(padronCheck(root, manifest.profiles.panel.padron));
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

// Next to the target and renamed, so a failure never leaves a half-written AGENTS.md.
function writeAgents(root, text) {
  const file = path.join(root, "AGENTS.md");
  const temporary = `${file}.flow-adopt-${process.pid}.tmp`;
  try {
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

function adoptionState(root, catalog) {
  const base = baseBranch();
  const agents = readAgentsForWrite(root);
  const blocks = compareBlocks(agents, catalog);
  return { base, agents, blocks, offer: offeredBlocks(blocks), hook: hookPlan(root, base) };
}

function runPlan(options) {
  const root = repositoryRoot();
  const catalog = loadCatalog(TEMPLATES_DIR, options.profiles ?? []);
  const { base, blocks, offer, hook } = adoptionState(root, catalog);
  const nextAction = offer.length > 0 || hook.status === "missing" ? "ask-adopt" : "done";
  finish({ mode: "plan", root, base, profiles: catalog.profiles, blocks: publicReport(blocks), offer, hook, nextAction }, 0);
}

function runApply(options) {
  const root = repositoryRoot();
  const catalog = loadCatalog(TEMPLATES_DIR, options.profiles ?? []);
  const { base, agents, hook } = adoptionState(root, catalog);
  if (options.hook && hook.status !== "missing") throw new Error(`The pre-commit hook was not installed: ${hook.detail}`);
  // applyBlocks validates every name before producing text, so a refused block writes nothing at all.
  const blocks = options.blocks ? applyBlocks(agents, catalog, options.blocks) : { applied: [] };
  if (options.blocks) writeAgents(root, blocks.text);
  if (options.hook) installHook(hook.path, base);
  const after = adoptionState(root, catalog);
  const installed = options.hook ? { ...after.hook, status: "installed", detail: `Rejects commits on ${base}` } : after.hook;
  finish({ mode: "apply", root, base, profiles: catalog.profiles, applied: blocks.applied, hook: installed, offer: after.offer, nextAction: "check" }, 0);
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
    ...roadmapChecks(root),
    hookCheck(root),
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
