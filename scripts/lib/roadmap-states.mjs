// FS69a: the states nobody writes in docs/ROADMAP.md, computed as the Orquestación registro block says:
// `Lista` (done in the tree, not delivered) from Git and `En revisión` (pull request open) from the host; since FS69b
// also `En curso` from a local branch without work, as repo-panel computes it.
// Ported from repo-panel (`deriveUnitStates`, `derivedFacts`, `matchesUnitId`) so it runs without the panel.
// Missing coverage never invents a state: an open row is then «no cubierto».
import process from "node:process";

import { DEFAULT_BRANCH_ORDER, runFileSafe } from "./helpers.mjs";
import { openDependencies } from "./task-ficha-gate.mjs";

export const STATES_SCHEMA = "flow-states/v1";
export const NOT_COVERED = "no cubierto";
const MAX_REASON = 200;
const GH_TIMEOUT_MS = 20000;
// Rows whose written state is final for this computation: nothing in Git or the host changes them.
const SETTLED = new Set(["Completada", "Bloqueada"]);

// True when `id` is a whole token of `text`, case-insensitive. Letters and digits join a token, and so does a
// "." followed by one, so "p2" does not match "p2.1-x". The ID goes in the branch name or the PR title.
export function matchesUnitId(text, id) {
  if (!text || !id) return false;
  const haystack = String(text).toLowerCase();
  const needle = String(id).toLowerCase();
  const alnum = (char) => char !== undefined && /[\p{L}\p{N}]/u.test(char);
  const joins = (char, other) => alnum(char) || (char === "." && alnum(other));
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const end = at + needle.length;
    if (!joins(haystack[at - 1], haystack[at - 2]) && !joins(haystack[end], haystack[end + 1])) return true;
  }
  return false;
}

const clip = (text) => (text.length > MAX_REASON ? `${text.slice(0, MAX_REASON)}…` : text);

export const NO_ORIGIN_BASE = "no origin base branch (origin/main, origin/master or a development branch) to compare with";

// The first branch of DEFAULT_BRANCH_ORDER that `origin` has, from local refs, or undefined.
export function originBase(root) {
  return DEFAULT_BRANCH_ORDER.find((name) => runFileSafe("git", ["rev-parse", "-q", "--verify", `refs/remotes/origin/${name}`], { cwd: root }).ok);
}

// `name<TAB>upstream track` lines of for-each-ref, without the base and without branches whose upstream is gone:
// those were merged on the host (squash).
const liveBranches = (listed, base) =>
  listed
    .split("\n")
    .filter(Boolean)
    .map((line) => line.split("\t"))
    .filter(([name, track = ""]) => name !== base && !track.includes("gone"))
    .map(([name]) => name);

// Local refs only, never a fetch: the caller decides when the remote is refreshed.
function gitFacts(root) {
  const git = (...args) => runFileSafe("git", args, { cwd: root });
  const base = originBase(root);
  if (!base) return { ok: false, reason: NO_ORIGIN_BASE };
  const format = "--format=%(refname:short)%09%(upstream:track)";
  const listed = git("for-each-ref", `--no-merged=refs/remotes/origin/${base}`, format, "refs/heads");
  const all = git("for-each-ref", format, "refs/heads");
  const ahead = git("rev-list", "--count", `refs/remotes/origin/${base}..HEAD`);
  const status = git("status", "--porcelain");
  const failed = [listed, all, ahead, status].find((result) => !result.ok);
  if (failed) return { ok: false, reason: clip(failed.output || "git failed") };
  return {
    ok: true,
    base,
    current: git("symbolic-ref", "-q", "--short", "HEAD").stdout || null,
    dirty: status.stdout !== "",
    aheadCurrent: Number(ahead.stdout) > 0,
    branches: liveBranches(listed.stdout, base),
    localBranches: liveBranches(all.stdout, base),
  };
}

// FLOW_STATES_GH_SCRIPT runs a Node script instead of `gh`, so the tests never reach GitHub. `fields` lets the room's
// round (FS70a) also ask for the draft flag and the CI.
export function openPullRequests(root, fields = "number,title,headRefName") {
  const fake = process.env.FLOW_STATES_GH_SCRIPT;
  const args = ["pr", "list", "--state", "open", "--limit", "100", "--json", fields];
  const listed = runFileSafe(fake ? process.execPath : "gh", fake ? [fake, ...args] : args, { cwd: root, timeout: GH_TIMEOUT_MS });
  if (!listed.ok) return { ok: false, reason: clip(listed.output || `gh exited with ${listed.status}`) };
  try {
    const prs = JSON.parse(listed.stdout);
    if (!Array.isArray(prs)) throw new Error("not a list");
    return { ok: true, prs };
  } catch {
    return { ok: false, reason: "gh pr list did not answer a JSON list" };
  }
}

function rowState(row, facts) {
  const pr = facts.prs.find((candidate) => matchesUnitId(candidate.title, row.id) || matchesUnitId(candidate.headRefName, row.id));
  if (pr) return { computed: "En revisión", via: "pr", pr: pr.number };
  const currentWork = facts.current && matchesUnitId(facts.current, row.id) && (facts.dirty || facts.aheadCurrent);
  const branch = currentWork ? facts.current : facts.branches.find((name) => matchesUnitId(name, row.id));
  if (branch) return { computed: "Lista", via: "branch", branch };
  // Only a branch, without work: someone started the task (FS69b, as repo-panel computes it).
  const started = [facts.current, ...facts.localBranches].find((name) => name && matchesUnitId(name, row.id));
  if (started && row.estado !== "En curso") return { computed: "En curso", via: "branch", branch: started };
  return { computed: null };
}

// The first `Pendiente` row whose table dependencies are `Completada` and that has no computed state yet.
function nextRow(rows, states) {
  const busy = new Set(states.filter((state) => state.computed !== null && state.computed !== NOT_COVERED).map((state) => state.id));
  const row = rows.find((candidate) => candidate.estado === "Pendiente" && !busy.has(candidate.id) && openDependencies(candidate, rows).length === 0);
  return row ? { id: row.id, entrega: row.fields.Entrega ?? "" } : null;
}

// `gh` is asked only when Git is covered: without a base to compare with, no state could be computed anyway.
export function computeStates(root, rows) {
  const git = gitFacts(root);
  const host = git.ok ? openPullRequests(root) : { ok: false, reason: "not asked: Git is not covered" };
  const gaps = [
    ...(git.ok ? [] : [{ source: "git", reason: git.reason }]),
    ...(host.ok ? [] : [{ source: "host", reason: host.reason }]),
  ];
  const covered = git.ok && host.ok;
  const states = rows
    .filter((row) => !SETTLED.has(row.estado))
    .map((row) => ({ id: row.id, estado: row.estado, ...(covered ? rowState(row, { ...git, prs: host.prs }) : { computed: NOT_COVERED }) }));
  return {
    schema: STATES_SCHEMA,
    base: git.ok ? git.base : null,
    coverage: { git: git.ok, host: host.ok, gaps },
    rows: states,
    next: nextRow(rows, states),
  };
}
