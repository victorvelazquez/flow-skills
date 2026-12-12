/**
 * flow-check-exceptions.mjs — the registry of findings the team decided to live
 * with, each with a reason, an author and an expiry date (ADR 0005).
 *
 * `.flow/exceptions.json` is versioned with the project, so an exception travels
 * in the pull request. An exception silences the finding with the same rule,
 * file and line until its `expiresAt` day (UTC, inclusive); after it the finding
 * comes back.
 */

import fs from "node:fs";
import path from "node:path";

export const EXCEPTIONS_FILE = ".flow/exceptions.json";
export const EXCEPTIONS_SCHEMA = "flow-check-exceptions/v1";
export const DEFAULT_DAYS = 30;
export const MAX_DAYS = 365;
const MAX_REASON = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Today as `YYYY-MM-DD` in UTC, so every machine agrees on when an exception expires. */
export const today = () => new Date().toISOString().slice(0, 10);

const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

// Date.parse accepts 2026-02-31 and rolls it over; a real date survives the round trip.
const isDate = (text) =>
  typeof text === "string" && /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`)) && addDays(text, 0) === text;

const filled = (text) => typeof text === "string" && text.trim() !== "";

/** Null when the reason is usable; otherwise what is wrong with it. */
export function reasonError(reason) {
  if (!filled(reason)) return "needs a reason";
  if (/[\r\n]/.test(reason)) return "reason must be one line";
  if (reason.length > MAX_REASON) return `reason must have at most ${MAX_REASON} characters`;
  return null;
}

function entryError(entry) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return "must be an object";
  if (!filled(entry.rule)) return "rule must name the pattern id (or the checklist id of a budget)";
  if (!filled(entry.file)) return "file must name the file (or the glob of a budget)";
  if (entry.line !== null && !(Number.isInteger(entry.line) && entry.line > 0)) return "line must be a positive integer, or null for a budget";
  const reason = reasonError(entry.reason);
  if (reason) return reason;
  if (!filled(entry.by)) return "by must name who accepted it";
  if (!isDate(entry.createdAt)) return "createdAt must be a YYYY-MM-DD date";
  if (!isDate(entry.expiresAt)) return "expiresAt must be a YYYY-MM-DD date";
  if (entry.expiresAt < entry.createdAt) return "expiresAt must not be before createdAt";
  return null;
}

/** The validated entries of the registry, [] when there is none; a malformed registry throws. */
export function loadExceptions() {
  if (!fs.existsSync(EXCEPTIONS_FILE)) return [];
  let registry;
  try {
    registry = JSON.parse(fs.readFileSync(EXCEPTIONS_FILE, "utf8"));
  } catch (err) {
    throw new Error(`${EXCEPTIONS_FILE} is not valid JSON: ${err.message}`);
  }
  if (registry?.schema !== EXCEPTIONS_SCHEMA || !Array.isArray(registry.exceptions)) {
    throw new Error(`${EXCEPTIONS_FILE} must have schema ${EXCEPTIONS_SCHEMA} and an exceptions list`);
  }
  registry.exceptions.forEach((entry, index) => {
    const error = entryError(entry);
    if (error) throw new Error(`${EXCEPTIONS_FILE}: exceptions[${index}] ${error}; fix or remove that entry`);
  });
  return registry.exceptions;
}

// A budget finding has no pattern: its checklist id is its rule.
const ruleOf = (finding) => finding.pattern ?? finding.checklist;

const matches = (entry, finding) => entry.rule === ruleOf(finding) && entry.file === finding.file && entry.line === (finding.line ?? null);

/**
 * Splits `findings` by the registry: the ones a valid exception covers go to
 * `silenced` with that exception; expired exceptions silence nothing and are
 * listed in `expired`. `expiresAt` is the earliest expiry the result relied on.
 */
export function applyExceptions(findings, exceptions, day = today()) {
  const expired = exceptions.filter((entry) => entry.expiresAt < day);
  const valid = exceptions.filter((entry) => entry.expiresAt >= day);
  const kept = [];
  const silenced = [];
  for (const finding of findings) {
    const exception = valid.find((entry) => matches(entry, finding));
    if (exception) silenced.push({ ...finding, exception });
    else kept.push(finding);
  }
  const used = silenced.map((item) => item.exception.expiresAt).sort();
  return { findings: kept, silenced, expired, expiresAt: used[0] ?? null };
}

/** The entry `--except <file>[:<line>]` adds; throws with what to fix when the input is wrong. */
export function newException({ target, rule, reason, days, by, day = today() }) {
  if (!filled(target)) throw new Error("--except needs <file>[:<line>] of the finding");
  if (!filled(rule)) throw new Error("--except needs --rule <pattern id> (the checklist id for a budget)");
  if (reason === undefined || reason === true) throw new Error("--except needs --reason <text>");
  const reasonProblem = reasonError(reason);
  if (reasonProblem) throw new Error(`--reason: ${reasonProblem}`);
  // A bare `--days` parses as true; only a plain run of digits is a number of days.
  const span = days === undefined ? DEFAULT_DAYS : /^\d+$/.test(String(days)) ? Number(days) : NaN;
  if (!Number.isInteger(span) || span < 1 || span > MAX_DAYS) throw new Error(`--days must be a whole number from 1 to ${MAX_DAYS}`);
  if (!filled(by)) throw new Error("no git user.email: set it with git config user.email <address>, it records who accepted the exception");
  const located = /^(.+):(\d+)$/.exec(target);
  const entry = {
    rule,
    file: located ? located[1] : target,
    line: located ? Number(located[2]) : null,
    reason,
    by,
    createdAt: day,
    expiresAt: addDays(day, span),
  };
  // The same rules as a loaded entry, so --except never writes a registry that fails to load.
  const error = entryError(entry);
  if (error) throw new Error(`--except: ${error}`);
  return entry;
}

/** Appends `entry` to the registry, creating it when missing; a malformed registry is never overwritten. */
export function appendException(entry) {
  const exceptions = [...loadExceptions(), entry];
  fs.mkdirSync(path.dirname(EXCEPTIONS_FILE), { recursive: true });
  fs.writeFileSync(EXCEPTIONS_FILE, JSON.stringify({ schema: EXCEPTIONS_SCHEMA, exceptions }, null, 2) + "\n");
}
