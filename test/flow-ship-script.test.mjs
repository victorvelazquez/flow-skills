import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS51: scripts/flow-ship.mjs reads the Git state, says which stage of /flow-ship comes next, verifies the result of
// each stage and stops at the first check that fails; the agent only runs flow-commit, flow-review and flow-pr.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-ship.mjs");

function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

// A clone of a bare `origin`, on `main`, with one pushed commit; `base` holds the fakes outside the work tree.
function repo(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-ship-")));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const origin = path.join(base, "origin.git");
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  const work = path.join(base, "work");
  git(base, "clone", "-q", origin, work);
  fs.writeFileSync(path.join(work, "README.md"), "init\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "init");
  git(work, "push", "-q", "origin", "main");
  return { base, work };
}

function commitOnBranch(work) {
  git(work, "checkout", "-q", "-b", "feat/FS1");
  fs.writeFileSync(path.join(work, "a.txt"), "a\n");
  git(work, "add", "-A");
  git(work, "commit", "-q", "-m", "feat: a");
}

// A fake runtime (flow-review prefilter or gh) that prints `output` and exits with `status`.
function fake(dir, name, output, status = 0) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `process.stdout.write(${JSON.stringify(output)});\nprocess.exit(${status});\n`);
  return file;
}

function run(cwd, args = [], env = {}) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", env: { ...process.env, ...env } });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

const review = (pending, criteria = []) =>
  JSON.stringify({ schema: "flow-review/v1", mode: "prepare", status: "PENDING", review: { pending }, criteria: { criteria, ficha: criteria.length ? "odd/tasks/FS1.md" : null } });

test("a changed tree starts with the commit stage and reports the HEAD to verify it", (t) => {
  const { work } = repo(t);
  fs.writeFileSync(path.join(work, "b.txt"), "b\n");

  const { status, json } = run(work);

  assert.equal(status, 0);
  assert.equal(json.schema, "flow-ship/v1");
  assert.equal(json.outcome, "commit");
  assert.equal(json.head, git(work, "rev-parse", "HEAD"));
  assert.equal(json.base, "main");
});

test("staged files stop the chain unless --unstage is given", (t) => {
  const { work } = repo(t);
  fs.writeFileSync(path.join(work, "b.txt"), "b\n");
  git(work, "add", "b.txt");

  const blocked = run(work);
  const unstaged = run(work, ["--unstage"]);

  assert.equal(blocked.status, 1);
  assert.equal(blocked.json.outcome, "staged-files");
  assert.equal(blocked.json.continue, "/flow-ship --unstage");
  assert.equal(unstaged.status, 0);
  assert.equal(unstaged.json.outcome, "commit");
});

test("a clean default branch has nothing to ship and a clean task branch skips the commit stage", (t) => {
  const { work } = repo(t);

  const onBase = run(work);
  commitOnBranch(work);
  const onBranch = run(work);

  assert.equal(onBase.status, 1);
  assert.equal(onBase.json.outcome, "nothing-to-ship");
  assert.equal(onBranch.status, 0);
  assert.equal(onBranch.json.outcome, "pr");
});

test("a commit stage that left HEAD, the tree or the index unchanged is a mismatch", (t) => {
  const { work } = repo(t);
  const before = git(work, "rev-parse", "HEAD");
  fs.writeFileSync(path.join(work, "b.txt"), "b\n");
  fs.writeFileSync(path.join(work, "README.md"), "changed\n");
  git(work, "add", "README.md");

  const { status, json } = run(work, ["--verify-commit", before]);

  assert.equal(status, 1);
  assert.equal(json.outcome, "mismatch");
  assert.deepEqual(json.failed, ["head-unchanged", "tree-dirty", "index-not-empty"]);
  assert.equal(json.continue, "/flow-commit");
  assert.equal(json.prefilter, undefined);
});

test("a verified commit asks for the reviewer only when the prefilter has pending items or criteria", (t) => {
  const { base, work } = repo(t);
  const before = git(work, "rev-parse", "HEAD");
  commitOnBranch(work);

  const pending = run(work, ["--verify-commit", before], { FLOW_SHIP_REVIEW_SCRIPT: fake(base, "pending.mjs", review(2)) });
  const criteria = run(work, ["--verify-commit", before], { FLOW_SHIP_REVIEW_SCRIPT: fake(base, "criteria.mjs", review(0, ["C1", "C2"])) });
  const nothing = run(work, ["--verify-commit", before], { FLOW_SHIP_REVIEW_SCRIPT: fake(base, "none.mjs", review(0)) });

  assert.equal(pending.status, 0);
  assert.equal(pending.json.outcome, "review");
  assert.equal(pending.json.prefilter.pending, 2);
  assert.equal(criteria.json.outcome, "review");
  assert.deepEqual(criteria.json.prefilter.criteria, ["C1", "C2"]);
  assert.equal(criteria.json.prefilter.ficha, "odd/tasks/FS1.md");
  assert.equal(nothing.json.outcome, "pr");
  assert.equal(nothing.json.prefilter.ok, true);
});

test("a failed prefilter fails closed: the PR stage runs without the reviewer so its gates block", (t) => {
  const { base, work } = repo(t);
  const before = git(work, "rev-parse", "HEAD");
  commitOnBranch(work);
  const broken = fake(base, "broken.mjs", JSON.stringify({ schema: "flow-review/v1", status: "ERROR", error: "boom" }), 1);

  const { status, json } = run(work, ["--verify-commit", before], { FLOW_SHIP_REVIEW_SCRIPT: broken });

  assert.equal(status, 0);
  assert.equal(json.outcome, "pr");
  assert.equal(json.prefilter.ok, false);
  assert.match(json.prefilter.error, /boom/);
});

test("the published PR is verified open, ready and on the local HEAD", (t) => {
  const { base, work } = repo(t);
  commitOnBranch(work);
  const head = git(work, "rev-parse", "HEAD");
  const pr = (fields) => JSON.stringify({ state: "OPEN", isDraft: false, headRefOid: head, url: "https://example.test/pr/1", ...fields });

  const published = run(work, ["--verify-pr"], { FLOW_PR_GH_SCRIPT: fake(base, "ok.mjs", pr({})) });
  const draft = run(work, ["--verify-pr"], { FLOW_PR_GH_SCRIPT: fake(base, "draft.mjs", pr({ isDraft: true, state: "CLOSED" })) });
  const stale = run(work, ["--verify-pr"], { FLOW_PR_GH_SCRIPT: fake(base, "stale.mjs", pr({ headRefOid: "0".repeat(40) })) });
  const missing = run(work, ["--verify-pr"], { FLOW_PR_GH_SCRIPT: fake(base, "missing.mjs", "", 1) });

  assert.equal(published.status, 0);
  assert.equal(published.json.outcome, "published");
  assert.equal(published.json.url, "https://example.test/pr/1");
  assert.equal(draft.status, 1);
  assert.deepEqual(draft.json.failed, ["pr-not-open", "pr-draft"]);
  assert.equal(draft.json.continue, "/flow-pr");
  assert.deepEqual(stale.json.failed, ["pr-head-differs"]);
  assert.deepEqual(missing.json.failed, ["pr-not-found"]);
});

test("unknown arguments are an error, never a stage", (t) => {
  const { work } = repo(t);

  const { status, json } = run(work, ["--merge"]);

  assert.equal(status, 2);
  assert.equal(json.outcome, "error");
  assert.match(json.error, /--merge/);
});

test("a detached HEAD is an error even with changes, never a stage", (t) => {
  const { work } = repo(t);
  git(work, "checkout", "-q", "--detach");
  fs.writeFileSync(path.join(work, "b.txt"), "b\n");

  const { status, json } = run(work);

  assert.equal(status, 2);
  assert.equal(json.outcome, "error");
  assert.match(json.error, /detached/);
});

test("a prefilter that answers status ERROR with exit 0 fails closed to pr, never review", (t) => {
  const { base, work } = repo(t);
  const before = git(work, "rev-parse", "HEAD");
  commitOnBranch(work);
  const prefilter = fake(base, "err.mjs", JSON.stringify({ status: "ERROR", error: "boom", review: { pending: 3 } }));

  const { status, json } = run(work, ["--verify-commit", before], { FLOW_SHIP_REVIEW_SCRIPT: prefilter });

  assert.equal(status, 0);
  assert.equal(json.outcome, "pr");
  assert.equal(json.prefilter.ok, false);
});

test("malformed gh output or a PR without isDraft is a mismatch, never published", (t) => {
  const { base, work } = repo(t);
  commitOnBranch(work);
  const head = git(work, "rev-parse", "HEAD");
  const noDraftField = JSON.stringify({ state: "OPEN", headRefOid: head, url: "u" });

  for (const output of ["{oops", "null", "[]", noDraftField]) {
    const { status, json } = run(work, ["--verify-pr"], { FLOW_PR_GH_SCRIPT: fake(base, "gh.mjs", output) });

    assert.equal(status, 1, output);
    assert.equal(json.outcome, "mismatch", output);
    assert.equal(json.continue, "/flow-pr");
  }
});
