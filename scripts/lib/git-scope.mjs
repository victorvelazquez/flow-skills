/**
 * git-scope.mjs — the git scope and the tree fingerprint shared by the flow engines.
 *
 * The scope is a set of files from git; the fingerprint binds stored evidence to
 * the working tree. Nothing here knows any ecosystem.
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { runCommand } from "./run-command.mjs";

const MAX_SCAN_BYTES = 1024 * 1024;
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** Invalid input or a git failure; the callers report its message as an ERROR. */
export class ScopeError extends Error {}

const value = (flags, name) => (typeof flags[name] === "string" ? flags[name] : null);

export function git(args, { allowFail = false } = {}) {
  const result = runCommand("git", ["-c", "core.quotePath=false", ...args], {
    cwd: process.cwd(),
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.status !== 0) {
    if (allowFail) return null;
    throw new ScopeError(`git ${args.join(" ")} failed: ${(result.stderr || "").trim()}`);
  }
  return result.stdout;
}

// NUL-separated git output keeps every file name exact: no quoting, no escapes.
export const names = (text) => (text || "").split("\0").filter(Boolean);

/** Changed files against `base` and, for renames, the old name of each new one. */
export function changedFiles(base) {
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

/** A ref git can only read as a ref: never an option, a range or a reflog entry. */
export function isSafeGitRef(ref) {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/.test(ref) &&
    !ref.startsWith("-") &&
    !ref.includes("..") &&
    !ref.includes("//") &&
    !ref.includes("@{") &&
    !ref.endsWith("/") &&
    !ref.endsWith(".") &&
    !ref.endsWith(".lock")
  );
}

/** `ref` when it is safe; otherwise a WARNING on stderr and null, so the scope falls back. */
export function safeSinceRef(ref) {
  if (isSafeGitRef(ref)) return ref;
  process.stderr.write(
    `WARNING: ignoring unsafe --since ref '${ref}'. Use only letters, numbers, '/', '.', '_' and '-'.\n`,
  );
  return null;
}

/** Names changed between `revisions` (`--cached` for the staged ones); none when git fails. */
export const changedNames = (...revisions) =>
  names(git(["diff", "--name-only", "-z", "--diff-filter=ACMRT", ...revisions], { allowFail: true }));

/** Staged, unstaged and untracked names, once each. */
export function workingTreeNames() {
  const untracked = names(git(["ls-files", "-z", "--others", "--exclude-standard"], { allowFail: true }));
  return [...new Set([...changedNames("--cached"), ...changedNames(), ...untracked])];
}

/**
 * The changes flow-refactor and flow-ui review when no path is given: the branch
 * since a safe `since` ref, else the working tree, else the last commit. A step
 * that fails or finds nothing falls through to the next; none of them throws.
 */
export function changedScope(since) {
  if (since) {
    const files = changedNames(`${since}...HEAD`);
    if (files.length) return { files, detectionMethod: `git-since-${since}` };
  }
  const workingTree = workingTreeNames();
  if (workingTree.length) return { files: workingTree, detectionMethod: "git-working-tree" };
  const lastCommit = changedNames("HEAD~1", "HEAD");
  if (lastCommit.length) return { files: lastCommit, detectionMethod: "git-diff-head" };
  return { files: [], detectionMethod: null };
}

/**
 * The scope is a set of files from git: the working tree against HEAD by
 * default, against the merge base with `--since <ref>`, or every file with
 * `--all`; `--scope <path>` narrows any of them to a folder or file. `tool`
 * names the caller in the error outside a repository.
 */
export function getScope(flags, tool = "flow-check") {
  if (git(["rev-parse", "--is-inside-work-tree"], { allowFail: true }) === null) {
    throw new ScopeError(`not a git repository: ${tool} takes its scope from git`);
  }
  const since = value(flags, "since");
  const narrow = value(flags, "scope");
  if ("since" in flags && !since) throw new ScopeError("--since needs a ref");
  if (since && flags.all) throw new ScopeError("--since and --all cannot be combined");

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
      if (merge === null) throw new ScopeError(`cannot find the merge base of ${since} and HEAD`);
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

export function isBinary(buffer) {
  return buffer.subarray(0, 8000).includes(0);
}

/** Added lines per file: the diff against the base, or whole files when there is none. */
export function addedLines(scope) {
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

  for (const file of tracked) {
    const added = diffLines(scope, file, "+");
    if (added.length) result[file] = added;
  }
  return result;
}

/**
 * Removed lines per file, numbered in the base: only tracked files with a base
 * have any; an untracked file or a scope without a base removes nothing.
 */
export function removedLines(scope) {
  const result = {};
  if (!scope.base) return result;
  for (const file of scope.files) {
    if (scope.untracked.has(file)) continue;
    const removed = diffLines(scope, file, "-");
    if (removed.length) result[file] = removed;
  }
  return result;
}

// The lines of one side (`+` added, numbered in the tree; `-` removed, numbered in
// the base) of one file's diff against the base. One diff per file: the file name
// comes from the scope, never parsed back from a diff header, where git appends a
// tab or quotes names with spaces or escapes.
function diffLines(scope, file, side) {
  // With the old name too, git pairs a rename and shows only what really changed.
  const old = scope.renamedFrom.get(file);
  const paths = old ? [old, file] : [file];
  const diff = git(["diff", "-U0", "-M", "--no-color", "--no-ext-diff", scope.base, "--", ...paths]);
  const start = side === "+" ? /\+(\d+)/ : /-(\d+)/;
  const lines = [];
  let inHunk = false;
  let next = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("@@")) {
      const match = start.exec(line);
      next = match ? Number(match[1]) : 0;
      inHunk = true;
    } else if (inHunk && line.startsWith(side)) {
      lines.push([next, line.slice(1).replace(/\r$/, "")]);
      next += 1;
    }
  }
  return lines;
}

/** An evidence file, per worktree, inside git's own directory: never part of the working tree. */
export function evidencePathFor(name) {
  return git(["rev-parse", "--git-path", `flow/${name}`]).trim().replace(/\\/g, "/");
}

/**
 * A fingerprint of the working tree as git sees it: every tracked or untracked,
 * not ignored file that exists, by path and content. Any edit, new file or
 * deletion changes it; files git ignores do not.
 */
export function treeFingerprint() {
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

export const currentHead = () => git(["rev-parse", "--verify", "-q", "HEAD"], { allowFail: true })?.trim() || null;

/** True when `ancestor` is `descendant` or one of its ancestors. */
export const isAncestor = (ancestor, descendant) =>
  git(["merge-base", "--is-ancestor", ancestor, descendant], { allowFail: true }) !== null;

/**
 * True when `to` holds a mode the byte fingerprint cannot vouch for: a kept file
 * whose mode changed (exec bit, file or link), an added file that is not a plain
 * 100644 file, any submodule entry (the fingerprint does not see its commit),
 * or git cannot tell. Deletions are left to the fingerprint.
 */
export function modeChanged(from, to) {
  // --ignore-submodules=none: a repo or user setting must not hide a moved submodule.
  const raw = git(["diff", "--raw", "--no-renames", "--ignore-submodules=none", from, to], { allowFail: true });
  if (raw === null) return true;
  return raw.split("\n").some((line) => {
    if (!line.startsWith(":")) return false;
    const [src, dst] = line.slice(1).split(" ");
    if (src === "160000" || dst === "160000") return true;
    if (dst === "000000") return false;
    return src === "000000" ? dst !== "100644" : src !== dst;
  });
}

/** True when nothing is staged, modified or untracked (ignored files do not count). */
export const workingTreeClean = () =>
  git(["status", "--porcelain", "--untracked-files=all", "--ignore-submodules=none"], { allowFail: true }) === "";

export const scopeKey = (scope) => ({ mode: scope.mode, base: scope.base, since: scope.since, path: scope.path });

/**
 * Runs everything from the repository root, so the packs and the commands see the
 * same project from any subdirectory; `--scope` and `--file` stay relative to where
 * the person called it.
 */
export function moveToRoot(flags) {
  const top = git(["rev-parse", "--show-toplevel"], { allowFail: true });
  if (top === null) return;
  const root = fs.realpathSync(top.trim());
  const here = fs.realpathSync(process.cwd());
  if (typeof flags.file === "string") flags.file = path.resolve(here, flags.file);
  if (typeof flags.scope === "string") {
    const scoped = path.relative(root, path.resolve(here, flags.scope)).replace(/\\/g, "/") || ".";
    if (scoped === ".." || scoped.startsWith("../") || path.isAbsolute(scoped)) {
      throw new ScopeError(`--scope ${flags.scope} is outside the repository`);
    }
    flags.scope = scoped === "." ? true : scoped;
  }
  process.chdir(root);
}
