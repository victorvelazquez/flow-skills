#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { addedSecrets, isBinary } from "./lib/secret-scan.mjs";
import { branchTotal } from "./lib/diff-size.mjs";
import { incompleteFichas, ROADMAP_PATH } from "./lib/task-ficha-gate.mjs";
import {
  compareFindings,
  loadLimits,
  scanSmells,
  smellDraft,
  smellsCover,
} from "./lib/smell-rules.mjs";

const PROTECTED_BRANCHES = new Set([
  "main",
  "master",
  "dev",
  "develop",
  "development",
]);
const PREPARE_SCHEMA = "flow-commit/prepare-v3";
const AUTHOR_INPUT_SCHEMA = "flow-commit/author-intent-v1";
const INTENT_SCHEMA = "flow-commit/intent-v3";
const RESULT_SCHEMA = "flow-commit/result-v3";
const TITLE = /^[a-z][a-z0-9-]*\([a-z0-9][a-z0-9._/-]*\)!?: [^\r\n]+$/;
const HANDLE =
  /^(p3|a3|s3)\.([a-f0-9]{64})\.([a-f0-9]{64})(?:\.([a-f0-9]{64}))?(?:\.([a-f0-9]{64}))?$/;
const LEGACY_HANDLE = /^[a-f0-9]{64}\.[a-f0-9]{64}(?:\.[a-f0-9]{64})?$/;
const STORE_PREFIX = "flow-commit-";
const LOCK_PREFIX = "flow-commit-lock-";
const TTL_MS = 30 * 60 * 1000;
const SECRET_HINT =
  "Remove each secret from the file, or stop tracking the file, then run /flow-commit again.";
const MAX_SMELL_WARNINGS = 50;
const MAX_NOT_COVERED_LISTED = 20;
const MAX_IGNORE_REASON_CHARS = 500;
const SMELL_BASE_BYTES = 64 * 1024 * 1024;
const SMELL_HINT =
  "Remove each debugger statement and handle or rethrow the error in each empty catch, then run /flow-commit again.";
const FICHA_HINT =
  "Complete each listed ficha with ## Qué es, ## Decisiones, ## Cuidados, ## Plan propuesto and ## Abierto (each open item with its recommendation, or «nada»), then run /flow-commit again.";
const ENV_WARNING = {
  code: "env-not-ignored",
  message:
    ".gitignore does not cover .env: add it so local secrets never reach a commit.",
};
// 6000 Base64URL characters leave room for the executable path, handle, and
// flags under Windows' conservative 8191-character command-line boundary.
const MAX_PAYLOAD_B64URL_CHARS = 6000;
const MAX_STORE_BYTES = 16 * 1024 * 1024;
const MAX_UNITS = 100;
const MAX_TITLE_BYTES = 256;
const MAX_BODY_BYTES = 16 * 1024;
const RECOVERABLE_AUTHOR_ERRORS = new Set([
  "invalid-payload",
  "invalid-intent",
  "coverage-mismatch",
  "invalid-branch",
  "protected-branch",
]);

class FlowError extends Error {
  constructor(message, status = "blocked", code = "blocked", hint = null) {
    super(message);
    this.status = status;
    this.code = code;
    if (hint) this.hint = hint;
  }
}

const byteLength = (value) => Buffer.byteLength(value, "utf8");
const digest = (value) =>
  crypto.createHash("sha256").update(value).digest("hex");
const compareText = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
const sorted = (values) => [...new Set(values)].sort(compareText);
const canonical = (value) =>
  JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.entries(item).sort(([left], [right]) =>
            compareText(left, right),
          ),
        )
      : item,
  );
const samePath = (left, right) =>
  process.platform === "win32"
    ? path.normalize(left).toLowerCase() === path.normalize(right).toLowerCase()
    : path.normalize(left) === path.normalize(right);

export function contentFactsFingerprint(facts) {
  return digest(canonical(facts));
}

function git(args, { cwd, env = process.env } = {}) {
  const result = spawnSync("git", args, {
    cwd,
    env,
    encoding: "utf8",
    shell: false,
  });
  return {
    ok: result.status === 0 && !result.error,
    stdout: result.stdout || "",
    stderr: result.stderr || result.error?.message || "",
  };
}

function gitValue(args, label, root) {
  const result = git(args, { cwd: root });
  if (!result.ok || !result.stdout.trim())
    throw new FlowError(
      `Could not resolve ${label}: ${result.stderr || result.stdout}`,
      "blocked",
      "git-inspection-failed",
    );
  return result.stdout.trim();
}

function realExisting(value, label) {
  try {
    return fs.realpathSync.native(path.resolve(value));
  } catch (error) {
    throw new FlowError(
      `Could not canonicalize ${label}: ${error.message}`,
      "blocked",
      "canonical-path-failed",
    );
  }
}

function repositoryContext(cwd = process.cwd()) {
  const found = git(["rev-parse", "--show-toplevel"], { cwd });
  if (!found.ok || !found.stdout.trim())
    throw new FlowError(
      `Could not resolve repository root: ${found.stderr || found.stdout}`,
      "blocked",
      "not-a-repository",
    );
  const root = realExisting(found.stdout.trim(), "repository root");
  const commonValue = gitValue(
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    "Git common directory",
    root,
  );
  const commonDir = realExisting(
    path.isAbsolute(commonValue) ? commonValue : path.join(root, commonValue),
    "Git common directory",
  );
  return { root, commonDir };
}

export function parseNullDelimitedPaths(value) {
  return String(value || "")
    .split("\0")
    .filter(Boolean);
}

export function parsePorcelainStatus(value) {
  const fields = String(value || "").split("\0");
  const records = [];
  for (let index = 0; index < fields.length; index += 1) {
    const field = fields[index];
    if (!field || field.length < 3 || field[2] !== " ") continue;
    const indexStatus = field[0];
    const worktreeStatus = field[1];
    const renamed =
      indexStatus === "R" ||
      indexStatus === "C" ||
      worktreeStatus === "R" ||
      worktreeStatus === "C";
    records.push({
      indexStatus,
      worktreeStatus,
      path: field.slice(3),
      ...(renamed ? { originalPath: fields[++index] || "" } : {}),
    });
  }
  return records;
}

function statusSnapshot(root) {
  const result = git(
    ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
    { cwd: root },
  );
  if (!result.ok)
    throw new FlowError(
      `Could not inspect Git status: ${result.stderr}`,
      "blocked",
      "status-failed",
    );
  const changes = parsePorcelainStatus(result.stdout).sort((left, right) =>
    compareText(left.path, right.path),
  );
  const stagedPaths = sorted(
    changes
      .filter(
        (change) => change.indexStatus !== " " && change.indexStatus !== "?",
      )
      .map((change) => change.path),
  );
  return { changes, stagedPaths };
}

function effectiveChanges(root, status) {
  // Staged entries are blockers, even when their normalized delta is empty.
  if (status.stagedPaths.length) return status.changes;
  const result = git(
    [
      "diff",
      "--name-only",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      "-z",
      "HEAD",
      "--",
    ],
    { cwd: root },
  );
  if (!result.ok)
    throw new FlowError(
      `Could not inspect effective Git diff: ${result.stderr}`,
      "blocked",
      "diff-failed",
    );
  const paths = new Set(parseNullDelimitedPaths(result.stdout));
  return status.changes.filter(
    (change) =>
      change.indexStatus !== " " ||
      change.worktreeStatus !== "M" ||
      paths.has(change.path) ||
      !fs.lstatSync(path.resolve(root, change.path)).isFile(),
  );
}

function operationState(commonDir) {
  const names = [
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
    "BISECT_LOG",
    "BISECT_START",
  ];
  return names.filter((name) => fs.existsSync(path.join(commonDir, name)));
}

function pathFact(root, change, onContentRead) {
  const absolute = path.resolve(root, ...change.path.split("/"));
  if (
    !samePath(path.dirname(absolute), root) &&
    !absolute.startsWith(`${root}${path.sep}`)
  )
    throw new FlowError(
      `Git returned an unsafe repository path: ${change.path}`,
      "blocked",
      "unsafe-git-path",
    );
  let stat;
  try {
    stat = fs.lstatSync(absolute);
  } catch (error) {
    if (error.code === "ENOENT")
      return {
        ...change,
        kind: "deleted",
        bytes: 0,
        mode: null,
        content: null,
      };
    throw error;
  }
  if (stat.isSymbolicLink()) {
    onContentRead?.({ path: change.path, kind: "symlink" });
    const target = fs.readlinkSync(absolute, { encoding: "buffer" });
    return {
      ...change,
      kind: "symlink",
      bytes: target.length,
      mode: "120000",
      content: digest(target),
    };
  }
  if (!stat.isFile())
    throw new FlowError(
      `Changed path is not a regular file or symbolic link: ${change.path}`,
      "blocked",
      "unsupported-path-kind",
    );
  onContentRead?.({ path: change.path, kind: "file" });
  const bytes = fs.readFileSync(absolute);
  return {
    ...change,
    kind: "file",
    bytes: bytes.length,
    mode: stat.mode & 0o111 ? "100755" : "100644",
    content: digest(bytes),
  };
}

function currentState(
  context = repositoryContext(),
  { factPaths = null, onContentRead } = {},
) {
  const branchResult = git(["symbolic-ref", "--quiet", "--short", "HEAD"], {
    cwd: context.root,
  });
  if (!branchResult.ok || !branchResult.stdout.trim())
    throw new FlowError(
      "Detached HEAD blocks Flow Commit.",
      "blocked",
      "detached-head",
    );
  const branch = branchResult.stdout.trim();
  const head = gitValue(["rev-parse", "HEAD^{commit}"], "HEAD", context.root);
  const status = statusSnapshot(context.root);
  const operations = operationState(context.commonDir);
  const selected =
    factPaths === null
      ? status.changes
      : status.changes.filter((change) => factPaths.has(change.path));
  const facts = selected.map((change) =>
    pathFact(context.root, change, onContentRead),
  );
  const authority =
    factPaths === null
      ? {
          repositoryRoot: context.root,
          commonDir: context.commonDir,
          branch,
          head,
          indexEmpty: status.stagedPaths.length === 0,
          operations,
          changes: facts,
        }
      : null;
  return {
    ...context,
    branch,
    head,
    protected: PROTECTED_BRANCHES.has(branch),
    operations,
    changes: effectiveChanges(context.root, status),
    observedChanges: status.changes,
    stagedPaths: status.stagedPaths,
    contentFacts: facts,
    contentFingerprint: contentFactsFingerprint(facts),
    fingerprint: authority ? digest(canonical(authority)) : null,
  };
}

function ensureReady(state, { hint = null } = {}) {
  if (state.operations.length)
    throw new FlowError(
      `Repository operation in progress: ${state.operations.join(", ")}.`,
      "blocked",
      "operation-in-progress",
    );
  if (state.stagedPaths.length)
    throw new FlowError(
      `The index must be empty before prepare: ${state.stagedPaths.join(", ")}.`,
      "blocked",
      "index-not-empty",
      hint,
    );
}

const UNSTAGE_HINT = "/flow-commit --unstage";
const CONFLICT_STATUSES = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

// Explicit, runtime-owned `git reset --mixed`: touches only the index, never
// the working tree. Refused during operations, with unresolved conflicts, or
// while another execution holds the repository lock.
function unstageIndex(context) {
  const lock = repositoryLockPath(context.commonDir);
  if (fs.existsSync(lock))
    throw new FlowError(
      `Repository execution lock exists at ${lock}; refusing to unstage while another execution may be running.`,
      "blocked",
      "repository-locked",
    );
  const before = currentState(context);
  if (before.operations.length)
    throw new FlowError(
      `Repository operation in progress: ${before.operations.join(", ")}.`,
      "blocked",
      "operation-in-progress",
    );
  if (!before.stagedPaths.length) return { state: before, unstaged: [] };
  const conflicts = before.observedChanges.filter((change) =>
    CONFLICT_STATUSES.has(`${change.indexStatus}${change.worktreeStatus}`),
  );
  if (conflicts.length)
    throw new FlowError(
      `Unresolved conflicts block --unstage: ${conflicts.map((change) => change.path).join(", ")}.`,
      "blocked",
      "unmerged-paths",
    );
  const unstaged = sorted([
    ...new Set([...stagedPaths(context.root), ...before.stagedPaths]),
  ]);
  const reset = git(["reset", "-q", "--mixed"], { cwd: context.root });
  if (!reset.ok)
    throw new FlowError(
      `Could not unstage the index: ${reset.stderr || reset.stdout}`,
      "blocked",
      "unstage-failed",
    );
  return { state: currentState(context), unstaged };
}

function tempRoot() {
  return realExisting(os.tmpdir(), "OS temporary root");
}

function exclusiveJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value)}\n`, {
    flag: "wx",
    mode: 0o600,
  });
}

function exclusiveBytes(file, bytes) {
  fs.writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
}

function assertOwned(stat, label) {
  if (
    typeof process.getuid === "function" &&
    typeof stat.uid === "number" &&
    stat.uid !== process.getuid()
  ) {
    throw new FlowError(
      `${label} is not owned by the current user.`,
      "blocked",
      "unsafe-temp-owner",
    );
  }
}

function storePaths(handle, mustExist = true) {
  const match = typeof handle === "string" ? handle.match(HANDLE) : null;
  if (!match) {
    if (typeof handle === "string" && LEGACY_HANDLE.test(handle))
      throw new FlowError(
        "Flow Commit v2 handles are obsolete; prepare again.",
        "blocked",
        "legacy-handle",
      );
    throw new FlowError(
      "Handle is not a valid opaque Flow Commit handle; prepare again.",
      "blocked",
      "invalid-handle",
    );
  }
  const [
    ,
    phase,
    handleId,
    preparedDigest,
    authoredDigest = null,
    sealedDigest = null,
  ] = match;
  if (
    (phase === "p3" && (authoredDigest || sealedDigest)) ||
    (phase === "a3" && (!authoredDigest || sealedDigest)) ||
    (phase === "s3" && (!authoredDigest || !sealedDigest))
  )
    throw new FlowError(
      "Handle phase is inconsistent; prepare again.",
      "blocked",
      "invalid-handle",
    );
  const root = tempRoot();
  const store = path.join(root, `${STORE_PREFIX}${handleId}`);
  if (!mustExist)
    return {
      root,
      store,
      phase,
      handleId,
      preparedDigest,
      authoredDigest,
      sealedDigest,
      prepared: path.join(store, "prepared.json"),
      authored: path.join(store, "authored.json"),
      authorFailure: path.join(store, "author-failure.json"),
      sealed: path.join(store, "sealed.json"),
      claim: path.join(store, "execute.claim"),
    };
  let stat;
  try {
    stat = fs.lstatSync(store);
  } catch (error) {
    if (error.code === "ENOENT")
      throw new FlowError(
        "Handle is missing, consumed, or expired; prepare again.",
        "blocked",
        "handle-unavailable",
      );
    throw error;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new FlowError(
      "Handle store is not a safe directory.",
      "blocked",
      "unsafe-handle-store",
    );
  assertOwned(stat, "Handle store");
  const canonicalStore = fs.realpathSync.native(store);
  if (
    !samePath(path.dirname(canonicalStore), root) ||
    !samePath(canonicalStore, store)
  )
    throw new FlowError(
      "Handle store escaped the OS temporary root.",
      "blocked",
      "unsafe-handle-store",
    );
  return {
    root,
    store,
    phase,
    handleId,
    preparedDigest,
    authoredDigest,
    sealedDigest,
    prepared: path.join(store, "prepared.json"),
    authored: path.join(store, "authored.json"),
    authorFailure: path.join(store, "author-failure.json"),
    sealed: path.join(store, "sealed.json"),
    claim: path.join(store, "execute.claim"),
  };
}

function safeFile(file, maxBytes, allowEmpty = false) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    throw new FlowError(
      `Required handle file is unavailable: ${path.basename(file)}.`,
      "blocked",
      "handle-file-unavailable",
    );
  }
  if (!stat.isFile() || stat.isSymbolicLink())
    throw new FlowError(
      `Handle file is not a regular file: ${path.basename(file)}.`,
      "blocked",
      "unsafe-handle-file",
    );
  assertOwned(stat, "Handle file");
  if ((!allowEmpty && stat.size === 0) || stat.size > maxBytes)
    throw new FlowError(
      `Handle file has an invalid size: ${path.basename(file)}.`,
      "blocked",
      "handle-file-size",
    );
  return fs.readFileSync(file);
}

function readJson(file, maxBytes) {
  const bytes = safeFile(file, maxBytes);
  try {
    return { value: JSON.parse(bytes.toString("utf8")), bytes };
  } catch (error) {
    throw new FlowError(
      `${path.basename(file)} is invalid JSON: ${error.message}`,
      "blocked",
      "invalid-json",
    );
  }
}

function exactObject(value, required, label, optional = []) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new FlowError(
      `${label} must be an object.`,
      "blocked",
      "invalid-intent",
    );
  const extras = Object.keys(value).filter(
    (key) => !required.includes(key) && !optional.includes(key),
  );
  const missing = required.filter((key) => !Object.hasOwn(value, key));
  if (extras.length || missing.length)
    throw new FlowError(
      `${label} has invalid properties (missing: ${missing.join(", ") || "none"}; extra: ${extras.join(", ") || "none"}).`,
      "blocked",
      "invalid-intent",
    );
}

function preparedError(message, code = "prepared-tamper") {
  throw new FlowError(message, "blocked", code);
}

function exactPreparedObject(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    preparedError(`${label} must be an object.`);
  const actual = Object.keys(value).sort(compareText);
  const expected = [...allowed].sort(compareText);
  if (
    actual.length !== expected.length ||
    actual.some((key, index) => key !== expected[index])
  )
    preparedError(`${label} has unsupported or missing properties.`);
}

function changeFromFact(fact) {
  const { kind, bytes, mode, content, ...change } = fact;
  return change;
}

function validatePreparedChange(change, label) {
  const keys = Object.hasOwn(change || {}, "originalPath")
    ? ["indexStatus", "worktreeStatus", "path", "originalPath"]
    : ["indexStatus", "worktreeStatus", "path"];
  exactPreparedObject(change, keys, label);
  if (
    typeof change.indexStatus !== "string" ||
    change.indexStatus.length !== 1 ||
    typeof change.worktreeStatus !== "string" ||
    change.worktreeStatus.length !== 1
  )
    preparedError(`${label} has invalid status fields.`);
  validatePath(change.path);
  if (change.originalPath !== undefined) validatePath(change.originalPath);
  return change;
}

function validatePreparedFact(fact, label) {
  const keys = Object.hasOwn(fact || {}, "originalPath")
    ? [
        "indexStatus",
        "worktreeStatus",
        "path",
        "originalPath",
        "kind",
        "bytes",
        "mode",
        "content",
      ]
    : [
        "indexStatus",
        "worktreeStatus",
        "path",
        "kind",
        "bytes",
        "mode",
        "content",
      ];
  exactPreparedObject(fact, keys, label);
  validatePreparedChange(changeFromFact(fact), label);
  if (
    !Number.isSafeInteger(fact.bytes) ||
    fact.bytes < 0 ||
    !["file", "symlink", "deleted"].includes(fact.kind)
  )
    preparedError(`${label} has invalid content metadata.`);
  if (fact.kind === "deleted") {
    if (fact.bytes !== 0 || fact.mode !== null || fact.content !== null)
      preparedError(`${label} has inconsistent deletion metadata.`);
  } else if (
    !/^[a-f0-9]{64}$/.test(fact.content) ||
    (fact.kind === "file"
      ? !["100644", "100755"].includes(fact.mode)
      : fact.mode !== "120000")
  )
    preparedError(`${label} has inconsistent file metadata.`);
  return fact;
}

function loadPrepared(paths, now = Date.now()) {
  const bytes = safeFile(paths.prepared, MAX_STORE_BYTES);
  if (digest(bytes) !== paths.preparedDigest)
    preparedError(
      "Prepared authority bytes do not match the immutable handle digest.",
    );
  let document;
  try {
    document = JSON.parse(bytes.toString("utf8"));
  } catch (error) {
    preparedError(`prepared.json is invalid JSON: ${error.message}`);
  }
  exactPreparedObject(
    document,
    [
      "schema",
      "handleId",
      "createdAt",
      "expiresAt",
      "root",
      "commonDir",
      "branch",
      "head",
      "protected",
      "fingerprint",
      "changes",
      "contentFacts",
      "smells",
    ],
    "prepared authority",
  );
  if (!Array.isArray(document.smells))
    preparedError("Prepared code smells are invalid.");
  for (const [index, smell] of document.smells.entries()) {
    exactPreparedObject(smell, ["path", "line", "rule"], `prepared smell ${index + 1}`);
    validatePath(smell.path);
    if (!Number.isSafeInteger(smell.line) || smell.line < 1 || typeof smell.rule !== "string" || !smell.rule)
      preparedError(`prepared smell ${index + 1} is invalid.`);
  }
  if (
    document.schema !== PREPARE_SCHEMA ||
    document.handleId !== paths.handleId
  )
    preparedError("Prepared authority schema or handle identity is invalid.");
  if (
    !Number.isFinite(document.createdAt) ||
    !Number.isFinite(document.expiresAt) ||
    document.expiresAt <= document.createdAt ||
    document.expiresAt - document.createdAt > TTL_MS
  )
    preparedError("Prepared authority timestamps are invalid.");
  if (document.expiresAt <= now)
    preparedError("Handle expired; prepare again.", "handle-expired");
  if (
    typeof document.root !== "string" ||
    typeof document.commonDir !== "string" ||
    !path.isAbsolute(document.root) ||
    !path.isAbsolute(document.commonDir)
  )
    preparedError("Prepared repository paths are invalid.");
  const canonicalRoot = realExisting(document.root, "prepared repository root");
  const canonicalCommonDir = realExisting(
    document.commonDir,
    "prepared Git common directory",
  );
  if (
    document.root !== canonicalRoot ||
    document.commonDir !== canonicalCommonDir
  )
    preparedError("Prepared repository paths are not canonical.");
  if (
    typeof document.branch !== "string" ||
    !document.branch ||
    !/^[a-f0-9]{40,64}$/.test(document.head) ||
    document.protected !== PROTECTED_BRANCHES.has(document.branch) ||
    !/^[a-f0-9]{64}$/.test(document.fingerprint)
  )
    preparedError("Prepared repository identity is inconsistent.");
  if (!Array.isArray(document.changes) || !Array.isArray(document.contentFacts))
    preparedError("Prepared change facts are invalid.");
  document.changes.forEach((change, index) =>
    validatePreparedChange(change, `prepared change ${index + 1}`),
  );
  document.contentFacts.forEach((fact, index) =>
    validatePreparedFact(fact, `prepared content fact ${index + 1}`),
  );
  if (
    new Set(document.changes.map((change) => change.path)).size !==
      document.changes.length ||
    new Set(document.contentFacts.map((fact) => fact.path)).size !==
      document.contentFacts.length ||
    canonical(
      document.contentFacts
        .filter((fact) =>
          document.changes.some((change) => change.path === fact.path),
        )
        .map(changeFromFact),
    ) !== canonical(document.changes) ||
    document.contentFacts.some(
      (fact) =>
        !document.changes.some((change) => change.path === fact.path) &&
        (fact.indexStatus !== " " ||
          fact.worktreeStatus !== "M" ||
          fact.kind !== "file"),
    )
  )
    preparedError("Prepared change and content facts are inconsistent.");
  const authority = {
    repositoryRoot: document.root,
    commonDir: document.commonDir,
    branch: document.branch,
    head: document.head,
    indexEmpty: true,
    operations: [],
    changes: document.contentFacts,
  };
  if (digest(canonical(authority)) !== document.fingerprint)
    preparedError("Prepared fingerprint is internally inconsistent.");
  return document;
}

function validatePath(value) {
  if (
    typeof value !== "string" ||
    !value ||
    value.includes("\0") ||
    path.posix.isAbsolute(value) ||
    /^[A-Za-z]:[\\/]/.test(value)
  ) {
    throw new FlowError(
      "Unit paths must be non-empty repository-relative literal paths.",
      "blocked",
      "invalid-intent",
    );
  }
  if (value.split("/").some((part) => !part || part === "." || part === ".."))
    throw new FlowError(
      `Unsafe unit path: ${value}.`,
      "blocked",
      "invalid-intent",
    );
  return value;
}

function validateBranch(branch, state) {
  if (!branch || typeof branch !== "object" || Array.isArray(branch))
    throw new FlowError(
      "Intent must include a branch action.",
      "blocked",
      "invalid-intent",
    );
  if (branch.action === "keep") {
    exactObject(branch, ["action"], "branch");
    if (state.protected)
      throw new FlowError(
        `Protected branch '${state.branch}' requires branch creation.`,
        "blocked",
        "protected-branch",
      );
    return { action: "keep" };
  }
  exactObject(branch, ["action", "name"], "branch");
  if (
    branch.action !== "create" ||
    typeof branch.name !== "string" ||
    !branch.name
  )
    throw new FlowError(
      "Branch action must be keep or create with a name.",
      "blocked",
      "invalid-intent",
    );
  const checked = git(["check-ref-format", "--branch", branch.name], {
    cwd: state.root,
  });
  if (!checked.ok || checked.stdout.trim() !== branch.name)
    throw new FlowError(
      `Invalid branch name: ${branch.name}.`,
      "blocked",
      "invalid-branch",
    );
  if (
    git(["show-ref", "--verify", "--quiet", `refs/heads/${branch.name}`], {
      cwd: state.root,
    }).ok
  )
    throw new FlowError(
      `Branch '${branch.name}' already exists; choose deliberately and prepare again.`,
      "blocked",
      "branch-collision",
    );
  return { action: "create", name: branch.name };
}

// Each ignore names one code-smell warning of this prepare; it is sealed and
// reported, never persisted.
function validateSmellIgnores(entries, smells) {
  if (!Array.isArray(entries) || entries.length === 0)
    throw new FlowError(
      "smellIgnores must be a non-empty list.",
      "blocked",
      "invalid-intent",
    );
  const seen = new Set();
  return entries.map((entry, index) => {
    const label = `smellIgnores entry ${index + 1}`;
    exactObject(entry, ["path", "line", "rule", "reason"], label);
    const { path: file, line, rule, reason } = entry;
    const key = canonical([file, line, rule]);
    if (
      typeof reason !== "string" ||
      !reason.trim() ||
      [...reason].length > MAX_IGNORE_REASON_CHARS ||
      /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(reason) ||
      seen.has(key) ||
      !smells.some(
        (smell) => smell.path === file && smell.line === line && smell.rule === rule,
      )
    )
      throw new FlowError(
        `${label} must match a code-smell warning of this prepare, once, with a one-line reason.`,
        "blocked",
        "invalid-intent",
      );
    seen.add(key);
    return { path: file, line, rule, reason };
  });
}

function validateAuthorInput(document, state) {
  exactObject(document, ["schema", "units"], "author intent", [
    "branchName",
    "smellIgnores",
  ]);
  if (document.schema !== AUTHOR_INPUT_SCHEMA)
    throw new FlowError(
      `Author intent schema must be ${AUTHOR_INPUT_SCHEMA}.`,
      "blocked",
      "invalid-intent",
    );
  if (state.protected !== Object.hasOwn(document, "branchName"))
    throw new FlowError(
      state.protected
        ? "Protected preparation requires branchName."
        : "branchName is allowed only when preparation requires branch creation.",
      "blocked",
      state.protected ? "protected-branch" : "invalid-intent",
    );
  if (
    !Array.isArray(document.units) ||
    document.units.length === 0 ||
    document.units.length > MAX_UNITS
  )
    throw new FlowError(
      `Intent must contain 1-${MAX_UNITS} ordered units.`,
      "blocked",
      "invalid-intent",
    );
  const units = document.units.map((unit, index) => {
    exactObject(unit, ["ordinals", "title"], `unit ${index + 1}`, ["body"]);
    if (!Array.isArray(unit.ordinals) || unit.ordinals.length === 0)
      throw new FlowError(
        `Unit ${index + 1} must include ordinals.`,
        "blocked",
        "invalid-intent",
      );
    const ordinals = unit.ordinals.map((ordinal) => {
      if (
        !Number.isSafeInteger(ordinal) ||
        ordinal < 0 ||
        ordinal >= state.changes.length
      )
        throw new FlowError(
          `Unit ${index + 1} has an out-of-range ordinal.`,
          "blocked",
          "coverage-mismatch",
        );
      return ordinal;
    });
    if (new Set(ordinals).size !== ordinals.length)
      throw new FlowError(
        `Unit ${index + 1} repeats an ordinal.`,
        "blocked",
        "coverage-mismatch",
      );
    if (
      typeof unit.title !== "string" ||
      byteLength(unit.title) > MAX_TITLE_BYTES ||
      !TITLE.test(unit.title)
    )
      throw new FlowError(
        `Unit ${index + 1} title must use type(scope): outcome or type(scope)!: outcome.`,
        "blocked",
        "invalid-intent",
      );
    if (
      unit.body !== undefined &&
      (typeof unit.body !== "string" ||
        !unit.body ||
        unit.body.includes("\0") ||
        byteLength(unit.body) > MAX_BODY_BYTES)
    )
      throw new FlowError(
        `Unit ${index + 1} body is invalid or exceeds ${MAX_BODY_BYTES} bytes.`,
        "blocked",
        "invalid-intent",
      );
    return {
      ordinals,
      title: unit.title,
      ...(unit.body === undefined ? {} : { body: unit.body }),
    };
  });
  const supplied = units.flatMap((unit) => unit.ordinals);
  if (
    new Set(supplied).size !== supplied.length ||
    supplied.length !== state.changes.length ||
    supplied.some(
      (ordinal, index) => [...supplied].sort((a, b) => a - b)[index] !== index,
    )
  )
    throw new FlowError(
      "Unit ordinals must cover every prepared change exactly once.",
      "blocked",
      "coverage-mismatch",
    );
  const smellIgnores = Object.hasOwn(document, "smellIgnores")
    ? { smellIgnores: validateSmellIgnores(document.smellIgnores, state.smells) }
    : {};
  const branch = state.protected
    ? validateBranch({ action: "create", name: document.branchName }, state)
    : validateBranch({ action: "keep" }, state);
  return {
    schema: INTENT_SCHEMA,
    branch,
    units: units.map(({ ordinals, ...unit }) => ({
      paths: sorted(ordinals.map((ordinal) => state.changes[ordinal].path)),
      ...unit,
    })),
    ...smellIgnores,
  };
}

function decodeAuthorPayload(token) {
  if (
    typeof token !== "string" ||
    !token ||
    token.length > MAX_PAYLOAD_B64URL_CHARS ||
    !/^[A-Za-z0-9_-]+$/.test(token)
  )
    throw new FlowError(
      `Author payload must be unpadded Base64URL and at most ${MAX_PAYLOAD_B64URL_CHARS} characters.`,
      "blocked",
      "invalid-payload",
    );
  let bytes;
  try {
    bytes = Buffer.from(token, "base64url");
  } catch {
    throw new FlowError(
      "Author payload is not valid Base64URL.",
      "blocked",
      "invalid-payload",
    );
  }
  if (bytes.toString("base64url") !== token)
    throw new FlowError(
      "Author payload is not canonical Base64URL.",
      "blocked",
      "invalid-payload",
    );
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new FlowError(
      "Author payload is not valid UTF-8.",
      "blocked",
      "invalid-payload",
    );
  }
  let document;
  try {
    document = JSON.parse(text);
  } catch {
    throw new FlowError(
      "Author payload is not valid JSON.",
      "blocked",
      "invalid-payload",
    );
  }
  if (canonical(document) !== text)
    throw new FlowError(
      "Author payload JSON is not canonical.",
      "blocked",
      "invalid-payload",
    );
  return document;
}

function encodeAuthorPayload(document) {
  const token = Buffer.from(canonical(document), "utf8").toString("base64url");
  if (token.length > MAX_PAYLOAD_B64URL_CHARS)
    throw new FlowError(
      `Canonical author payload exceeds the ${MAX_PAYLOAD_B64URL_CHARS}-character cross-platform limit.`,
      "blocked",
      "invalid-payload",
    );
  return token;
}

export function prepareRepository({
  cwd = process.cwd(),
  now = Date.now(),
  ttlMs = TTL_MS,
  unstage = false,
} = {}) {
  if (!Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > TTL_MS)
    throw new FlowError(
      `Preparation TTL must be between 1 and ${TTL_MS} milliseconds.`,
      "blocked",
      "invalid-ttl",
    );
  const context = repositoryContext(cwd);
  let state;
  let unstaged = null;
  if (unstage) ({ state, unstaged } = unstageIndex(context));
  else state = currentState(context);
  ensureReady(state, { hint: UNSTAGE_HINT });
  ensureNoSecrets(state);
  ensureReadyTasks(state);
  const smells = state.changes.length ? smellWarnings(state) : [];
  const unstagedField = unstaged ? { unstaged } : {};
  const warnings = [...envWarnings(state.root), ...smells];
  const warningsField = warnings.length ? { warnings } : {};
  // Informative only: /flow-pr is the one that warns and blocks on size.
  const total = branchTotal(state.root);
  const totalField = total ? { branchTotal: total } : {};
  if (state.changes.length === 0)
    return {
      schema: PREPARE_SCHEMA,
      status: "noop",
      branch: state.branch,
      head: state.head.slice(0, 12),
      protected: state.protected,
      changes: [],
      ...unstagedField,
      ...warningsField,
      ...totalField,
    };
  const handleId = crypto.randomBytes(32).toString("hex");
  const prepared = {
    schema: PREPARE_SCHEMA,
    handleId,
    createdAt: now,
    expiresAt: now + ttlMs,
    root: state.root,
    commonDir: state.commonDir,
    branch: state.branch,
    head: state.head,
    protected: state.protected,
    fingerprint: state.fingerprint,
    changes: state.changes,
    contentFacts: state.contentFacts,
    smells: smells
      .filter((warning) => warning.code === "code-smell")
      .map(({ path: file, line, rule }) => ({ path: file, line, rule })),
  };
  const preparedBytes = Buffer.from(`${JSON.stringify(prepared)}\n`);
  const handle = `p3.${handleId}.${digest(preparedBytes)}`;
  const paths = storePaths(handle, false);
  fs.mkdirSync(paths.store, { mode: 0o700 });
  try {
    exclusiveBytes(paths.prepared, preparedBytes);
  } catch (error) {
    fs.rmSync(paths.store, { recursive: true, force: true });
    throw error;
  }
  return {
    schema: PREPARE_SCHEMA,
    status: "ready",
    branch: state.branch,
    head: state.head.slice(0, 12),
    protected: state.protected,
    changes: state.changes,
    handle,
    ...unstagedField,
    ...warningsField,
    ...totalField,
  };
}

// Seal and execute re-check these same content digests, so scanning the
// prepared bytes covers exactly what can be committed.
function ensureNoSecrets(state) {
  const locations = [];
  for (const fact of state.contentFacts) {
    if (fact.kind !== "file") continue;
    const bytes = fs.readFileSync(path.resolve(state.root, ...fact.path.split("/")));
    if (digest(bytes) !== fact.content)
      throw new FlowError(
        `Changed file was modified during preparation: ${fact.path}`,
        "blocked",
        "content-drift",
      );
    if (isBinary(bytes)) continue;
    const base = git(["show", `HEAD:${fact.originalPath || fact.path}`], {
      cwd: state.root,
    });
    for (const { rule, line } of addedSecrets(
      bytes.toString("utf8"),
      base.ok ? base.stdout : "",
      fact.path,
    ))
      locations.push(`${fact.path}:${line} (${rule})`);
  }
  if (locations.length)
    throw new FlowError(
      `Secrets detected in the prepared changes (values are not shown): ${locations.join(", ")}.`,
      "blocked",
      "secret-detected",
      SECRET_HINT,
    );
}

// FS64: a Pendiente row the change adds or modifies needs a complete ficha. ensureNoSecrets already
// checked that the prepared roadmap bytes match their digest.
function ensureReadyTasks(state) {
  const fact = state.contentFacts.find((item) => item.path === ROADMAP_PATH && item.kind === "file");
  if (!fact) return;
  const next = fs.readFileSync(path.resolve(state.root, ...ROADMAP_PATH.split("/")), "utf8");
  const base = git(["show", `HEAD:${fact.originalPath || fact.path}`], { cwd: state.root });
  const problems = incompleteFichas(state.root, next, base.ok ? base.stdout : "");
  if (problems.length)
    throw new FlowError(
      `Pending roadmap rows with an incomplete ficha: ${problems.join(", ")}.`,
      "blocked",
      "task-ficha-incomplete",
      FICHA_HINT,
    );
}

// Code smells on the lines the change adds, by the /flow-refactor rules.
// Errors block; warnings carry a Flow Debt draft and never block.
function smellWarnings(state) {
  let limits;
  try {
    limits = loadLimits(state.root);
  } catch (error) {
    throw new FlowError(error.message, "blocked", "refactor-config-invalid");
  }
  const headBlob = (file) => {
    const result = spawnSync("git", ["show", `HEAD:${file}`], {
      cwd: state.root,
      encoding: "utf8",
      maxBuffer: SMELL_BASE_BYTES,
      shell: false,
    });
    return result.status === 0 && !result.error ? result.stdout : null;
  };
  // With an empty index Git sees a move as a deletion plus a new file, so a
  // file with no HEAD blob is compared against the deleted files' content.
  const moved = state.contentFacts
    .filter((fact) => fact.kind === "deleted")
    .map((fact) => headBlob(fact.path))
    .filter((text) => text !== null);
  const findings = [];
  const notCovered = [];
  for (const fact of state.contentFacts) {
    if (fact.kind !== "file") continue;
    const bytes = fs.readFileSync(path.resolve(state.root, ...fact.path.split("/")));
    if (isBinary(bytes)) continue;
    if (!smellsCover(fact.path)) notCovered.push(fact.path);
    const base = headBlob(fact.originalPath || fact.path) ?? (moved.length ? moved.join("\n") : null);
    findings.push(
      ...scanSmells({ path: fact.path, text: bytes.toString("utf8"), base, limits }),
    );
  }
  findings.sort(compareFindings);
  const blocking = findings.filter((finding) => finding.severity === "error");
  if (blocking.length)
    throw new FlowError(
      `Blocking code smells in the prepared changes: ${blocking
        .map((finding) => `${finding.path}:${finding.line} (${finding.rule})`)
        .join(", ")}.`,
      "blocked",
      "code-smell-blocked",
      SMELL_HINT,
    );
  const listed = findings.slice(0, MAX_SMELL_WARNINGS).map((finding) => ({
    code: "code-smell",
    message: `${finding.path}:${finding.line} (${finding.rule}): ${finding.summary}`,
    rule: finding.rule,
    path: finding.path,
    line: finding.line,
    draft: smellDraft(finding),
  }));
  const hidden = findings.length - listed.length;
  if (hidden > 0)
    listed.push({
      code: "code-smell-truncated",
      message: `${hidden} more code smells are not listed: run /flow-refactor for the full report.`,
    });
  if (notCovered.length) listed.push(notCoveredWarning(notCovered.sort()));
  return listed;
}

// FS36: a file the rules do not know is reported as not covered, never as clean.
function notCoveredWarning(paths) {
  const shown = paths.slice(0, MAX_NOT_COVERED_LISTED).join(", ");
  const more = paths.length > MAX_NOT_COVERED_LISTED ? ` and ${paths.length - MAX_NOT_COVERED_LISTED} more` : "";
  return {
    code: "smells-not-covered",
    message: `The code-smell rules do not cover ${paths.length} file${paths.length === 1 ? "" : "s"} (no cubierto): ${shown}${more}.`,
  };
}

function envWarnings(root) {
  const result = spawnSync("git", ["check-ignore", "-q", "--no-index", ".env"], {
    cwd: root,
    shell: false,
  });
  return result.status === 1 ? [ENV_WARNING] : [];
}

function authorState(prepared) {
  return {
    root: prepared.root,
    branch: prepared.branch,
    protected: prepared.protected,
    changes: prepared.changes,
    smells: prepared.smells,
  };
}

function ignoredSmellsField(intent) {
  return intent.smellIgnores ? { ignoredSmells: intent.smellIgnores } : {};
}

export function encodeAuthorIntent(
  handle,
  document,
  { now = Date.now() } = {},
) {
  const paths = storePaths(handle);
  if (paths.phase !== "p3")
    throw new FlowError(
      "Payload construction requires a fresh prepare handle; prepare again.",
      "blocked",
      "invalid-handle",
    );
  const prepared = loadPrepared(paths, now);
  validateAuthorInput(document, authorState(prepared));
  return {
    schema: AUTHOR_INPUT_SCHEMA,
    status: "encoded",
    payloadB64url: encodeAuthorPayload(document),
    maxPayloadB64urlChars: MAX_PAYLOAD_B64URL_CHARS,
  };
}

export function authorIntent(handle, payloadB64url, { now = Date.now() } = {}) {
  const paths = storePaths(handle);
  let preparedAccepted = false;
  try {
    if (paths.phase !== "p3")
      throw new FlowError(
        "Authoring requires a fresh prepare handle; prepare again.",
        "blocked",
        "invalid-handle",
      );
    const prepared = loadPrepared(paths, now);
    preparedAccepted = true;
    const input = decodeAuthorPayload(payloadB64url);
    const intent = validateAuthorInput(input, authorState(prepared));
    const authored = {
      schema: "flow-commit/authored-v3",
      preparedHandle: handle,
      payloadDigest: digest(payloadB64url),
      intent,
    };
    const authoredBytes = Buffer.from(canonical(authored), "utf8");
    const authoredDigest = digest(authoredBytes);
    if (fs.existsSync(paths.authored)) {
      const existingBytes = safeFile(paths.authored, MAX_STORE_BYTES);
      if (
        digest(existingBytes) === authoredDigest &&
        existingBytes.equals(authoredBytes)
      )
        return {
          schema: PREPARE_SCHEMA,
          status: "authored",
          authoredHandle: `a3.${paths.handleId}.${paths.preparedDigest}.${authoredDigest}`,
          replayed: true,
        };
      throw new FlowError(
        "Prepared authority already has a different authored intent; prepare again.",
        "blocked",
        "author-exclusive",
      );
    }
    exclusiveBytes(paths.authored, authoredBytes);
    fs.rmSync(paths.authorFailure, { force: true });
    return {
      schema: PREPARE_SCHEMA,
      status: "authored",
      authoredHandle: `a3.${paths.handleId}.${paths.preparedDigest}.${authoredDigest}`,
      replayed: false,
    };
  } catch (error) {
    if (!preparedAccepted || !RECOVERABLE_AUTHOR_ERRORS.has(error.code))
      fs.rmSync(paths.store, { recursive: true, force: true });
    else if (fs.existsSync(paths.authorFailure))
      fs.rmSync(paths.store, { recursive: true, force: true });
    else
      exclusiveJson(paths.authorFailure, {
        schema: "flow-commit/author-failure-v1",
        code: error.code,
        failedAt: now,
      });
    throw error;
  }
}

export function sealHandle(handle, { now = Date.now() } = {}) {
  const paths = storePaths(handle);
  try {
    if (paths.phase !== "a3")
      throw new FlowError(
        "Seal requires an authored handle; prepare again.",
        "blocked",
        "invalid-handle",
      );
    const prepared = loadPrepared(paths, now);
    if (fs.existsSync(paths.sealed))
      throw new FlowError(
        "Handle is already sealed; use its existing execution summary or prepare again.",
        "blocked",
        "handle-sealed",
      );
    const authoredBytes = safeFile(paths.authored, MAX_STORE_BYTES);
    if (digest(authoredBytes) !== paths.authoredDigest)
      throw new FlowError(
        "Authored intent integrity failed; prepare again.",
        "blocked",
        "authored-tamper",
      );
    let authored;
    try {
      authored = JSON.parse(authoredBytes.toString("utf8"));
    } catch {
      throw new FlowError(
        "Authored intent integrity failed; prepare again.",
        "blocked",
        "authored-tamper",
      );
    }
    const preparedHandle = `p3.${paths.handleId}.${paths.preparedDigest}`;
    if (
      authored.schema !== "flow-commit/authored-v3" ||
      authored.preparedHandle !== preparedHandle ||
      canonical(authored) !== authoredBytes.toString("utf8")
    )
      throw new FlowError(
        "Authored intent integrity failed; prepare again.",
        "blocked",
        "authored-tamper",
      );
    const context = repositoryContext(prepared.root);
    if (
      !samePath(context.root, prepared.root) ||
      !samePath(context.commonDir, prepared.commonDir)
    )
      throw new FlowError(
        "Repository identity drifted; prepare again.",
        "drift",
        "repository-drift",
      );
    const state = currentState(context);
    ensureReady(state);
    if (state.fingerprint !== prepared.fingerprint)
      throw new FlowError(
        "Prepared content drifted; prepare and draft again.",
        "drift",
        "content-drift",
      );
    const intent = authored.intent;
    validateAuthorInput(
      decodeAuthorPayload(
        Buffer.from(
          canonical({
            schema: AUTHOR_INPUT_SCHEMA,
            ...(intent.branch.action === "create"
              ? { branchName: intent.branch.name }
              : {}),
            units: intent.units.map((unit) => ({
              ordinals: unit.paths.map((file) =>
                prepared.changes.findIndex((change) => change.path === file),
              ),
              title: unit.title,
              ...(unit.body === undefined ? {} : { body: unit.body }),
            })),
            ...(intent.smellIgnores ? { smellIgnores: intent.smellIgnores } : {}),
          }),
          "utf8",
        ).toString("base64url"),
      ),
      { ...state, smells: prepared.smells },
    );
    const request = {
      schema: "flow-commit/request-v3",
      authoredHandle: handle,
      preparedFingerprint: prepared.fingerprint,
      preparedContentFacts: prepared.contentFacts,
      root: prepared.root,
      commonDir: prepared.commonDir,
      branch: prepared.branch,
      head: prepared.head,
      intent,
    };
    const requestDigest = digest(canonical(request));
    exclusiveJson(paths.sealed, {
      schema: "flow-commit/sealed-v3",
      request,
      requestDigest,
    });
    return {
      schema: PREPARE_SCHEMA,
      status: "sealed",
      repository: {
        name: path.basename(state.root),
        branch: state.branch,
        head: state.head.slice(0, 12),
      },
      branch: intent.branch,
      units: intent.units.map((unit) => ({
        title: unit.title,
        paths: unit.paths,
        body:
          unit.body === undefined
            ? { present: false, bytes: 0 }
            : { present: true, bytes: byteLength(unit.body) },
      })),
      counts: { commits: intent.units.length, files: state.changes.length },
      ...ignoredSmellsField(intent),
      digest: requestDigest.slice(0, 12),
      executeHandle: `s3.${paths.handleId}.${paths.preparedDigest}.${paths.authoredDigest}.${requestDigest}`,
    };
  } catch (error) {
    fs.rmSync(paths.store, { recursive: true, force: true });
    throw error;
  }
}

export function repositoryLockPath(commonDir) {
  return path.join(
    tempRoot(),
    `${LOCK_PREFIX}${digest(process.platform === "win32" ? commonDir.toLowerCase() : commonDir)}`,
  );
}

function acquireRepositoryLock(commonDir, handle) {
  const lock = repositoryLockPath(commonDir);
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code === "EEXIST")
      throw new FlowError(
        `Repository execution lock already exists at ${lock}. If no execution is live, inspect it and remove it manually, then prepare again.`,
        "blocked",
        "repository-locked",
      );
    throw error;
  }
  try {
    exclusiveJson(path.join(lock, "owner.json"), {
      handle,
      pid: process.pid,
      createdAt: Date.now(),
      commonDir,
    });
  } catch (error) {
    fs.rmSync(lock, { recursive: true, force: true });
    throw error;
  }
  return lock;
}

function releaseRepositoryLock(lock, handle) {
  if (!lock) return;
  try {
    const owner = readJson(path.join(lock, "owner.json"), 4096).value;
    if (owner.handle !== handle)
      throw new FlowError(
        "Repository lock ownership changed; lock was retained for manual recovery.",
        "drift",
        "lock-owner-drift",
      );
    fs.rmSync(lock, { recursive: true, force: false });
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function indexBytes(root) {
  const indexPath = gitValue(
    ["rev-parse", "--path-format=absolute", "--git-path", "index"],
    "Git index",
    root,
  );
  return {
    indexPath,
    existed: fs.existsSync(indexPath),
    bytes: fs.existsSync(indexPath)
      ? fs.readFileSync(indexPath)
      : Buffer.alloc(0),
  };
}

function indexDigest(root) {
  const snapshot = indexBytes(root);
  return `${snapshot.existed ? "1" : "0"}:${digest(snapshot.bytes)}`;
}

function indexEntriesDigest(root) {
  const result = git(["ls-files", "--stage", "-z"], { cwd: root });
  if (!result.ok)
    throw new FlowError(
      `Could not inspect index entries: ${result.stderr}`,
      "drift",
      "staged-paths-failed",
    );
  return digest(result.stdout);
}

function sameContentFact(left, right) {
  return (
    left?.kind === right?.kind &&
    left?.bytes === right?.bytes &&
    left?.mode === right?.mode &&
    left?.content === right?.content
  );
}

function indexMatchesSealedContent(root, sealedContentFacts) {
  const paths = stagedPaths(root);
  if (!paths.length) return false;
  const expected = new Map(sealedContentFacts.map((fact) => [fact.path, fact]));
  if (paths.some((path) => !expected.has(path))) return false;
  try {
    const observed = currentState(repositoryContext(root), {
      factPaths: new Set(paths),
    }).contentFacts;
    if (
      observed.length !== paths.length ||
      observed.some((fact) => !sameContentFact(fact, expected.get(fact.path)))
    )
      return false;
    return git(["diff", "--quiet", "--", ...paths], { cwd: root }).ok;
  } catch {
    return false;
  }
}

function restoreIndex(
  root,
  before,
  ownedDigests,
  ownedEntriesDigests,
  sealedContentFacts,
) {
  const observed = indexDigest(root);
  if (
    !ownedDigests.has(observed) &&
    !ownedEntriesDigests.has(indexEntriesDigest(root)) &&
    !indexMatchesSealedContent(root, sealedContentFacts)
  )
    throw new FlowError(
      "Index changed outside the runtime; foreign staging was preserved and automatic restoration was refused.",
      "drift",
      "foreign-index-change",
    );
  if (before.existed) fs.writeFileSync(before.indexPath, before.bytes);
  else fs.rmSync(before.indexPath, { force: true });
}

function stagedPaths(root) {
  const result = git(
    ["diff", "--cached", "--name-only", "--no-renames", "-z", "HEAD", "--"],
    { cwd: root },
  );
  if (!result.ok)
    throw new FlowError(
      `Could not inspect staged paths: ${result.stderr}`,
      "drift",
      "staged-paths-failed",
    );
  return sorted(parseNullDelimitedPaths(result.stdout));
}

function assertEqualPaths(actual, expected, description) {
  if (JSON.stringify(actual) !== JSON.stringify(expected))
    throw new FlowError(
      `${description} (expected: ${expected.join(", ") || "none"}; actual: ${actual.join(", ") || "none"}).`,
      "drift",
      "path-drift",
    );
}

function assertEqualChanges(actual, expected, description) {
  if (canonical(actual) !== canonical(expected))
    throw new FlowError(description, "drift", "status-drift");
}

function gitCommitMessage(root, commit) {
  const result = git(["cat-file", "commit", commit], { cwd: root });
  if (!result.ok)
    throw new FlowError(
      `Could not resolve commit message: ${result.stderr || result.stdout}`,
      "drift",
      "commit-read-failed",
    );
  const separator = result.stdout.indexOf("\n\n");
  if (separator < 0)
    throw new FlowError(
      "Committed object did not contain a message.",
      "drift",
      "commit-message-invalid",
    );
  return result.stdout.slice(separator + 2);
}

function rollbackHead(root, oldHead, createdHead) {
  if (
    gitValue(["rev-parse", "HEAD^{commit}"], "current HEAD", root) !==
    createdHead
  )
    throw new FlowError(
      "Concurrent HEAD change was preserved; runtime commit was not rolled back.",
      "drift",
      "head-cas-rejected",
    );
  const result = git(["update-ref", "HEAD", oldHead, createdHead], {
    cwd: root,
  });
  if (!result.ok)
    throw new FlowError(
      `HEAD CAS rollback was rejected: ${result.stderr}`,
      "drift",
      "head-cas-rejected",
    );
}

function removeBranchProvenance(root, branch) {
  git(["config", "--local", "--unset-all", `branch.${branch}.gh-merge-base`], {
    cwd: root,
  });
}

function rollbackCreatedBranch(root, sourceBranch, createdBranch) {
  removeBranchProvenance(root, createdBranch);
  const switched = git(["switch", sourceBranch], { cwd: root });
  if (!switched.ok)
    throw new FlowError(
      `Created branch rollback could not restore '${sourceBranch}': ${switched.stderr}`,
      "drift",
      "branch-rollback-failed",
    );
  const removed = git(["branch", "-D", createdBranch], { cwd: root });
  if (!removed.ok)
    throw new FlowError(
      `Created branch rollback could not remove '${createdBranch}': ${removed.stderr}`,
      "drift",
      "branch-rollback-failed",
    );
  const stale = git(
    ["config", "--local", "--get-all", `branch.${createdBranch}.gh-merge-base`],
    { cwd: root },
  );
  if (stale.ok && stale.stdout.trim())
    throw new FlowError(
      "Created branch rollback left stale base provenance.",
      "drift",
      "branch-rollback-failed",
    );
}

function recordBranchProvenance(root, branch, sourceBranch) {
  const key = `branch.${branch}.gh-merge-base`;
  const recorded = git(
    ["config", "--local", "--replace-all", key, sourceBranch],
    { cwd: root },
  );
  if (!recorded.ok)
    throw new FlowError(
      `Could not record branch base provenance: ${recorded.stderr}`,
      "blocked",
      "branch-provenance-failed",
    );
  const observed = git(["config", "--local", "--get-all", key], { cwd: root });
  if (!observed.ok || observed.stdout.trim() !== sourceBranch)
    throw new FlowError(
      "Branch base provenance postcondition failed.",
      "drift",
      "branch-provenance-postcondition-failed",
    );
}

function verifyCommit(root, oldHead, createdHead, stagedTree, unit) {
  const parent = gitValue(
    ["rev-parse", `${createdHead}^`],
    "commit parent",
    root,
  );
  const tree = gitValue(
    ["rev-parse", `${createdHead}^{tree}`],
    "commit tree",
    root,
  );
  const paths = git(
    [
      "diff-tree",
      "--no-commit-id",
      "--name-only",
      "--no-renames",
      "-r",
      "-z",
      oldHead,
      createdHead,
    ],
    { cwd: root },
  );
  if (!paths.ok)
    throw new FlowError(
      `Could not inspect committed paths: ${paths.stderr}`,
      "drift",
      "commit-paths-failed",
    );
  const requested =
    unit.body === undefined ? unit.title : `${unit.title}\n\n${unit.body}`;
  const expectedMessage = requested.endsWith("\n")
    ? requested
    : `${requested}\n`;
  if (
    parent !== oldHead ||
    tree !== stagedTree ||
    JSON.stringify(sorted(parseNullDelimitedPaths(paths.stdout))) !==
      JSON.stringify(unit.paths) ||
    gitCommitMessage(root, createdHead) !== expectedMessage
  ) {
    throw new FlowError(
      "Commit parent, tree, paths, or message failed observable postcondition validation.",
      "drift",
      "commit-postcondition-failed",
    );
  }
}

function compactUnit(unit) {
  return { title: unit.title, paths: unit.paths };
}

function effects(branch = "not-attempted", worktree = { state: "unknown" }) {
  return { branch: { state: branch }, worktree };
}

function resultDocument({
  status,
  branch = null,
  branchEffect = "not-attempted",
  completed = [],
  stoppedAt = null,
  notAttempted = [],
  outstandingPaths = [],
  leftovers = [],
  worktree = { state: "unknown" },
  error = null,
  recovery = null,
}) {
  return {
    schema: RESULT_SCHEMA,
    status,
    branch,
    completed,
    stoppedAt,
    notAttempted,
    outstandingPaths,
    counts: {
      completed: completed.length,
      notAttempted: notAttempted.length,
      outstandingPaths: outstandingPaths.length,
      leftovers: leftovers.length,
    },
    leftovers,
    effects: effects(branchEffect, worktree),
    ...(error ? { error } : {}),
    ...(recovery ? { recovery } : {}),
  };
}

function safeObserved(root, factPaths) {
  try {
    const state = currentState(repositoryContext(root), { factPaths });
    return {
      state,
      leftovers: state.observedChanges.map((change) => change.path),
    };
  } catch {
    return { state: null, leftovers: [] };
  }
}

function preUnitResult(request, error) {
  const notAttempted = request.intent.units.map(compactUnit);
  const outstandingPaths = sorted(
    request.intent.units.flatMap((unit) => unit.paths),
  );
  const outstandingPathSet = new Set(outstandingPaths);
  const expectedFacts = request.preparedContentFacts;
  const observed = safeObserved(
    request.root,
    new Set(expectedFacts.map((fact) => fact.path)),
  );
  const expectedChanges = expectedFacts
    .filter((fact) => outstandingPathSet.has(fact.path))
    .map(changeFromFact);
  const worktreeChanged =
    observed.state &&
    canonical(observed.state.changes) === canonical(expectedChanges) &&
    canonical(observed.state.contentFacts) === canonical(expectedFacts)
      ? "unchanged"
      : "changed";
  return resultDocument({
    status: error.status || "failure",
    branch: observed.state?.branch || request.branch,
    notAttempted,
    outstandingPaths,
    leftovers: observed.leftovers,
    worktree: {
      state: worktreeChanged,
      ...(worktreeChanged === "changed" ? { paths: observed.leftovers } : {}),
    },
    error: { code: error.code || "execution-failed", message: error.message },
    recovery:
      "Start a fresh manual invocation and prepare a handle for all outstanding paths.",
  });
}

function executeUnits(
  request,
  initialState,
  { onContentRead, onProvenanceRecorded } = {},
) {
  const units = request.intent.units;
  const authoredPaths = new Set(units.flatMap((unit) => unit.paths));
  const statusOnlyFacts = request.preparedContentFacts.filter(
    (fact) => !authoredPaths.has(fact.path),
  );
  // Read the bound scope directly: Git may refresh these porcelain entries away.
  const observedScope = new Set(
    request.preparedContentFacts.map((fact) => fact.path),
  );
  const finishedPaths = new Set();
  const assertStatusOnlyContent = (observed) => {
    if (
      observed.observedChanges.some((change) => !observedScope.has(change.path))
    )
      throw new FlowError(
        "Unexpected worktree path appeared.",
        "drift",
        "content-drift",
      );
    const reobservedFinishedFacts = request.preparedContentFacts.filter(
      (fact) =>
        finishedPaths.has(fact.path) &&
        observed.observedChanges.some((change) => change.path === fact.path),
    );
    for (const fact of [...statusOnlyFacts, ...reobservedFinishedFacts]) {
      const actual = pathFact(
        request.root,
        changeFromFact(fact),
        onContentRead,
      );
      if (!sameContentFact(actual, fact))
        throw new FlowError(
          "Observed content drifted.",
          "drift",
          "content-drift",
        );
    }
  };
  const completed = [];
  let branchEffect =
    request.intent.branch.action === "keep" ? "kept" : "not-attempted";
  let activeIndex = null;
  let state;
  try {
    state = initialState || currentState(repositoryContext(request.root));
    if (request.intent.branch.action === "create") {
      const created = git(["switch", "-c", request.intent.branch.name], {
        cwd: request.root,
      });
      if (!created.ok)
        throw new FlowError(
          `Requested branch '${request.intent.branch.name}' could not be created: ${created.stderr}`,
          "blocked",
          "branch-create-failed",
        );
      try {
        recordBranchProvenance(
          request.root,
          request.intent.branch.name,
          request.branch,
        );
        onProvenanceRecorded?.();
        state = currentState(
          { root: request.root, commonDir: request.commonDir },
          { factPaths: new Set(), onContentRead },
        );
        if (
          state.head !== request.head ||
          state.branch !== request.intent.branch.name
        )
          throw new FlowError(
            "Branch creation postconditions failed.",
            "drift",
            "branch-postcondition-failed",
          );
      } catch (error) {
        rollbackCreatedBranch(
          request.root,
          request.branch,
          request.intent.branch.name,
        );
        throw error;
      }
      branchEffect = "created";
    }
    let activeHead = state.head;
    const activeBranch = state.branch;
    for (let index = 0; index < units.length; index += 1) {
      activeIndex = index;
      const unit = units[index];
      const remainingPaths = sorted(
        units.slice(index).flatMap((candidate) => candidate.paths),
      );
      if (index > 0 || state.contentFacts.length === 0)
        state = currentState(
          { root: request.root, commonDir: request.commonDir },
          { factPaths: new Set(unit.paths), onContentRead },
        );
      if (
        state.branch !== activeBranch ||
        state.head !== activeHead ||
        state.operations.length ||
        state.stagedPaths.length
      )
        throw new FlowError(
          "Repository identity or index drifted before the next unit.",
          "drift",
          "unit-precondition-drift",
        );
      assertStatusOnlyContent(state);
      const expectedRemainingFacts = request.preparedContentFacts.filter(
        (fact) => remainingPaths.includes(fact.path),
      );
      assertEqualChanges(
        state.changes,
        expectedRemainingFacts.map(changeFromFact),
        "Worktree path/status set drifted before the next unit.",
      );
      const expectedUnitFacts = expectedRemainingFacts.filter((fact) =>
        unit.paths.includes(fact.path),
      );
      const observedUnitFacts = state.contentFacts.filter((fact) =>
        unit.paths.includes(fact.path),
      );
      if (canonical(observedUnitFacts) !== canonical(expectedUnitFacts))
        throw new FlowError(
          "Current unit content drifted before staging.",
          "drift",
          "content-drift",
        );
      const beforeIndex = indexBytes(request.root);
      const ownedIndexDigests = new Set([
        `${beforeIndex.existed ? "1" : "0"}:${digest(beforeIndex.bytes)}`,
      ]);
      const ownedIndexEntriesDigests = new Set([
        indexEntriesDigest(request.root),
      ]);
      let createdHead = null;
      let runtimeCreatedHead = false;
      let retained = false;
      try {
        const added = git(["add", "--all", "--", ...unit.paths], {
          cwd: request.root,
        });
        if (!added.ok)
          throw new FlowError(
            `Could not stage unit paths: ${added.stderr}`,
            "failure",
            "stage-failed",
          );
        ownedIndexDigests.add(indexDigest(request.root));
        ownedIndexEntriesDigests.add(indexEntriesDigest(request.root));
        assertEqualPaths(
          stagedPaths(request.root),
          unit.paths,
          "Staged paths differ from the sealed unit",
        );
        const stagedState = currentState(
          { root: request.root, commonDir: request.commonDir },
          { factPaths: new Set(), onContentRead },
        );
        if (
          stagedState.branch !== activeBranch ||
          stagedState.head !== activeHead ||
          stagedState.operations.length
        )
          throw new FlowError(
            "Repository drifted before commit hooks.",
            "drift",
            "pre-hook-drift",
          );
        const stagedTree = gitValue(
          ["write-tree"],
          "staged tree",
          request.root,
        );
        const committed = git(
          [
            "commit",
            "--cleanup=verbatim",
            "-m",
            unit.title,
            ...(unit.body === undefined ? [] : ["-m", unit.body]),
          ],
          { cwd: request.root },
        );
        createdHead = gitValue(
          ["rev-parse", `refs/heads/${activeBranch}`],
          "created commit",
          request.root,
        );
        if (!committed.ok)
          throw new FlowError(
            `Git commit failed: ${committed.stderr}`,
            "failure",
            "commit-failed",
          );
        if (stagedPaths(request.root).length === 0) {
          ownedIndexDigests.add(indexDigest(request.root));
          ownedIndexEntriesDigests.add(indexEntriesDigest(request.root));
        }
        runtimeCreatedHead =
          gitValue(
            ["rev-parse", `${createdHead}^`],
            "created commit parent",
            request.root,
          ) === activeHead;
        if (!runtimeCreatedHead)
          throw new FlowError(
            "Hook or external process moved HEAD; concurrent HEAD was preserved.",
            "drift",
            "concurrent-head",
          );
        try {
          verifyCommit(request.root, activeHead, createdHead, stagedTree, unit);
          const after = currentState(
            { root: request.root, commonDir: request.commonDir },
            { factPaths: new Set(), onContentRead },
          );
          if (after.branch !== activeBranch) {
            completed.push({ oid: createdHead, title: unit.title });
            retained = true;
            activeIndex = null;
            throw new FlowError(
              "Symbolic branch changed after hooks; completed commit was preserved.",
              "drift",
              "branch-drift",
            );
          }
          if (after.head !== createdHead)
            throw new FlowError(
              "HEAD changed after hooks.",
              "drift",
              "head-drift",
            );
          assertEqualPaths(
            stagedPaths(request.root),
            [],
            "Index was not empty after commit",
          );
          const expectedAfter = expectedRemainingFacts
            .filter((fact) => !unit.paths.includes(fact.path))
            .map(changeFromFact);
          assertEqualChanges(
            after.changes,
            expectedAfter,
            "Observable worktree path/status postconditions changed after hooks.",
          );
          unit.paths.forEach((file) => finishedPaths.add(file));
          assertStatusOnlyContent(after);
          state = after;
        } catch (error) {
          if (!retained) rollbackHead(request.root, activeHead, createdHead);
          throw error;
        }
        completed.push({ oid: createdHead, title: unit.title });
        retained = true;
        activeHead = createdHead;
        activeIndex = null;
      } catch (error) {
        if (
          !retained &&
          runtimeCreatedHead &&
          createdHead &&
          gitValue(
            ["rev-parse", "HEAD^{commit}"],
            "current HEAD",
            request.root,
          ) === createdHead
        )
          rollbackHead(request.root, activeHead, createdHead);
        restoreIndex(
          request.root,
          beforeIndex,
          ownedIndexDigests,
          ownedIndexEntriesDigests,
          expectedRemainingFacts,
        );
        throw error;
      }
    }
    return resultDocument({
      status: "success",
      branch: state.branch,
      branchEffect,
      completed,
      leftovers: state.observedChanges.map((change) => change.path),
      worktree: { state: "unchanged" },
    });
  } catch (error) {
    const stoppedAt =
      activeIndex === null ? null : compactUnit(units[activeIndex]);
    const notAttempted = units
      .slice(activeIndex === null ? completed.length : activeIndex + 1)
      .map(compactUnit);
    const partial = completed.length > 0 || branchEffect === "created";
    const outstandingPaths = sorted(
      units.slice(completed.length).flatMap((unit) => unit.paths),
    );
    const outstandingPathSet = new Set(outstandingPaths);
    const expectedFacts = request.preparedContentFacts.filter(
      (fact) =>
        outstandingPathSet.has(fact.path) || !authoredPaths.has(fact.path),
    );
    const observed = safeObserved(
      request.root,
      new Set(expectedFacts.map((fact) => fact.path)),
    );
    const expectedChanges = expectedFacts
      .filter((fact) => outstandingPathSet.has(fact.path))
      .map(changeFromFact);
    const worktreeChanged =
      observed.state &&
      canonical(observed.state.changes) === canonical(expectedChanges) &&
      canonical(observed.state.contentFacts) === canonical(expectedFacts)
        ? "unchanged"
        : "changed";
    return resultDocument({
      status: partial ? "partial" : error.status || "failure",
      branch: observed.state?.branch || state?.branch || null,
      branchEffect,
      completed,
      stoppedAt,
      notAttempted,
      outstandingPaths,
      leftovers: observed.leftovers,
      worktree: {
        state: worktreeChanged,
        ...(worktreeChanged === "changed" ? { paths: observed.leftovers } : {}),
      },
      error: { code: error.code || "execution-failed", message: error.message },
      recovery:
        "Preserve completed commits and observed hook effects. Start a fresh manual invocation and prepare a handle for outstanding paths.",
    });
  }
}

export function executeHandle(
  handle,
  { now = Date.now(), onContentRead, onProvenanceRecorded } = {},
) {
  const paths = storePaths(handle);
  let prepared;
  let sealedDocument;
  try {
    prepared = loadPrepared(paths, now);
    if (paths.phase !== "s3")
      throw new FlowError(
        "Execute requires the sealed execution handle; prepare again.",
        "blocked",
        "handle-not-sealed",
      );
    sealedDocument = readJson(paths.sealed, MAX_STORE_BYTES).value;
    const authoredHandle = `a3.${paths.handleId}.${paths.preparedDigest}.${paths.authoredDigest}`;
    const request = sealedDocument.request;
    const authoredBytes = safeFile(paths.authored, MAX_STORE_BYTES);
    let authored;
    try {
      authored = JSON.parse(authoredBytes.toString("utf8"));
    } catch {
      throw new FlowError(
        "Authored intent integrity failed; prepare again.",
        "blocked",
        "authored-tamper",
      );
    }
    if (
      authored.schema !== "flow-commit/authored-v3" ||
      digest(authoredBytes) !== paths.authoredDigest ||
      canonical(authored) !== authoredBytes.toString("utf8") ||
      authored.preparedHandle !== `p3.${paths.handleId}.${paths.preparedDigest}`
    )
      throw new FlowError(
        "Authored intent integrity failed; prepare again.",
        "blocked",
        "authored-tamper",
      );
    if (
      sealedDocument.schema !== "flow-commit/sealed-v3" ||
      sealedDocument.requestDigest !== paths.sealedDigest ||
      digest(canonical(request)) !== paths.sealedDigest
    )
      throw new FlowError(
        "Sealed request integrity failed; prepare again.",
        "blocked",
        "sealed-tamper",
      );
    if (
      request?.schema !== "flow-commit/request-v3" ||
      request.authoredHandle !== authoredHandle ||
      request.preparedFingerprint !== prepared.fingerprint ||
      request.root !== prepared.root ||
      request.commonDir !== prepared.commonDir ||
      request.branch !== prepared.branch ||
      request.head !== prepared.head ||
      canonical(request.preparedContentFacts) !==
        canonical(prepared.contentFacts) ||
      canonical(request.intent) !== canonical(authored.intent)
    )
      throw new FlowError(
        "Sealed request is inconsistent with prepared and authored authority.",
        "blocked",
        "sealed-tamper",
      );
  } catch (error) {
    fs.rmSync(paths.store, { recursive: true, force: true });
    throw error;
  }
  const ignored = ignoredSmellsField(sealedDocument.request.intent);
  let claimed = false;
  let lock = null;
  try {
    fs.writeFileSync(
      paths.claim,
      `${JSON.stringify({ handle, pid: process.pid, claimedAt: now })}\n`,
      { flag: "wx", mode: 0o600 },
    );
    claimed = true;
  } catch (error) {
    return {
      ...preUnitResult(
        sealedDocument.request,
        error.code === "EEXIST"
          ? new FlowError(
              "Handle is already claimed or abandoned; prepare again.",
              "blocked",
              "handle-claimed",
            )
          : error,
      ),
      ...ignored,
    };
  }
  try {
    lock = acquireRepositoryLock(prepared.commonDir, handle);
    const state = currentState(repositoryContext(prepared.root), {
      onContentRead,
    });
    ensureReady(state);
    if (
      !samePath(state.root, prepared.root) ||
      !samePath(state.commonDir, prepared.commonDir) ||
      state.fingerprint !== prepared.fingerprint
    ) {
      throw new FlowError(
        "Repository content drifted immediately before mutation; prepare again.",
        "drift",
        "content-drift",
      );
    }
    return {
      ...executeUnits(sealedDocument.request, state, {
        onContentRead,
        onProvenanceRecorded,
      }),
      ...ignored,
    };
  } catch (error) {
    return { ...preUnitResult(sealedDocument.request, error), ...ignored };
  } finally {
    let releaseError = null;
    try {
      releaseRepositoryLock(lock, handle);
    } catch (error) {
      releaseError = error;
    }
    if (claimed) fs.rmSync(paths.store, { recursive: true, force: true });
    if (releaseError) throw releaseError;
  }
}

function parseArgs(argv) {
  if (argv.includes("--encode-author-intent")) {
    const document = { schema: AUTHOR_INPUT_SCHEMA, units: [] };
    let handle;
    let current = null;
    let ignore = null;
    for (let index = 0; index < argv.length; index += 1) {
      const key = argv[index];
      if (key === "--encode-author-intent") continue;
      if (ignore && key !== "--reason")
        throw new FlowError(
          "Each --ignore-smell must be followed by --reason.",
          "blocked",
          "invalid-cli",
        );
      const value = argv[++index];
      if (!value || value.startsWith("--"))
        throw new FlowError(
          `Missing value for ${key}.`,
          "blocked",
          "invalid-cli",
        );
      if (key === "--handle" && !handle) handle = value;
      else if (
        key === "--branch-name" &&
        !Object.hasOwn(document, "branchName")
      )
        document.branchName = value;
      else if (key === "--unit") {
        const ordinals = value
          .split(",")
          .map((entry) => (/^\d+$/.test(entry) ? Number(entry) : Number.NaN));
        current = { ordinals, title: null };
        document.units.push(current);
      } else if (key === "--title" && current && current.title === null)
        current.title = value;
      else if (key === "--body" && current && !Object.hasOwn(current, "body"))
        current.body = value;
      else if (key === "--ignore-smell" && /^(.+):(\d+):([^:]+)$/.test(value)) {
        const [, file, line, rule] = /^(.+):(\d+):([^:]+)$/.exec(value);
        ignore = { path: file, line: Number(line), rule };
      } else if (key === "--reason" && ignore) {
        document.smellIgnores = [
          ...(document.smellIgnores || []),
          { ...ignore, reason: value },
        ];
        ignore = null;
      } else
        throw new FlowError(
          `Unsupported, duplicate, or out-of-order encoder option: ${key}.`,
          "blocked",
          "invalid-cli",
        );
    }
    if (
      !handle ||
      ignore ||
      document.units.some((unit) => unit.title === null)
    )
      throw new FlowError(
        "Encoder requires --handle, each --unit must be followed by --title, and each --ignore-smell by --reason.",
        "blocked",
        "invalid-cli",
      );
    return { "encode-author-intent": true, handle, document };
  }
  const flags = {};
  const valued = new Set(["handle", "payload-b64url"]);
  const boolean = new Set([
    "prepare",
    "author-intent",
    "seal",
    "execute",
    "unstage",
  ]);
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith("--"))
      throw new FlowError(
        `Unsupported argument: ${value}.`,
        "blocked",
        "invalid-cli",
      );
    const key = value.slice(2);
    if (!valued.has(key) && !boolean.has(key))
      throw new FlowError(
        `Unsupported option: --${key}.`,
        "blocked",
        "invalid-cli",
      );
    if (Object.hasOwn(flags, key))
      throw new FlowError(
        `Duplicate option: --${key}.`,
        "blocked",
        "invalid-cli",
      );
    if (boolean.has(key)) flags[key] = true;
    else {
      const next = argv[++index];
      if (!next || next.startsWith("--"))
        throw new FlowError(
          `Missing value for --${key}.`,
          "blocked",
          "invalid-cli",
        );
      flags[key] = next;
    }
  }
  const operations = [
    flags.prepare,
    flags["author-intent"],
    flags.seal,
    flags.execute,
  ].filter(Boolean).length;
  if (operations !== 1)
    throw new FlowError(
      "Choose exactly one operation: --prepare, --author-intent, --seal, or --execute.",
      "blocked",
      "invalid-cli",
    );
  if (flags.unstage && !flags.prepare)
    throw new FlowError(
      "--unstage is valid only with --prepare.",
      "blocked",
      "invalid-cli",
    );
  if (flags.prepare && (flags.handle || flags["payload-b64url"]))
    throw new FlowError(
      "--prepare accepts no handle or payload.",
      "blocked",
      "invalid-cli",
    );
  if (!flags.prepare && !flags.handle)
    throw new FlowError(
      "This operation requires --handle.",
      "blocked",
      "invalid-cli",
    );
  if (Boolean(flags["author-intent"]) !== Boolean(flags["payload-b64url"]))
    throw new FlowError(
      "--author-intent requires exactly one --payload-b64url value.",
      "blocked",
      "invalid-cli",
    );
  if (!flags["author-intent"] && flags["payload-b64url"])
    throw new FlowError(
      "--payload-b64url is valid only with --author-intent.",
      "blocked",
      "invalid-cli",
    );
  return flags;
}

function safeValidationMessage(error) {
  if (error.code === "invalid-cli") {
    if (/exactly one operation/i.test(error.message))
      return "CLI must choose exactly one operation.";
    if (/duplicate/i.test(error.message)) return "CLI option is duplicated.";
    if (/missing value/i.test(error.message))
      return "CLI option is missing its value.";
    if (/requires --handle/i.test(error.message))
      return "CLI operation requires a handle value.";
    return "CLI options are invalid.";
  }
  if (error.code === "invalid-payload") return error.message;
  if (error.code === "coverage-mismatch")
    return "Intent path coverage does not match the prepared changes.";
  if (error.code === "invalid-branch")
    return "Intent branch name violates Git branch naming rules.";
  if (error.code === "protected-branch")
    return "Prepared protected branch requires a create branch action.";
  if (error.code === "invalid-intent") {
    const ignore = /smellIgnores entry (\d+)/.exec(error.message)?.[1];
    if (ignore)
      return `Intent smellIgnores entry ${ignore} must match a code-smell warning of this prepare, once, with a one-line reason of at most ${MAX_IGNORE_REASON_CHARS} characters.`;
    if (/^smellIgnores/.test(error.message))
      return "Intent smellIgnores must be a non-empty list.";
    const unit = /unit (\d+)/i.exec(error.message)?.[1];
    return unit
      ? `Intent unit ${unit} violates strict authoring rules.`
      : "Intent document violates strict authoring rules.";
  }
  const rules = {
    "prepared-tamper": "Prepared authority failed integrity validation.",
    "handle-expired": "Prepared authority expired.",
    "invalid-handle": "Prepared authority handle is invalid.",
    "legacy-handle": "Flow Commit v2 authority is obsolete; prepare again.",
    "handle-unavailable": "Prepared authority is unavailable.",
    "unsafe-handle-store": "Prepared authority store is unsafe.",
    "unsafe-handle-file": "Prepared authority file is unsafe.",
    "unsafe-temp-owner": "Prepared authority ownership is unsafe.",
    "handle-file-unavailable": "Prepared authority file is unavailable.",
    "handle-file-size": "Prepared authority file size is invalid.",
    "handle-sealed": "Prepared authority is already sealed.",
    "branch-collision": "Intent branch is unavailable.",
  };
  return (
    rules[error.code] ||
    "Intent validation stopped on an unknown safety failure."
  );
}

function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.prepare)
    return {
      document: prepareRepository({ unstage: Boolean(flags.unstage) }),
      exitCode: 0,
    };
  if (flags["encode-author-intent"])
    return {
      document: encodeAuthorIntent(flags.handle, flags.document),
      exitCode: 0,
    };
  if (flags["author-intent"])
    return {
      document: authorIntent(flags.handle, flags["payload-b64url"]),
      exitCode: 0,
    };
  if (flags.seal) return { document: sealHandle(flags.handle), exitCode: 0 };
  const document = executeHandle(flags.handle);
  return {
    document,
    exitCode:
      document.status === "success" ? 0 : document.status === "partial" ? 2 : 1,
  };
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  try {
    const { document, exitCode } = main();
    process.stdout.write(`${JSON.stringify(document)}\n`);
    process.exitCode = exitCode;
  } catch (error) {
    const authoringIntent =
      process.argv.slice(2).includes("--author-intent") ||
      process.argv.slice(2).includes("--encode-author-intent");
    const document = authoringIntent
      ? {
          status: "author-invalid",
          error: {
            code: error.code || "runtime-failure",
            message: safeValidationMessage(error),
          },
          recovery: RECOVERABLE_AUTHOR_ERRORS.has(error.code)
            ? "Correct the structured author intent once and author again."
            : "Prepare again.",
        }
      : resultDocument({
          status: error.status || "failure",
          error: {
            code: error.code || "runtime-failure",
            message: error.message,
            ...(error.hint ? { hint: error.hint } : {}),
          },
          recovery: "Prepare a fresh handle after resolving the blocker.",
        });
    process.stdout.write(`${JSON.stringify(document)}\n`);
    process.exitCode = 1;
  }
}
