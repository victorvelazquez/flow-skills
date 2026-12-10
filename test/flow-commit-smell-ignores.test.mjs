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
const TITLE = "feat(a): wait";
const REASON = "The delay is a documented protocol constant.";
const IGNORE = { path: "a.js", line: 1, rule: "magic-number", reason: REASON };
const IGNORE_MESSAGE =
  "Intent smellIgnores entry 1 must match a code-smell warning of this prepare, once, with a one-line reason of at most 500 characters.";

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

// One prepared change, a.js, with one magic-number warning at a.js:1.
function repo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fc-ignores-")));
  git(root, "init", "-q", "-b", "work");
  fs.writeFileSync(path.join(root, "a.txt"), "one\n");
  fs.writeFileSync(path.join(root, ".gitignore"), ".env\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  fs.writeFileSync(path.join(root, "a.js"), "export const wait = () => sleep(37);\n");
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

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}

function prepare(root) {
  const prepared = run(root, "--prepare").json;
  assert.equal(prepared.status, "ready");
  assert.deepEqual(
    prepared.warnings.map(({ code, path: file, line, rule }) => ({ code, file, line, rule })),
    [{ code: "code-smell", file: "a.js", line: 1, rule: "magic-number" }],
  );
  return prepared.handle;
}

function author(root, handle, smellIgnores) {
  const intent = {
    schema: "flow-commit/author-intent-v1",
    units: [{ ordinals: [0], title: TITLE }],
    ...(smellIgnores === undefined ? {} : { smellIgnores }),
  };
  const payload = Buffer.from(canonical(intent)).toString("base64url");
  return run(root, "--author-intent", "--handle", handle, "--payload-b64url", payload);
}

function snapshot(root) {
  return {
    refs: git(root, "for-each-ref", "--format=%(refname) %(objectname)"),
    head: git(root, "symbolic-ref", "HEAD"),
    index: git(root, "diff", "--cached", "--name-only"),
    status: git(root, "status", "--porcelain=v1", "--untracked-files=all"),
  };
}

function store(handle) {
  return path.join(os.tmpdir(), `flow-commit-${handle.split(".")[1]}`);
}

test("a valid smell ignore is sealed and reported as ignoredSmells", () => {
  const root = repo();
  const authored = author(root, prepare(root), [IGNORE]);
  assert.equal(authored.status, 0);
  assert.equal(authored.json.status, "authored");
  const sealed = run(root, "--seal", "--handle", authored.json.authoredHandle);
  assert.equal(sealed.status, 0);
  assert.equal(sealed.json.status, "sealed");
  assert.deepEqual(sealed.json.ignoredSmells, [IGNORE]);
  const result = run(root, "--execute", "--handle", sealed.json.executeHandle);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "success");
  assert.deepEqual(result.json.ignoredSmells, [IGNORE]);
  assert.equal(result.json.completed[0].title, TITLE);
  assert.equal(git(root, "status", "--porcelain"), "");
});

test("a 500-character reason is accepted", () => {
  const root = repo();
  const authored = author(root, prepare(root), [{ ...IGNORE, reason: "r".repeat(500) }]);
  assert.equal(authored.json.status, "authored");
});

test("an intent without smellIgnores reports no ignoredSmells", () => {
  const root = repo();
  const authored = author(root, prepare(root));
  assert.equal(authored.json.status, "authored");
  const sealed = run(root, "--seal", "--handle", authored.json.authoredHandle);
  assert.equal(Object.hasOwn(sealed.json, "ignoredSmells"), false);
  const result = run(root, "--execute", "--handle", sealed.json.executeHandle);
  assert.equal(result.json.status, "success");
  assert.equal(Object.hasOwn(result.json, "ignoredSmells"), false);
});

test("the encoder carries --ignore-smell with its --reason", () => {
  const root = repo();
  const handle = prepare(root);
  const encoded = run(
    root,
    "--encode-author-intent",
    "--handle",
    handle,
    "--unit",
    "0",
    "--title",
    TITLE,
    "--ignore-smell",
    "a.js:1:magic-number",
    "--reason",
    REASON,
  );
  assert.equal(encoded.status, 0);
  assert.deepEqual(
    JSON.parse(Buffer.from(encoded.json.payloadB64url, "base64url").toString("utf8")).smellIgnores,
    [IGNORE],
  );
  const authored = run(root, "--author-intent", "--handle", handle, "--payload-b64url", encoded.json.payloadB64url);
  assert.equal(authored.json.status, "authored");
});

test("the encoder rejects --ignore-smell without a following --reason", () => {
  const root = repo();
  const encoded = run(
    root,
    "--encode-author-intent",
    "--handle",
    prepare(root),
    "--unit",
    "0",
    "--title",
    TITLE,
    "--ignore-smell",
    "a.js:1:magic-number",
  );
  assert.equal(encoded.status, 1);
  assert.equal(encoded.json.status, "author-invalid");
  assert.equal(encoded.json.error.code, "invalid-cli");
});

const invalid = {
  "a different line": [{ ...IGNORE, line: 2 }],
  "a different rule": [{ ...IGNORE, rule: "todo-without-task" }],
  "a different path": [{ ...IGNORE, path: "b.js" }],
  "a multiline reason": [{ ...IGNORE, reason: "first\nsecond" }],
  "a carriage return": [{ ...IGNORE, reason: "first\rsecond" }],
  "a tab": [{ ...IGNORE, reason: "first\tsecond" }],
  "an empty reason": [{ ...IGNORE, reason: "" }],
  "a blank reason": [{ ...IGNORE, reason: "   " }],
  "a 501-character reason": [{ ...IGNORE, reason: "r".repeat(501) }],
  "a duplicate entry": [IGNORE, { ...IGNORE, reason: "again" }],
  "an extra key": [{ ...IGNORE, until: "2027-01-01" }],
  "a missing reason": [{ path: "a.js", line: 1, rule: "magic-number" }],
  "a string line": [{ ...IGNORE, line: "1" }],
  "a numeric reason": [{ ...IGNORE, reason: 5 }],
};

for (const [name, smellIgnores] of Object.entries(invalid)) {
  test(`smellIgnores with ${name} is invalid-intent and leaves the repository unchanged`, () => {
    const root = repo();
    const before = snapshot(root);
    const { status, json } = author(root, prepare(root), smellIgnores);
    assert.equal(status, 1);
    assert.equal(json.status, "author-invalid");
    assert.equal(json.error.code, "invalid-intent");
    assert.equal(
      json.error.message,
      name === "a duplicate entry" ? IGNORE_MESSAGE.replace("entry 1", "entry 2") : IGNORE_MESSAGE,
    );
    assert.equal(json.recovery, "Correct the structured author intent once and author again.");
    assert.deepEqual(snapshot(root), before);
  });
}

for (const [name, smellIgnores] of Object.entries({ "an empty list": [], "an object": IGNORE })) {
  test(`smellIgnores as ${name} is invalid-intent`, () => {
    const root = repo();
    const { status, json } = author(root, prepare(root), smellIgnores);
    assert.equal(status, 1);
    assert.equal(json.error.code, "invalid-intent");
    assert.equal(json.error.message, "Intent smellIgnores must be a non-empty list.");
  });
}

test("one invalid smell ignore leaves the handle correctable once", () => {
  const root = repo();
  const handle = prepare(root);
  assert.equal(author(root, handle, [{ ...IGNORE, line: 2 }]).json.error.code, "invalid-intent");
  const authored = author(root, handle, [IGNORE]);
  assert.equal(authored.json.status, "authored");
});

test("tampering with a sealed smell ignore fails with sealed-tamper", () => {
  const root = repo();
  const authored = author(root, prepare(root), [IGNORE]);
  const sealed = run(root, "--seal", "--handle", authored.json.authoredHandle).json;
  const file = path.join(store(sealed.executeHandle), "sealed.json");
  const document = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(document.request.intent.smellIgnores, [IGNORE]);
  document.request.intent.smellIgnores[0].reason = "changed after sealing";
  fs.writeFileSync(file, `${JSON.stringify(document)}\n`);
  const before = snapshot(root);
  const result = run(root, "--execute", "--handle", sealed.executeHandle);
  assert.equal(result.status, 1);
  assert.equal(result.json.error.code, "sealed-tamper");
  assert.equal(Object.hasOwn(result.json, "ignoredSmells"), false);
  assert.deepEqual(snapshot(root), before);
  assert.equal(fs.existsSync(store(sealed.executeHandle)), false);
});

test("tab, U+2028, string line and case-changed rule are invalid-intent without changes", () => {
  for (const bad of [
    { ...IGNORE, reason: "a\tb" },
    { ...IGNORE, reason: "a\u2028b" },
    { ...IGNORE, line: "1" },
    { ...IGNORE, rule: "Magic-number" },
  ]) {
    const root = repo();
    const handle = prepare(root);
    const before = snapshot(root);
    const result = author(root, handle, [bad]);
    assert.equal(result.status, 1);
    assert.equal(result.json.error.code, "invalid-intent");
    assert.equal(result.json.error.message, IGNORE_MESSAGE);
    assert.deepEqual(snapshot(root), before);
  }
});

test("the ignore reason is not persisted after execute", () => {
  const root = repo();
  const handle = prepare(root);
  const authored = author(root, handle, [IGNORE]);
  const sealed = run(root, "--seal", "--handle", authored.json.authoredHandle);
  assert.equal(run(root, "--execute", "--handle", sealed.json.executeHandle).json.status, "success");
  assert.equal(git(root, "log", "--all", "--format=%B").includes(REASON), false);
  assert.equal(fs.existsSync(store(handle)), false);
});
