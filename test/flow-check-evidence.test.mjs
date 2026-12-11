import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "flow-check.mjs");

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function write(dir, file, content) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

const node = JSON.stringify(process.execPath);
const say = (text, code = 0) => `${node} -e "console.log('${text}'); process.exit(${code})"`;

// A committed repo whose .flow/checks.json declares `checks`.
function repo(checks = [{ id: "lint", command: say("all good") }]) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fce-")));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "src/a.txt", "one\n");
  if (checks) write(dir, ".flow/checks.json", JSON.stringify({ schema: "flow-check-config/v1", checks }, null, 2));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

function check(dir, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

const evidenceFile = (dir) => path.join(dir, ".git", "flow", "check-evidence.json");
const stored = (dir) => JSON.parse(fs.readFileSync(evidenceFile(dir), "utf8"));
const head = (dir) => git(dir, "rev-parse", "HEAD").trim();

test("--auto stores what ran, its output and the tree outside the working tree", () => {
  const dir = repo();
  write(dir, "src/a.txt", "two\n");
  write(dir, "src/new.txt", "new\n");
  const run = check(dir, "--auto");
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.json.status, "PASS");
  assert.equal(run.json.evidence.stored, ".git/flow/check-evidence.json");

  const saved = stored(dir);
  assert.equal(saved.schema, "flow-check-evidence/v1");
  assert.equal(saved.mode, "auto");
  assert.equal(saved.status, "PASS");
  assert.equal(saved.head, head(dir));
  assert.match(saved.tree, /^[0-9a-f]{64}$/);
  assert.deepEqual(saved.files.sort(), ["src/a.txt", "src/new.txt"]);
  assert.deepEqual(saved.scope, { mode: "working-tree", base: head(dir), since: null, path: null });
  assert.equal(saved.checks.length, 1);
  assert.equal(saved.checks[0].id, "lint");
  assert.equal(saved.checks[0].status, "passed");
  assert.deepEqual(saved.checks[0].keyLines, ["all good"]);
  assert.deepEqual(saved.findings, []);
  assert.match(saved.at, /^\d{4}-\d{2}-\d{2}T/);

  // The evidence lives in .git: the working tree only shows the person's own changes.
  assert.deepEqual(git(dir, "status", "--porcelain").trimEnd().split("\n").sort(), [" M src/a.txt", "?? src/new.txt"]);
});

test("--run-all stores the evidence too, and a failing run is stored as FAIL", () => {
  const dir = repo([{ id: "test", command: say("broken", 3) }]);
  const run = check(dir, "--run-all");
  assert.equal(run.status, 1);
  const saved = stored(dir);
  assert.equal(saved.mode, "run-all");
  assert.equal(saved.status, "FAIL");
  assert.equal(saved.checks[0].status, "failed");
  assert.equal(saved.checks[0].exitCode, 3);
  assert.deepEqual(saved.checks[0].keyLines, ["broken"]);
});

test("--run <id> is a partial run and stores nothing", () => {
  const dir = repo();
  const run = check(dir, "--run", "lint");
  assert.equal(run.status, 0);
  assert.equal(run.json.evidence.stored, undefined);
  assert.equal(fs.existsSync(evidenceFile(dir)), false);
});

test("--auto without .flow/checks.json stores UNCONFIGURED evidence, never PASS", () => {
  const dir = repo(null);
  const run = check(dir, "--auto");
  assert.equal(run.status, 0);
  assert.equal(stored(dir).status, "UNCONFIGURED");
  assert.equal(stored(dir).configured, false);
});

test("--evidence is MISSING when no full run was stored", () => {
  const dir = repo();
  const run = check(dir, "--evidence");
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.json.schema, "flow-check/v1");
  assert.equal(run.json.mode, "evidence");
  assert.equal(run.json.status, "MISSING");
  assert.equal(run.json.evidence.stored, null);
  assert.deepEqual(run.json.recommendations, ["No stored evidence for this tree: run /flow-check --auto."]);
});

test("--evidence is FRESH for the same tree and scope, and returns the stored run", () => {
  const dir = repo();
  write(dir, "src/a.txt", "two\n");
  check(dir, "--auto");
  const run = check(dir, "--evidence");
  assert.equal(run.status, 0);
  assert.equal(run.json.status, "FRESH");
  assert.deepEqual(run.json.evidence.reasons, []);
  assert.deepEqual(run.json.evidence.stored, stored(dir));
  assert.deepEqual(run.json.recommendations, []);
  // Reading the evidence changes nothing.
  assert.deepEqual(git(dir, "status", "--porcelain").trimEnd().split("\n"), [" M src/a.txt"]);
});

test("--evidence reports the stored checks status without failing itself", () => {
  const dir = repo([{ id: "test", command: say("broken", 3) }]);
  check(dir, "--auto");
  const run = check(dir, "--evidence");
  assert.equal(run.status, 0);
  assert.equal(run.json.status, "FRESH");
  assert.equal(run.json.evidence.stored.status, "FAIL");
});

test("--evidence is STALE when a tracked file changes after the run", () => {
  const dir = repo();
  check(dir, "--auto");
  write(dir, "src/a.txt", "changed\n");
  const run = check(dir, "--evidence");
  assert.equal(run.status, 0);
  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["tree changed"]);
  assert.deepEqual(run.json.recommendations, ["The stored evidence is stale (tree changed): run /flow-check --auto again."]);
});

test("--evidence is STALE when an untracked file appears or a file is deleted", () => {
  const dir = repo();
  check(dir, "--auto");
  write(dir, "src/other.txt", "x\n");
  assert.deepEqual(check(dir, "--evidence").json.evidence.reasons, ["tree changed"]);
  fs.rmSync(path.join(dir, "src/other.txt"));
  assert.equal(check(dir, "--evidence").json.status, "FRESH");
  fs.rmSync(path.join(dir, "src/a.txt"));
  assert.deepEqual(check(dir, "--evidence").json.evidence.reasons, ["tree changed"]);
});

test("--evidence ignores files git ignores", () => {
  const dir = repo();
  write(dir, ".gitignore", "build/\n");
  git(dir, "add", ".gitignore");
  git(dir, "commit", "-q", "-m", "ignore");
  check(dir, "--auto");
  write(dir, "build/out.js", "generated\n");
  assert.equal(check(dir, "--evidence").json.status, "FRESH");
});

test("--evidence is STALE when HEAD moves, even with the same files", () => {
  const dir = repo();
  write(dir, "src/a.txt", "two\n");
  check(dir, "--auto");
  git(dir, "commit", "-q", "-am", "two");
  const run = check(dir, "--evidence");
  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed", "scope changed"]);
});

test("--evidence is FRESH for the branch once the checked working tree is committed, and names the new commit", () => {
  const dir = repo();
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.txt", "two\n");
  write(dir, "src/new.txt", "new\n");
  const checked = head(dir);
  check(dir, "--auto");

  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: two");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "FRESH");
  assert.deepEqual(run.json.evidence.reasons, []);
  assert.equal(run.json.evidence.head, head(dir));
  assert.equal(run.json.evidence.stored.head, checked);
});

test("--evidence stays FRESH for --since evidence across several commits of the checked tree", () => {
  const dir = repo();
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.txt", "two\n");
  write(dir, "src/new.txt", "new\n");
  check(dir, "--auto", "--since", "main");

  git(dir, "commit", "-q", "-am", "feat: two");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: new");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "FRESH");
  assert.equal(run.json.evidence.head, head(dir));
});

test("--evidence is STALE when the commit leaves part of the checked tree out", () => {
  const dir = repo();
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.txt", "two\n");
  write(dir, "src/new.txt", "new\n");
  check(dir, "--auto");

  git(dir, "commit", "-q", "-m", "feat: two", "--", "src/a.txt");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed", "scope changed"]);
});

test("--evidence is STALE when the commit changes a file mode the run did not check", () => {
  const dir = repo();
  write(dir, "run.sh", "echo hi\n");
  git(dir, "add", "run.sh");
  git(dir, "update-index", "--chmod=+x", "run.sh");
  git(dir, "commit", "-q", "-m", "script");
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.txt", "two\n");
  check(dir, "--auto", "--since", "main");

  git(dir, "update-index", "--chmod=-x", "run.sh");
  git(dir, "commit", "-q", "-am", "feat: two");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed"]);
  assert.equal(run.json.evidence.head, null);
});

test("--evidence is STALE when a file added after the run is committed as executable", () => {
  const dir = repo();
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/new.sh", "echo hi\n");
  check(dir, "--auto");

  git(dir, "add", "src/new.sh");
  git(dir, "update-index", "--chmod=+x", "src/new.sh");
  git(dir, "commit", "-q", "-m", "feat: script");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed", "scope changed"]);
  assert.equal(run.json.evidence.head, null);
});

test("--evidence is STALE when the commit moves a submodule pointer the run did not check", () => {
  const sub = repo();
  const checkedPointer = head(sub);
  write(sub, "src/a.txt", "later\n");
  git(sub, "commit", "-q", "-am", "later");
  const dir = repo();
  git(dir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", sub, "S");
  git(dir, "-C", "S", "checkout", "-q", checkedPointer);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "sub");
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.txt", "two\n");
  check(dir, "--auto", "--since", "main");

  git(dir, "-C", "S", "checkout", "-q", "main");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "feat: two");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed"]);
  assert.equal(run.json.evidence.head, null);
});

test("--evidence is STALE when the commit moves a submodule pointer that .gitmodules ignores", () => {
  const sub = repo();
  const checkedPointer = head(sub);
  write(sub, "src/a.txt", "later\n");
  git(sub, "commit", "-q", "-am", "later");
  const bumpedPointer = head(sub);
  const dir = repo();
  git(dir, "-c", "protocol.file.allow=always", "submodule", "add", "-q", sub, "S");
  git(dir, "-C", "S", "checkout", "-q", checkedPointer);
  git(dir, "config", "-f", ".gitmodules", "submodule.S.ignore", "all");
  // Since git 2.52, `git add` skips ignore=all submodules: pin the pointers with
  // update-index so every git version records the same commits.
  git(dir, "update-index", "--cacheinfo", `160000,${checkedPointer},S`);
  git(dir, "add", ".gitmodules");
  git(dir, "commit", "-q", "-m", "sub");
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.txt", "two\n");
  check(dir, "--auto", "--since", "main");

  git(dir, "-C", "S", "checkout", "-q", bumpedPointer);
  git(dir, "update-index", "--cacheinfo", `160000,${bumpedPointer},S`);
  git(dir, "add", "src/a.txt");
  git(dir, "commit", "-q", "-m", "feat: two");
  const run = check(dir, "--evidence", "--since", "main");

  assert.notEqual(git(dir, "rev-parse", "main:S").trim(), git(dir, "rev-parse", "HEAD:S").trim());
  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed"]);
  assert.equal(run.json.evidence.head, null);
});

test("--evidence is STALE when the branch had commits the working-tree run did not cover", () => {
  const dir = repo();
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/b.txt", "b\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat: b");
  write(dir, "src/a.txt", "two\n");
  check(dir, "--auto");

  git(dir, "commit", "-q", "-am", "feat: two");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed", "scope changed"]);
});

test("--evidence is STALE when HEAD moves to a commit that does not descend from the checked one", () => {
  const dir = repo();
  git(dir, "switch", "-q", "-c", "feat/demo");
  write(dir, "src/a.txt", "two\n");
  git(dir, "commit", "-q", "-am", "feat: two");
  check(dir, "--auto", "--since", "main");

  git(dir, "commit", "-q", "--amend", "-m", "feat: two again");
  const run = check(dir, "--evidence", "--since", "main");

  assert.equal(run.json.status, "STALE");
  assert.deepEqual(run.json.evidence.reasons, ["head changed"]);
});

test("--evidence is STALE when another scope is asked for", () => {
  const dir = repo();
  check(dir, "--auto");
  const since = check(dir, "--evidence", "--since", "main");
  assert.equal(since.json.status, "STALE");
  assert.deepEqual(since.json.evidence.reasons, ["scope changed"]);
  const narrowed = check(dir, "--evidence", "--scope", "src");
  assert.deepEqual(narrowed.json.evidence.reasons, ["scope changed"]);

  check(dir, "--auto", "--since", "main");
  assert.equal(check(dir, "--evidence", "--since", "main").json.status, "FRESH");
  assert.equal(check(dir, "--evidence").json.status, "STALE");
});

test("--evidence from a subdirectory sees the same evidence as from the root", () => {
  const dir = repo();
  check(dir, "--auto");
  const run = check(path.join(dir, "src"), "--evidence");
  assert.equal(run.json.status, "FRESH");
});

test("a corrupt evidence file is an ERROR, exit 1", () => {
  const dir = repo();
  check(dir, "--auto");
  fs.writeFileSync(evidenceFile(dir), "{not json");
  const run = check(dir, "--evidence");
  assert.equal(run.status, 1);
  assert.equal(run.json.status, "ERROR");
  assert.match(run.json.error, /^\.git\/flow\/check-evidence\.json is not valid evidence/);
});

test("a new full run replaces the stored evidence", () => {
  const dir = repo();
  check(dir, "--auto");
  write(dir, "src/a.txt", "changed\n");
  assert.equal(check(dir, "--evidence").json.status, "STALE");
  check(dir, "--auto");
  assert.equal(check(dir, "--evidence").json.status, "FRESH");
  assert.deepEqual(stored(dir).files, ["src/a.txt"]);
});
