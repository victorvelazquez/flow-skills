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
 *   --except <file>[:<line>] --rule <id> --reason <text> [--days <n>]
 *   --report --file <results.json>
 *
 * A full run (--auto, --run-all) stores its evidence bound to the tree in
 * `.git/flow/check-evidence.json`; --evidence says whether it still matches.
 * Findings covered by a valid exception of `.flow/exceptions.json` are silenced
 * (ADR 0005).
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

import { emitJson } from "./lib/emit-json.mjs";
import { parseArgs } from "./lib/helpers.mjs";
import { terminateProcessTree } from "./lib/process-control.mjs";
import { classifyFiles, detectPacks, loadPacks, proposeChecks, scanAddedLines, scanRemovedLines } from "./lib/flow-check-packs.mjs";
import { legacyProposal } from "./lib/flow-check-legacy.mjs";
import { budgetsError, measureBudgets } from "./lib/flow-check-budgets.mjs";
import { appendException, applyExceptions, loadExceptions, newException, today } from "./lib/flow-check-exceptions.mjs";
import {
  addedLines,
  currentHead,
  evidencePathFor,
  getScope,
  isAncestor,
  modeChanged,
  moveToRoot,
  removedLines,
  scopeKey,
  treeFingerprint,
  workingTreeClean,
} from "./lib/git-scope.mjs";

const SCHEMA = "flow-check/v1";
const CONFIG_SCHEMA = "flow-check-config/v1";
const CONFIG_FILE = ".flow/checks.json";
const EVIDENCE_SCHEMA = "flow-check-evidence/v1";
const CHECK_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_COMMAND_LENGTH = 7000;
// "Command not found": sh exits 127; cmd.exe exits 1 (9009 inside batch files) with its
// own sentence, which a real failure of the command does not print.
const NOT_FOUND_CODES = new Set([127, 9009]);
const CMD_NOT_FOUND = /is not recognized as an internal or external command|no se reconoce como un comando interno o externo/i;

class InputError extends Error {}

function emit(mode, status, body) {
  const failed = status === "FAIL" || status === "ERROR";
  emitJson({ schema: SCHEMA, mode, status, ...body }, { pretty: true });
  process.exitCode = failed ? 1 : 0;
}

function emitError(mode, error) {
  emit(mode, "ERROR", { error, recommendations: [] });
}

const value = (flags, name) => (typeof flags[name] === "string" ? flags[name] : null);

const lines = (text) => (text || "").split("\n").map((line) => line.trim()).filter(Boolean);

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
  const budgetError = budgetsError(config.budgets, CONFIG_FILE);
  if (budgetError) throw new InputError(budgetError);
  return config;
}

// Packs that recognise the project but declare no proposals at all (they only
// bring patterns) keep the earlier detector's proposal instead of an empty one.
function proposal(cwd) {
  const packs = detectPacks(loadPacks(), cwd);
  if (packs.some((pack) => pack.proposals.length)) {
    const { checks, sources } = proposeChecks(packs, cwd);
    return { packs: packs.map((pack) => pack.id), config: { schema: CONFIG_SCHEMA, checks }, sources };
  }
  const checks = legacyProposal();
  return {
    packs: packs.map((pack) => pack.id),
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
    // A budget finding names a glob, not a line.
    const where = finding.line === null ? finding.file : `${finding.file}:${finding.line}`;
    out.push(`${where} ${finding.message} (checklist ${finding.checklist}, ${finding.severity}).`);
  }
  return out;
}

function recommendExpired(expired) {
  return expired.map((entry) => {
    const where = entry.line === null ? entry.file : `${entry.file}:${entry.line}`;
    return `${where} exception for '${entry.rule}' expired on ${entry.expiresAt}: fix the finding or renew it with --except.`;
  });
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

/** Writes the evidence of a full run; a write failure is reported, never hidden as stored. */
function storeEvidence(mode, status, evidence, scope) {
  const file = evidencePathFor("check-evidence.json");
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
    // The run is only true until the first exception it relied on expires.
    exceptionsExpireAt: evidence.exceptionsExpireAt,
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

const sameScope = (a, b) => a.mode === b.mode && a.base === b.base && a.path === b.path;

/**
 * True when HEAD is a commit of exactly the tree the stored run checked: the
 * commits descend from the checked HEAD, the working tree is clean (so HEAD holds
 * every checked file), no file changed its mode or was added as other than a
 * plain file since the checked HEAD (the fingerprint does not see modes) and the asked scope names the same files. A working-tree
 * run covers a --since scope only when its merge base is the checked HEAD, that
 * is, the branch had no commits the run did not see.
 */
function committedCheckedTree(record, wanted, tree) {
  if (!record.head || record.tree !== tree || !isAncestor(record.head, "HEAD") || !workingTreeClean()) return false;
  if (modeChanged(record.head, "HEAD")) return false;
  if (sameScope(record.scope, wanted)) return true;
  return (
    record.scope.mode === "working-tree" &&
    wanted.mode === "since" &&
    wanted.base === record.head &&
    wanted.path === record.scope.path
  );
}

/**
 * FRESH when the stored run matches HEAD, the working tree and the scope asked
 * for, or when HEAD only commits the tree it checked; STALE says why not.
 * `evidence.head` is the commit the evidence describes when FRESH.
 */
function evidenceMode(flags) {
  const file = evidencePathFor("check-evidence.json");
  const record = readEvidence(file);
  if (!record) {
    emit("evidence", "MISSING", {
      evidence: { file, stored: null, reasons: [] },
      recommendations: ["No stored evidence for this tree: run /flow-check --auto."],
    });
    return;
  }
  const wanted = scopeKey(getScope(flags));
  const head = currentHead();
  const tree = treeFingerprint();
  const reasons = [];
  if (record.head === head || !committedCheckedTree(record, wanted, tree)) {
    if (record.head !== head) reasons.push("head changed");
    if (record.tree !== tree) reasons.push("tree changed");
    if (!sameScope(record.scope, wanted)) reasons.push("scope changed");
  }
  if (record.exceptionsExpireAt && record.exceptionsExpireAt < today()) reasons.push("exception expired");
  emit("evidence", reasons.length ? "STALE" : "FRESH", {
    evidence: { file, head: reasons.length ? null : head, stored: record, reasons },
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
  // Budgets, like findings, describe the whole tree: a partial --run measures none.
  const budgets = only ? { budgets: [], findings: [], recommendations: [] } : measureBudgets(config?.budgets, process.cwd());
  const found = only ? [] : [...scanAddedLines(packs, addedLines(scope)), ...scanRemovedLines(packs, removedLines(scope)), ...budgets.findings];
  const { findings, silenced, expired, expiresAt } = applyExceptions(found, loadExceptions());
  const status = overallStatus(results, findings, configured);
  const evidence = {
    configured,
    packs: packs.map((pack) => pack.id),
    scope: scopeEvidence(scope, packs),
    checks: results,
    findings,
    budgets: budgets.budgets,
    exceptions: { silenced, expired },
    exceptionsExpireAt: expiresAt,
  };
  const recommendations = [...recommend(results, findings, configured), ...recommendExpired(expired), ...budgets.recommendations];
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

function gitUserEmail() {
  const result = spawnSync("git", ["config", "user.email"], { encoding: "utf8" });
  return result.status === 0 ? result.stdout.trim() : "";
}

function except(flags) {
  const entry = newException({
    target: flags.except,
    rule: value(flags, "rule"),
    reason: flags.reason,
    days: flags.days,
    by: gitUserEmail(),
  });
  appendException(entry);
  emit("except", "INFO", { evidence: { written: ".flow/exceptions.json", added: entry }, recommendations: [] });
}

function scopeOnly(flags) {
  const scope = getScope(flags);
  const packs = detectPacks(loadPacks(), process.cwd());
  emit("scope", "INFO", { evidence: { packs: packs.map((pack) => pack.id), scope: scopeEvidence(scope, packs) }, recommendations: [] });
}

const USAGE =
  "usage: flow-check.mjs --auto | --run-all | --run <id> | --evidence | --scope [<path>] | --detect | --init" +
  " | --except <file>[:<line>] --rule <id> --reason <text> [--days <n>] | --report --file <results.json>" +
  " (scope modifiers: --scope <path>, --since <ref>, --all)";

async function main() {
  const flags = parseArgs();
  let mode = "usage";
  try {
    // Errors raised before a mode runs still report the mode that was asked for.
    const asked = ["fix", "checks-only", "detect", "init", "except", "report", "evidence", "run", "auto", "run-all", "scope"].find((name) => name in flags);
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
    if ("except" in flags) return except(flags, (mode = "except"));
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
