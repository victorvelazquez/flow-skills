import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { localChecks } from "../scripts/lib/flow-pr-checks.mjs";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts", "flow-commit.mjs");
const node = JSON.stringify(process.execPath);

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
function write(root, name, content) {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), content);
}
const temp = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));

// A check that counts its runs in `counter` (outside the repo) and exits with `code`.
function counted(counter, code = 0) {
  const file = JSON.stringify(counter).replace(/"/g, "'");
  return `${node} -e "require('fs').appendFileSync(${file}, 'x'); process.exit(${code})"`;
}
const runs = (counter) => (fs.existsSync(counter) ? fs.readFileSync(counter, "utf8").length : 0);

// main pushed to a bare origin, then a task branch with one pending change;
// `.flow/checks.json` only when `checks` is set.
function taskRepo(checks) {
  const remote = temp("fc-checks-remote-");
  git(remote, "init", "-q", "--bare", "-b", "main");
  const root = temp("fc-checks-");
  git(root, "init", "-q", "-b", "main");
  write(root, ".gitignore", ".env\n");
  write(root, "src/a.txt", "one\n");
  if (checks)
    write(root, ".flow/checks.json", JSON.stringify({ schema: "flow-check-config/v1", checks }, null, 2));
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  git(root, "remote", "add", "origin", remote);
  git(root, "push", "-q", "origin", "main");
  git(root, "remote", "set-head", "origin", "main");
  git(root, "switch", "-q", "-c", "feat/demo");
  write(root, "src/a.txt", "two\n");
  return { root, base: git(root, "rev-parse", "origin/main") };
}

function prepare(root) {
  const result = spawnSync(process.execPath, [script, "--prepare"], { cwd: root, encoding: "utf8" });
  return { ...result, json: JSON.parse(result.stdout) };
}

// Only the warnings of the checks: the code-smell rules also warn on these .txt files.
const checkWarnings = (json) => (json.warnings || []).filter((warning) => warning.code.startsWith("checks-"));

test("a failing check warns with checks-failed and the prepare still returns a handle", () => {
  const counter = path.join(temp("fc-checks-n-"), "runs");
  const repo = taskRepo([{ id: "lint", command: counted(counter, 1) }]);

  const result = prepare(repo.root);

  assert.equal(result.status, 0);
  assert.equal(result.json.status, "ready");
  assert.equal(typeof result.json.handle, "string");
  assert.deepEqual(result.json.checks, { status: "FAIL", reused: false, reason: null, failed: ["lint"] });
  assert.deepEqual(
    checkWarnings(result.json),
    [
      {
        code: "checks-failed",
        message: "Local checks failed: lint. /flow-pr blocks until they pass: fix them and run /flow-commit again.",
      },
    ],
  );
  assert.equal(runs(counter), 1);
  assert.equal(git(repo.root, "diff", "--cached", "--name-only"), "");
});

test("passing checks give no warning, a second prepare reuses them and /flow-pr reuses them after the commit", () => {
  const counter = path.join(temp("fc-checks-n-"), "runs");
  const repo = taskRepo([{ id: "lint", command: counted(counter) }]);

  const first = prepare(repo.root);
  const second = prepare(repo.root);
  git(repo.root, "commit", "-q", "-am", "feat: change a");
  const local = localChecks({ root: repo.root, baseOid: repo.base, headOid: git(repo.root, "rev-parse", "HEAD") });

  assert.deepEqual(first.json.checks, { status: "PASS", reused: false, reason: null, failed: [] });
  assert.deepEqual(checkWarnings(first.json), []);
  assert.deepEqual(second.json.checks, { status: "PASS", reused: true, reason: null, failed: [] });
  assert.equal(local.status, "PASS");
  assert.equal(local.refreshed, false);
  assert.equal(runs(counter), 1);
});

test("a project without .flow/checks.json is uncovered and never warns", () => {
  const repo = taskRepo(null);

  const result = prepare(repo.root);

  assert.equal(result.json.status, "ready");
  assert.deepEqual(result.json.checks, {
    status: "UNCOVERED",
    reused: false,
    reason: "no .flow/checks.json",
    failed: [],
  });
  assert.deepEqual(checkWarnings(result.json), []);
});

test("a check that rewrites the working tree warns with checks-changed-tree", () => {
  const rewrite = `${node} -e "require('fs').writeFileSync('src/a.txt', 'rewritten\\n')"`;
  const repo = taskRepo([{ id: "format", command: rewrite }]);

  const result = prepare(repo.root);

  assert.equal(result.json.status, "ready");
  assert.deepEqual(
    checkWarnings(result.json),
    [
      {
        code: "checks-changed-tree",
        message:
          "The checks changed the working tree: review what they wrote and run /flow-commit --prepare again; this preparation no longer matches the tree.",
      },
    ],
  );
});

test("a branch without a remote base is uncovered and never warns", () => {
  const root = temp("fc-checks-local-");
  git(root, "init", "-q", "-b", "main");
  write(root, ".gitignore", ".env\n");
  write(root, ".flow/checks.json", JSON.stringify({ schema: "flow-check-config/v1", checks: [] }));
  write(root, "a.txt", "one\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  git(root, "switch", "-q", "-c", "feat/demo");
  write(root, "a.txt", "two\n");

  const result = prepare(root);

  assert.deepEqual(result.json.checks, { status: "UNCOVERED", reused: false, reason: "no remote base", failed: [] });
  assert.deepEqual(checkWarnings(result.json), []);
});
