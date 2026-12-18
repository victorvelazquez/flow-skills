// FS70a: the Gentle Shell desktop feed, read only. Each live session publishes a snapshot in
// <agentDir>/desktop/sessions/<name>.json (gentle-shell.desktop-feed/v1); this module turns them into one clean summary
// per session, per member, without tokens. Ported from repo-panel's `readFeed` (server/desktopfeed.js) without what
// only the panel needs (the sessions it hosts, its token). Every string is redacted, a summary is built field by
// field (a raw snapshot never gets out), a dead pid counts as nothing and an unknown format only warns.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { redactText } from "./redact-text.mjs";

export const FEED_SCHEMA = "gentle-shell.desktop-feed/v1";
const MAX_SNAPSHOT = 1024 * 1024;
// Format characters (bidi, zero width) go BEFORE the redaction: one hidden inside a secret would hide it from the patterns.
const FORMAT = /\p{Cf}/gu;
// The id is what an answer must name; a question with more options than an answer can name has none.
const CALL_ID = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_OPTIONS = 64;

// SALA_FEED_ROOTS (separated by the path delimiter) replaces the agent dirs when it is a non-empty string.
export function feedRoots(env = process.env, home = os.homedir()) {
  const custom = env.SALA_FEED_ROOTS;
  if (typeof custom === "string" && custom) return custom.split(path.delimiter).filter(Boolean);
  return [path.join(home, ".gentle-shell", "agent"), path.join(home, ".pi", "agent")];
}

// One line of redacted text, at most `max` characters; anything but a string is empty. The redaction runs before
// the cut, so the cut never leaves half a secret.
const clip = (value, max = 500) => (typeof value === "string" ? redactText(value.replace(FORMAT, "")).replace(/\s+/g, " ").trim().slice(0, max) : "");

function samePath(file) {
  const resolved = path.resolve(file);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function inside(dir, root) {
  const child = samePath(dir);
  const parent = samePath(root);
  return child === parent || child.startsWith(parent.endsWith(path.sep) ? parent : parent + path.sep);
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function sessionState(snap) {
  const state = snap.activity && snap.activity.state;
  if (snap.pendingQuestion || state === "blocked") return "needs-you";
  return state === "working" || state === "waiting" ? state : "idle";
}

// A question is terminal-only unless it says `false`.
function question(pending) {
  if (!pending || typeof pending !== "object") return null;
  const options = Array.isArray(pending.options) ? pending.options : [];
  return {
    id: typeof pending.toolCallId === "string" && CALL_ID.test(pending.toolCallId) && options.length <= MAX_OPTIONS ? pending.toolCallId : null,
    kind: clip(pending.kind, 32),
    text: clip(typeof pending.question === "string" ? pending.question : pending.label, 2000),
    options: options.slice(0, MAX_OPTIONS).map((option) => clip(option && option.label, 200)),
    terminalOnly: pending.terminalOnly !== false,
  };
}

function summary(snap, name) {
  const identity = snap.identity;
  const number = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);
  return {
    id: clip(typeof identity.sessionId === "string" ? identity.sessionId : name, 128),
    mode: clip(identity.mode, 16),
    state: sessionState(snap),
    label: clip(snap.activity && snap.activity.label),
    question: question(snap.pendingQuestion),
    context: number(snap.context && snap.context.percent),
    cost: number(snap.cost && snap.cost.total),
  };
}

// One snapshot: { snap } or { warning }; null when it is skipped without a word (not a plain file).
function readSnapshot(dir, file) {
  const full = path.join(dir, file);
  const stat = fs.lstatSync(full, { throwIfNoEntry: false });
  if (!stat || !stat.isFile()) return null;
  if (stat.size > MAX_SNAPSHOT) return { warning: `${clip(file, 140)}: larger than 1 MiB` };
  let snap;
  try {
    snap = JSON.parse(fs.readFileSync(full, "utf8"));
  } catch {
    return { warning: `${clip(file, 140)}: not valid JSON` };
  }
  if (!snap || snap.schema !== FEED_SCHEMA) {
    const schema = snap && typeof snap.schema === "string" ? clip(snap.schema, 80) : "no schema";
    return { warning: `${clip(file, 140)}: unknown format ${schema}; only ${FEED_SCHEMA} is read` };
  }
  if (!snap.identity || typeof snap.identity !== "object") return { warning: `${clip(file, 140)}: no identity` };
  return { snap };
}

// The same agent dir named twice (a junction, a trailing `.`) is read once.
function uniqueRoots(roots) {
  const seen = new Set();
  return roots.filter((root) => {
    let real;
    try {
      real = fs.realpathSync(root);
    } catch {
      real = path.resolve(root);
    }
    if (seen.has(samePath(real))) return false;
    seen.add(samePath(real));
    return true;
  });
}

function sessionFiles(root, warnings) {
  const dir = path.join(root, "desktop", "sessions");
  try {
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (!stat) return [];
    if (!stat.isDirectory()) {
      warnings.push(`${clip(root, 300)}: the feed is not a plain folder`);
      return [];
    }
    return fs.readdirSync(dir).filter((file) => file.endsWith(".json")).sort();
  } catch (error) {
    warnings.push(`${clip(root, 300)}: the feed could not be read (${error.code || "error"})`);
    return [];
  }
}

// Every live snapshot of `roots` that belongs to one of `repos` (the deepest holding its folder): { name, snap, repo }.
function* liveSnapshots({ roots, repos, alive, warnings }) {
  const deepestFirst = [...repos].sort((a, b) => path.resolve(b.path).length - path.resolve(a.path).length);
  for (const root of uniqueRoots(roots)) {
    const dir = path.join(root, "desktop", "sessions");
    for (const file of sessionFiles(root, warnings)) {
      let read;
      try {
        read = readSnapshot(dir, file);
      } catch (error) {
        read = { warning: `${clip(file, 140)}: could not be read (${error.code || "error"})` };
      }
      if (!read) continue;
      if (read.warning) {
        warnings.push(read.warning);
        continue;
      }
      const { identity } = read.snap;
      if (!alive(identity.pid)) continue;
      const cwds = [identity.cwd, identity.realCwd].filter((cwd) => typeof cwd === "string" && cwd && path.isAbsolute(cwd));
      const repo = deepestFirst.find((candidate) => cwds.some((cwd) => inside(cwd, candidate.path)));
      if (!repo) continue;
      yield { name: file.slice(0, -".json".length), snap: read.snap, repo };
    }
  }
}

// { sessions: { <repo id>: [summary] }, warnings }. `repos` are { id, path }; a session belongs to the deepest repo
// holding its folder.
export function readFeed({ roots = feedRoots(), repos = [], alive = isAlive } = {}) {
  const sessions = Object.fromEntries(repos.map((repo) => [repo.id, []]));
  const warnings = [];
  for (const { name, snap, repo } of liveSnapshots({ roots, repos, alive, warnings })) {
    try {
      sessions[repo.id].push(summary(snap, name));
    } catch {
      warnings.push(`${clip(name, 140)}: could not be read (bad fields)`); // one snapshot never takes the whole feed down
    }
  }
  return { sessions, warnings };
}
