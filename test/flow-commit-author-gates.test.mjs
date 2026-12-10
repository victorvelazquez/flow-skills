import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "scripts",
  "flow-commit.mjs",
);

const PROTECTED = ["main", "master", "dev", "develop", "development"];

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function repo(branch) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fc-gates-")));
  git(root, "init", "-q", "-b", branch);
  fs.writeFileSync(path.join(root, "a.txt"), "one\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  fs.writeFileSync(path.join(root, "a.txt"), "one\ntwo\n");
  return root;
}

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd,
    encoding: "utf8",
  });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

function author(root, title, branchName) {
  const prepared = run(root, "--prepare").json;
  assert.equal(prepared.status, "ready");
  const intent = {
    schema: "flow-commit/author-intent-v1",
    units: [{ ordinals: [0], title }],
    ...(branchName === undefined ? {} : { branchName }),
  };
  const payload = Buffer.from(canonical(intent)).toString("base64url");
  return run(root, "--author-intent", "--handle", prepared.handle, "--payload-b64url", payload);
}

function snapshot(root) {
  return {
    refs: git(root, "for-each-ref", "--format=%(refname) %(objectname)"),
    head: git(root, "symbolic-ref", "HEAD"),
    index: git(root, "diff", "--cached", "--name-only"),
    status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
    file: fs.readFileSync(path.join(root, "a.txt"), "utf8"),
  };
}

for (const title of [
  "feat(x): y",
  "fix(flow-commit)!: refuse staged files",
  "chore(a.b/c_d-e): ok",
  `docs(x): ${"y".repeat(256 - "docs(x): ".length)}`,
]) {
  test(`TITLE accepts ${JSON.stringify(title.slice(0, 40))}`, () => {
    const { status, json } = author(repo("work"), title);
    assert.equal(status, 0);
    assert.equal(json.status, "authored");
    assert.match(json.authoredHandle, /^a3\./);
  });
}

for (const title of [
  "Feat(x): y",
  "feat: y",
  "feat(): y",
  "feat(X): y",
  "feat(x):y",
  "feat(x): ",
  "feat(x)! y",
  "feat(x): y\nmore",
  "feat(x): y\r",
  ` feat(x): y`,
  `docs(x): ${"y".repeat(257 - "docs(x): ".length)}`,
]) {
  test(`TITLE rejects ${JSON.stringify(title.slice(0, 40))} and leaves the repository unchanged`, () => {
    const root = repo("work");
    const before = snapshot(root);
    const { status, json } = author(root, title);
    assert.equal(status, 1);
    assert.equal(json.status, "author-invalid");
    assert.equal(json.error.code, "invalid-intent");
    assert.equal(json.error.message, "Intent unit 1 violates strict authoring rules.");
    assert.deepEqual(snapshot(root), before);
  });
}

for (const branch of PROTECTED) {
  test(`PROTECTED_BRANCHES marks ${branch} protected and requires branchName`, () => {
    const root = repo(branch);
    assert.equal(run(root, "--prepare").json.protected, true);
    const before = snapshot(root);
    const { status, json } = author(root, "feat(x): y");
    assert.equal(status, 1);
    assert.equal(json.status, "author-invalid");
    assert.equal(json.error.code, "protected-branch");
    assert.equal(json.error.message, "Prepared protected branch requires a create branch action.");
    assert.deepEqual(snapshot(root), before);
  });
}

test("a protected branch with branchName is authored without creating the branch yet", () => {
  const root = repo("main");
  const before = snapshot(root);
  const { status, json } = author(root, "feat(x): y", "feat/x");
  assert.equal(status, 0);
  assert.equal(json.status, "authored");
  assert.deepEqual(snapshot(root), before);
});

for (const branch of ["work", "main-feature", "Main", "feature/main"]) {
  test(`PROTECTED_BRANCHES does not cover ${branch}, which refuses branchName`, () => {
    const root = repo(branch);
    assert.equal(run(root, "--prepare").json.protected, false);
    assert.equal(author(root, "feat(x): y").json.status, "authored");
    const before = snapshot(root);
    const { status, json } = author(root, "feat(x): y", "feat/x");
    assert.equal(status, 1);
    assert.equal(json.status, "author-invalid");
    assert.equal(json.error.code, "invalid-intent");
    assert.equal(json.error.message, "Intent document violates strict authoring rules.");
    assert.deepEqual(snapshot(root), before);
  });
}
