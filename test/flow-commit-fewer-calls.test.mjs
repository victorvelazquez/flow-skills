import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "..", "scripts", "flow-commit.mjs");
const skill = fs.readFileSync(path.join(here, "..", "skills", "flow-commit", "SKILL.md"), "utf8");
const agent = fs.readFileSync(path.join(here, "..", "hosts", "pi", "agents", "flow-commit.md"), "utf8");

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function write(root, file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

// Prepared changes, in Git order: README.md modified, docs/old.md deleted,
// src/a.txt and src/b.txt modified, src/new.txt added.
function repo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fc-fewer-")));
  git(root, "init", "-q", "-b", "work");
  write(root, ".gitignore", ".env\n");
  write(root, "README.md", "one\n");
  write(root, "docs/old.md", "old\n");
  write(root, "src/a.txt", "a\n");
  write(root, "src/b.txt", "b\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  write(root, "README.md", "one\ntwo\n");
  fs.rmSync(path.join(root, "docs", "old.md"));
  write(root, "src/a.txt", "a\nmore\n");
  write(root, "src/b.txt", "b\nmore\n");
  write(root, "src/new.txt", "new\n");
  return root;
}

function run(cwd, ...args) {
  // --execute commits through the script's own git: give it an identity, CI has none.
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

function snapshot(root) {
  return {
    refs: git(root, "for-each-ref", "--format=%(refname) %(objectname)"),
    index: git(root, "diff", "--cached", "--name-only"),
    status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
  };
}

test("prepare suggests units grouped by top-level folder and kind of change", () => {
  const root = repo();

  const prepared = run(root, "--prepare").json;

  assert.equal(prepared.status, "ready");
  assert.deepEqual(
    prepared.changes.map((change) => change.path),
    ["README.md", "docs/old.md", "src/a.txt", "src/b.txt", "src/new.txt"],
  );
  assert.deepEqual(prepared.suggestedUnits, [
    { ordinals: [0], folder: ".", change: "modified" },
    { ordinals: [1], folder: "docs", change: "deleted" },
    { ordinals: [2, 3], folder: "src", change: "modified" },
    { ordinals: [4], folder: "src", change: "added" },
  ]);
});

test("author-intent takes the units as flags and commits them in four calls", () => {
  const root = repo();
  const prepared = run(root, "--prepare").json;

  const authored = run(
    root,
    "--author-intent",
    "--handle",
    prepared.handle,
    "--unit",
    "0,1",
    "--title",
    "docs(readme): describe two",
    "--unit",
    "2,3,4",
    "--title",
    "feat(src): add new",
    "--body",
    "Adds new.txt next to a and b.",
  );
  const sealed = run(root, "--seal", "--handle", authored.json.authoredHandle);
  const executed = run(root, "--execute", "--handle", sealed.json.executeHandle);

  assert.equal(authored.status, 0, JSON.stringify(authored.json));
  assert.equal(authored.json.status, "authored");
  assert.equal(sealed.json.status, "sealed");
  assert.equal(executed.json.status, "success");
  assert.deepEqual(
    executed.json.completed.map((commit) => commit.title),
    ["docs(readme): describe two", "feat(src): add new"],
  );
  assert.equal(git(root, "log", "-1", "--format=%B").trim(), "feat(src): add new\n\nAdds new.txt next to a and b.");
  assert.equal(git(root, "status", "--porcelain"), "");
});

for (const [name, args] of Object.entries({
  "the removed encoder": (handle) => ["--encode-author-intent", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y"],
  "the removed Base64URL payload": (handle) => ["--author-intent", "--handle", handle, "--payload-b64url", "e30"],
})) {
  test(`${name} is rejected as invalid-cli and leaves the repository unchanged`, () => {
    const root = repo();
    const prepared = run(root, "--prepare").json;
    const before = snapshot(root);

    const result = run(root, ...args(prepared.handle));

    assert.equal(result.status, 1);
    assert.equal(result.json.error.code, "invalid-cli");
    assert.deepEqual(snapshot(root), before);
  });
}

test("author-intent without a title after a unit is invalid-cli and keeps the handle correctable", () => {
  const root = repo();
  const prepared = run(root, "--prepare").json;

  const broken = run(root, "--author-intent", "--handle", prepared.handle, "--unit", "0,1,2,3,4");
  const fixed = run(root, "--author-intent", "--handle", prepared.handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y");

  assert.equal(broken.status, 1);
  assert.equal(broken.json.error.code, "invalid-cli");
  assert.equal(fixed.json.status, "authored");
});

test("the skill and its agent describe four calls, suggested units and no encoder", () => {
  for (const text of [skill, agent]) {
    assert.doesNotMatch(text, /encode-author-intent|payload-b64url|Base64URL|encode author intent/i);
  }
  assert.match(skill, /suggestedUnits/);
  assert.match(skill, /`--author-intent --handle <prepare-handle> \[--branch-name <name>\] --unit <comma-ordinals> --title <title>/);
  assert.match(agent, /suggested units/);
});

for (const [name, args] of Object.entries({
  "--seal": (handle) => ["--author-intent", "--seal", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y"],
  "--prepare": (handle) => ["--author-intent", "--prepare", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y"],
  "a duplicate --author-intent": (handle) => ["--author-intent", "--author-intent", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y"],
  "a duplicate --handle": (handle) => ["--author-intent", "--handle", handle, "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y"],
  "--title before --unit": (handle) => ["--author-intent", "--handle", handle, "--title", "feat(x): y", "--unit", "0,1,2,3,4"],
})) {
  test(`author-intent with ${name} is invalid-cli and leaves the repository unchanged`, () => {
    const root = repo();
    const { handle } = run(root, "--prepare").json;
    const before = snapshot(root);

    const result = run(root, ...args(handle));

    assert.equal(result.status, 1);
    assert.equal(result.json.error.code, "invalid-cli");
    assert.deepEqual(snapshot(root), before);
  });
}

test("an exact author replay is idempotent and a different intent is author-exclusive", () => {
  const root = repo();
  const { handle } = run(root, "--prepare").json;
  const args = ["--author-intent", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y"];

  const first = run(root, ...args).json;
  const replay = run(root, ...args).json;
  const other = run(root, "--author-intent", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): z").json;

  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.equal(replay.authoredHandle, first.authoredHandle);
  assert.equal(other.error.code, "author-exclusive");
});

test("a second invalid author attempt consumes the handle", () => {
  const root = repo();
  const { handle } = run(root, "--prepare").json;

  const outOfRange = run(root, "--author-intent", "--handle", handle, "--unit", "0,1,2,3,4,5", "--title", "feat(x): y").json;
  const badTitle = run(root, "--author-intent", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "bad").json;
  const valid = run(root, "--author-intent", "--handle", handle, "--unit", "0,1,2,3,4", "--title", "feat(x): y").json;

  assert.equal(outOfRange.error.code, "coverage-mismatch");
  assert.equal(badTitle.error.code, "invalid-intent");
  assert.equal(valid.error.code, "handle-unavailable");
});
