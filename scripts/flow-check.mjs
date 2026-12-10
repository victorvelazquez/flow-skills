#!/usr/bin/env node
/**
 * flow-check.mjs — check engine with a core that knows no ecosystem.
 *
 * Level 1 (this file): scope from git and the diff, running declared commands,
 * one output schema (`flow-check/v1`), exit codes and recommendations built
 * from the evidence. Level 2: the commands live in the project's
 * `.flow/checks.json`; detection only proposes them. Level 3: knowledge packs
 * (`packs/*.json`) read by `scripts/lib/flow-check-packs.mjs`.
 *
 * Modes (every one prints `flow-check/v1`; any failure exits 1):
 *   --auto | --run-all [--scope <path>] [--since <ref> | --all]
 *   --run <id> [--scope <path>] [--since <ref> | --all]
 *   --evidence [--scope <path>] [--since <ref> | --all]
 *   --scope [<path>] [--since <ref> | --all]
 *   --detect
 *   --init
 *   --report --file <results.json>
 *
 * A full run (--auto, --run-all) stores its evidence bound to the tree in
 * `.git/flow/check-evidence.json`; --evidence says whether it still matches.
 */

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { parseArgs } from "./lib/helpers.mjs";
import { terminateProcessTree } from "./lib/process-control.mjs";
import { classifyFiles, detectPacks, loadPacks, proposeChecks, scanAddedLines } from "./lib/flow-check-packs.mjs";
import { legacyProposal } from "./lib/flow-check-legacy.mjs";

const SCHEMA = "flow-check/v1";
const CONFIG_SCHEMA = "flow-check-config/v1";
const CONFIG_FILE = ".flow/checks.json";
const EVIDENCE_SCHEMA = "flow-check-evidence/v1";
const CHECK_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_COMMAND_LENGTH = 7000;
const MAX_SCAN_BYTES = 1024 * 1024;
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
// "Command not found": sh exits 127; cmd.exe exits 1 (9009 inside batch files) with its
// own sentence, which a real failure of the command does not print.
const NOT_FOUND_CODES = new Set([127, 9009]);
const CMD_NOT_FOUND = /is not recognized as an internal or external command|no se reconoce como un comando interno o externo/i;

class InputError extends Error {}

function emit(mode, status, body) {
  const failed = status === "FAIL" || status === "ERROR";
  process.stdout.write(JSON.stringify({ schema: SCHEMA, mode, status, ...body }, null, 2) + "\n");
  process.exitCode = failed ? 1 : 0;
}

function emitError(mode, error) {
  emit(mode, "ERROR", { error, recommendations: [] });
}

const value = (flags, name) => (typeof flags[name] === "string" ? flags[name] : null);

// ─── Git ──────────────────────────────────────────────────────────────────────

function git(args, { allowFail = false } = {}) {
  const result = spawnSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    if (allowFail) return null;
    throw new InputError(`git ${args.join(" ")} failed: ${(result.stderr || "").trim()}`);
  }
  return result.stdout;
}

const lines = (text) => (text || "").split("\n").map((line) => line.trim()).filter(Boolean);
// NUL-separated git output keeps every file name exact: no quoting, no escapes.
const names = (text) => (text || "").split("\0").filter(Boolean);

/** Changed files against `base` and, for renames, the old name of each new one. */
function changedFiles(base) {
  const fields = names(git(["diff", "--name-status", "-z", "-M", "--diff-filter=ACMRT", base]));
  const files = [];
  const renamedFrom = new Map();
  for (let i = 0; i < fields.length; i += 1) {
    if (/^[RC]/.test(fields[i])) {
      renamedFrom.set(fields[i + 2], fields[i + 1]);
      files.push(fields[i + 2]);
      i += 2;
    } else {
      files.push(fields[i + 1]);
      i += 1;
    }
  }
  return { files, renamedFrom };
}

/**
 * The scope is a set of files from git: the working tree against HEAD by
 * default, against the merge base with `--since <ref>`, or every file with
 * `--all`; `--scope <path>` narrows any of them to a folder or file.
 */
function getScope(flags) {
  if (git(["rev-parse", "--is-inside-work-tree"], { allowFail: true }) === null) {
    throw new InputError("not a git repository: flow-check takes its scope from git");
  }
  const since = value(flags, "since");
  const narrow = value(flags, "scope");
  if ("since" in flags && !since) throw new InputError("--since needs a ref");
  if (since && flags.all) throw new InputError("--since and --all cannot be combined");

  let mode;
  let base = null;
  let files;
  let renamedFrom = new Map();
  const untracked = names(git(["ls-files", "-z", "--others", "--exclude-standard"]));
  if (flags.all) {
    mode = "all";
    files = [...names(git(["ls-files", "-z", "--cached"])), ...untracked];
  } else {
    if (since) {
      mode = "since";
      const merge = git(["merge-base", since, "HEAD"], { allowFail: true });
      if (merge === null) throw new InputError(`cannot find the merge base of ${since} and HEAD`);
      base = merge.trim();
    } else {
      mode = "working-tree";
      base = git(["rev-parse", "--verify", "-q", "HEAD"], { allowFail: true })?.trim() || EMPTY_TREE;
    }
    const changed = changedFiles(base);
    files = [...changed.files, ...untracked];
    renamedFrom = changed.renamedFrom;
  }

  let prefix = null;
  if (narrow) {
    prefix = narrow.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
    files = files.filter((file) => file === prefix || file.startsWith(`${prefix}/`));
  }
  files = [...new Set(files)].filter((file) => fs.existsSync(file));
  return { mode, base, since, path: prefix, files, untracked: new Set(untracked), renamedFrom };
}

function isBinary(buffer) {
  return buffer.subarray(0, 8000).includes(0);
}

/** Added lines per file: the diff against the base, or whole files when there is none. */
function addedLines(scope) {
  const result = {};
  const whole = (file) => {
    try {
      if (fs.statSync(file).size > MAX_SCAN_BYTES) return;
      const buffer = fs.readFileSync(file);
      if (isBinary(buffer)) return;
      result[file] = buffer.toString("utf8").split(/\r?\n/).map((text, index) => [index + 1, text]);
    } catch {
      /* unreadable files are not scanned */
    }
  };
  const tracked = scope.files.filter((file) => scope.base && !scope.untracked.has(file));
  for (const file of scope.files) if (!tracked.includes(file)) whole(file);
  if (tracked.length === 0) return result;

  // One diff per file: the file name comes from the scope, never parsed back from a
  // diff header, where git appends a tab or quotes names with spaces or escapes.
  for (const file of tracked) {
    // With the old name too, git pairs a rename and shows only what really changed.
    const old = scope.renamedFrom.get(file);
    const paths = old ? [old, file] : [file];
    const diff = git(["diff", "-U0", "-M", "--no-color", "--no-ext-diff", scope.base, "--", ...paths]);
    const added = [];
    let inHunk = false;
    let next = 0;
    for (const line of diff.split("\n")) {
      if (line.startsWith("@@")) {
        const match = /\+(\d+)/.exec(line);
        next = match ? Number(match[1]) : 0;
        inHunk = true;
      } else if (inHunk && line.startsWith("+")) {
        added.push([next, line.slice(1).replace(/\r$/, "")]);
        next += 1;
      }
    }
    if (added.length) result[file] = added;
  }
  return result;
}

// ─── Configuration ────────────────────────────────────────────────────────────

function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) return null;
  let config;
  try {
    config = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
  } catch (err) {
    throw new InputError(`${CONFIG_FILE} is not valid JSON: ${err.message}`);
  }
  if (config?.schema !== CONFIG_SCHEMA || !Array.isArray(config.checks)) {
    throw new InputError(`${CONFIG_FILE} must have schema ${CONFIG_SCHEMA} and a checks list`);
  }
  const seen = new Set();
  for (const check of config.checks) {
    if (typeof check?.id !== "string" || !check.id || typeof check.command !== "string" || !check.command.trim()) {
      throw new InputError(`${CONFIG_FILE}: every check needs an id and a command`);
    }
    if (seen.has(check.id)) throw new InputError(`${CONFIG_FILE}: check id '${check.id}' is repeated`);
    if (check.extensions !== undefined && !(Array.isArray(check.extensions) && check.extensions.every((e) => typeof e === "string"))) {
      throw new InputError(`${CONFIG_FILE}: extensions of '${check.id}' must be a list`);
    }
    seen.add(check.id);
  }
  return config;
}

function proposal(cwd) {
  const packs = detectPacks(loadPacks(), cwd);
  if (packs.length) {
    const { checks, sources } = proposeChecks(packs, cwd);
    return { packs: packs.map((pack) => pack.id), config: { schema: CONFIG_SCHEMA, checks }, sources };
  }
  const checks = legacyProposal();
  return {
    packs: [],
    config: { schema: CONFIG_SCHEMA, checks },
    sources: Object.fromEntries(checks.map((check) => [check.id, "legacy-detector"])),
  };
}

// ─── Running checks ───────────────────────────────────────────────────────────

function keyLines(output) {
  const all = lines(output.replace(/\x1B\[[0-9;]*[A-Za-z]/g, ""));
  return all.length <= 20 ? all : [...all.slice(0, 10), `… ${all.length - 20} lines omitted …`, ...all.slice(-10)];
}

// File names come from the repository, so they are untrusted: on POSIX single quotes
// keep every character literal; cmd.exe expands %VAR% even inside double quotes, so
// names with % (or ") cannot be passed safely and are refused.
const unsafeName = (file) => process.platform === "win32" && /[%"]/.test(file);
const quote = (file) =>
  process.platform === "win32" ? `"${file}"` : `'${file.replace(/'/g, "'\\''")}'`;

function execute(command) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(command, {
      shell: true,
      detached: process.platform !== "win32",
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let timedOut = false;
    let settled = false;
    const settle = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...value, duration: Date.now() - start });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      void terminateProcessTree(child).finally(() => {
        // A grandchild may keep the pipes open after the kill; do not wait for it forever.
        setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
          settle({ status: "error", exitCode: null, output: `${output}\ntimed out after ${CHECK_TIMEOUT_MS / 1000} s` });
        }, 5000).unref();
      });
    }, CHECK_TIMEOUT_MS);
    child.stdout.on("data", (chunk) => (output += chunk.toString()));
    child.stderr.on("data", (chunk) => (output += chunk.toString()));
    child.on("error", (err) => settle({ status: "error", exitCode: null, output: `could not start: ${err.message}` }));
    child.on("close", (code) => {
      if (timedOut) {
        settle({ status: "error", exitCode: null, output: `${output}\ntimed out after ${CHECK_TIMEOUT_MS / 1000} s` });
      } else if (code === 0) {
        settle({ status: "passed", exitCode: 0, output });
      } else {
        const notFound = NOT_FOUND_CODES.has(code) || (process.platform === "win32" && CMD_NOT_FOUND.test(output));
        settle({ status: notFound ? "error" : "failed", exitCode: code ?? null, output });
      }
    });
  });
}

/** Runs one check; a `{files}` command receives the scoped files, otherwise it runs on the whole project. */
async function runCheck(check, scope) {
  const scopeApplied = check.command.includes("{files}");
  const base = { id: check.id, command: check.command, scopeApplied };
  let command = check.command;
  let files = null;
  if (scopeApplied) {
    files = check.extensions ? scope.files.filter((file) => check.extensions.some((ext) => file.endsWith(ext))) : scope.files;
    if (files.length === 0) {
      return { ...base, files: 0, status: "skipped", exitCode: null, duration: 0, keyLines: ["no files of this check in the scope"] };
    }
    const unsafe = files.filter(unsafeName);
    if (unsafe.length) {
      const hint = "rename those files or narrow the scope with --scope <path>";
      return { ...base, files: files.length, status: "error", exitCode: null, duration: 0, hint, keyLines: [`names the shell would expand: ${unsafe.join(", ")}`] };
    }
    command = command.replaceAll("{files}", files.map(quote).join(" "));
    if (command.length > MAX_COMMAND_LENGTH) {
      const hint = "narrow the scope with --scope <path>";
      return { ...base, files: files.length, status: "error", exitCode: null, duration: 0, hint, keyLines: [`${files.length} files do not fit in one command line`] };
    }
  }
  const outcome = await execute(command);
  return { ...base, files: files ? files.length : null, status: outcome.status, exitCode: outcome.exitCode, duration: outcome.duration, keyLines: keyLines(outcome.output) };
}

// ─── Status and recommendations ───────────────────────────────────────────────

function overallStatus(results, findings, configured) {
  const failing = results.some((r) => r.status === "failed" || r.status === "error") || findings.some((f) => f.severity === "error");
  if (failing) return "FAIL";
  if (!configured) return "UNCONFIGURED";
  if (results.every((r) => r.status === "skipped")) return "SKIP";
  return "PASS";
}

function recommend(results, findings, configured, fixWhere = `fix its command in ${CONFIG_FILE} or install the tool`) {
  const out = [];
  if (!configured) {
    out.push(`No checks are configured: review the proposal of --detect and confirm it with --init (it writes ${CONFIG_FILE}).`);
  }
  for (const result of results) {
    const first = result.keyLines?.[0] ? `: ${result.keyLines[0]}` : "";
    if (result.status === "failed") {
      out.push(`Fix what '${result.id}' reported (exit ${result.exitCode}${first}) and run /flow-check again.`);
    } else if (result.status === "error") {
      out.push(`'${result.id}' could not run${first}; ${result.hint || fixWhere}.`);
    }
  }
  for (const finding of findings) {
    out.push(`${finding.file}:${finding.line} ${finding.message} (checklist ${finding.checklist}, ${finding.severity}).`);
  }
  return out;
}

function scopeEvidence(scope, packs) {
  return {
    mode: scope.mode,
    base: scope.base,
    since: scope.since,
    path: scope.path,
    files: scope.files,
    classes: classifyFiles(packs, scope.files),
  };
}

// ─── Evidence bound to the tree ───────────────────────────────────────────────

/** The evidence file, per worktree, inside git's own directory: never part of the working tree. */
function evidencePath() {
  return git(["rev-parse", "--git-path", "flow/check-evidence.json"]).trim().replace(/\\/g, "/");
}

/**
 * A fingerprint of the working tree as git sees it: every tracked or untracked,
 * not ignored file that exists, by path and content. Any edit, new file or
 * deletion changes it; files git ignores do not.
 */
function treeFingerprint() {
  const files = [...new Set(names(git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"])))].sort();
  const hash = createHash("sha256");
  for (const file of files) {
    let stat;
    try {
      stat = fs.lstatSync(file);
    } catch {
      continue;
    }
    hash.update(`${file}\0`);
    if (stat.isSymbolicLink()) hash.update(`link:${fs.readlinkSync(file)}`);
    else if (stat.isFile()) hash.update(fs.readFileSync(file));
    else hash.update("dir");
    hash.update("\0");
  }
  return hash.digest("hex");
}

const currentHead = () => git(["rev-parse", "--verify", "-q", "HEAD"], { allowFail: true })?.trim() || null;

const scopeKey = (scope) => ({ mode: scope.mode, base: scope.base, since: scope.since, path: scope.path });

/** Writes the evidence of a full run; a write failure is reported, never hidden as stored. */
function storeEvidence(mode, status, evidence, scope) {
  const file = evidencePath();
  const record = {
    schema: EVIDENCE_SCHEMA,
    at: new Date().toISOString(),
    mode,
    status,
    head: currentHead(),
    tree: treeFingerprint(),
    scope: scopeKey(scope),
    files: scope.files,
    configured: evidence.configured,
    checks: evidence.checks,
    findings: evidence.findings,
  };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(record, null, 2) + "\n");
    fs.renameSync(temp, file);
    return { stored: file, error: null };
  } catch (err) {
    return { stored: null, error: `could not store the evidence in ${file}: ${err.message}` };
  }
}

function readEvidence(file) {
  if (!fs.existsSync(file)) return null;
  let record;
  try {
    record = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new InputError(`${file} is not valid evidence: ${err.message}; run /flow-check --auto to replace it`);
  }
  if (record?.schema !== EVIDENCE_SCHEMA || typeof record.tree !== "string" || typeof record.scope !== "object" || !record.scope) {
    throw new InputError(`${file} is not valid evidence: expected schema ${EVIDENCE_SCHEMA}; run /flow-check --auto to replace it`);
  }
  return record;
}

/** FRESH when the stored run matches HEAD, the working tree and the scope asked for; STALE says why not. */
function evidenceMode(flags) {
  const file = evidencePath();
  const record = readEvidence(file);
  if (!record) {
    emit("evidence", "MISSING", {
      evidence: { file, stored: null, reasons: [] },
      recommendations: ["No stored evidence for this tree: run /flow-check --auto."],
    });
    return;
  }
  const wanted = scopeKey(getScope(flags));
  const reasons = [];
  if (record.head !== currentHead()) reasons.push("head changed");
  if (record.tree !== treeFingerprint()) reasons.push("tree changed");
  if (record.scope.mode !== wanted.mode || record.scope.base !== wanted.base || record.scope.path !== wanted.path) {
    reasons.push("scope changed");
  }
  emit("evidence", reasons.length ? "STALE" : "FRESH", {
    evidence: { file, stored: record, reasons },
    recommendations: reasons.length ? [`The stored evidence is stale (${reasons.join(", ")}): run /flow-check --auto again.`] : [],
  });
}

// ─── Modes ────────────────────────────────────────────────────────────────────

async function runChecks(mode, flags, only) {
  const config = loadConfig();
  const configured = Boolean(config);
  let checks = config ? config.checks : [];
  if (only) {
    if (!config) throw new InputError(`no ${CONFIG_FILE}: there is no check '${only}' to run`);
    checks = checks.filter((check) => check.id === only);
    if (checks.length === 0) throw new InputError(`'${only}' is not a check of ${CONFIG_FILE} (${config.checks.map((c) => c.id).join(", ")})`);
  }
  const scope = getScope(flags);
  const packs = detectPacks(loadPacks(), process.cwd());
  const results = [];
  for (const check of checks) results.push(await runCheck(check, scope));
  const findings = only ? [] : scanAddedLines(packs, addedLines(scope));
  const status = overallStatus(results, findings, configured);
  const evidence = { configured, packs: packs.map((pack) => pack.id), scope: scopeEvidence(scope, packs), checks: results, findings };
  const recommendations = recommend(results, findings, configured);
  // Only a full run is evidence of the tree: --run <id> checked a part of it.
  if (!only) {
    const saved = storeEvidence(mode, status, evidence, scope);
    evidence.stored = saved.stored;
    if (saved.error) recommendations.push(saved.error);
  }
  emit(mode, status, { evidence, recommendations });
}

function report(flags) {
  const file = value(flags, "file");
  if (!file) throw new InputError("--report needs --file <results.json>");
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    throw new InputError(`cannot read ${file}: ${err.message}`);
  }
  const entries = Array.isArray(parsed) ? parsed : [parsed];
  const results = entries.map((entry) => ({
    id: String(entry?.id ?? entry?.tool ?? "unknown"),
    command: entry?.command ?? null,
    status: ["passed", "failed", "error", "skipped"].includes(entry?.status) ? entry.status : "error",
    exitCode: entry?.exitCode ?? null,
    keyLines: Array.isArray(entry?.keyLines) ? entry.keyLines : [],
  }));
  emit("report", overallStatus(results, [], true), {
    evidence: { source: path.basename(file), checks: results, findings: [] },
    recommendations: recommend(results, [], true, "check how it was run"),
  });
}

function detect() {
  const proposed = proposal(process.cwd());
  emit("detect", "INFO", {
    evidence: { configured: fs.existsSync(CONFIG_FILE), packs: proposed.packs, sources: proposed.sources, proposal: proposed.config },
    recommendations: proposed.config.checks.length
      ? [`Review the proposed checks with the person; only after their confirmation run --init to write ${CONFIG_FILE}.`]
      : [`Nothing to propose: declare the checks of this project by hand in ${CONFIG_FILE}.`],
  });
}

function init() {
  if (fs.existsSync(CONFIG_FILE)) throw new InputError(`${CONFIG_FILE} already exists; edit it by hand`);
  const proposed = proposal(process.cwd());
  if (proposed.config.checks.length === 0) throw new InputError(`nothing to propose: declare the checks by hand in ${CONFIG_FILE}`);
  fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(proposed.config, null, 2) + "\n");
  emit("init", "INFO", {
    evidence: { written: CONFIG_FILE, packs: proposed.packs, sources: proposed.sources, proposal: proposed.config },
    recommendations: [],
  });
}

function scopeOnly(flags) {
  const scope = getScope(flags);
  const packs = detectPacks(loadPacks(), process.cwd());
  emit("scope", "INFO", { evidence: { packs: packs.map((pack) => pack.id), scope: scopeEvidence(scope, packs) }, recommendations: [] });
}

const USAGE =
  "usage: flow-check.mjs --auto | --run-all | --run <id> | --evidence | --scope [<path>] | --detect | --init | --report --file <results.json>" +
  " (scope modifiers: --scope <path>, --since <ref>, --all)";

/**
 * Runs everything from the repository root, so `.flow/checks.json`, the packs and
 * the commands see the same project from any subdirectory; `--scope` and `--file`
 * stay relative to where the person called it.
 */
function moveToRoot(flags) {
  const top = git(["rev-parse", "--show-toplevel"], { allowFail: true });
  if (top === null) return;
  const root = fs.realpathSync(top.trim());
  const here = fs.realpathSync(process.cwd());
  if (typeof flags.file === "string") flags.file = path.resolve(here, flags.file);
  if (typeof flags.scope === "string") {
    const scoped = path.relative(root, path.resolve(here, flags.scope)).replace(/\\/g, "/") || ".";
    if (scoped === ".." || scoped.startsWith("../") || path.isAbsolute(scoped)) {
      throw new InputError(`--scope ${flags.scope} is outside the repository`);
    }
    flags.scope = scoped === "." ? true : scoped;
  }
  process.chdir(root);
}

async function main() {
  const flags = parseArgs();
  let mode = "usage";
  try {
    // Errors raised before a mode runs still report the mode that was asked for.
    const asked = ["fix", "checks-only", "detect", "init", "report", "evidence", "run", "auto", "run-all", "scope"].find((name) => name in flags);
    if (asked) mode = asked;
    moveToRoot(flags);
    if (flags.fix) {
      mode = "fix";
      throw new InputError("--fix is not part of flow-check; use /flow-check-fix, which asks for approval first");
    }
    if (flags["checks-only"]) {
      mode = "checks-only";
      throw new InputError("--checks-only and its pass cache were removed: run --auto for fresh evidence");
    }
    if (flags.detect) return detect((mode = "detect"));
    if (flags.init) return init((mode = "init"));
    if (flags.report) return report(flags, (mode = "report"));
    if (flags.evidence) return evidenceMode(flags, (mode = "evidence"));
    if ("run" in flags) {
      mode = "run";
      const id = value(flags, "run");
      if (!id) throw new InputError("--run needs a check id from .flow/checks.json");
      return await runChecks(mode, flags, id);
    }
    if (flags.auto || "run-all" in flags) {
      mode = flags.auto ? "auto" : "run-all";
      return await runChecks(mode, flags, null);
    }
    if ("scope" in flags) return scopeOnly(flags, (mode = "scope"));
    throw new InputError(USAGE);
  } catch (err) {
    if (!(err instanceof InputError) && !(err instanceof Error)) throw err;
    emitError(mode, err.message);
  }
}

await main();
