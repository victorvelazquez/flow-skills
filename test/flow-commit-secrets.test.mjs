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

// Every fixture is assembled at runtime so this repository never contains a
// string the secret gate would flag.
const join = (...parts) => parts.join("");
const AWS = join("AK", "IA", "Z7QH3KD2NB5XW4LP");
const GITHUB = join("gh", "p_", "aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY3zA5");
const GITHUB_PAT = join("github", "_pat_", "11ABCDEFG0", "aBcDeFgHiJkLmNoPqRsTuV");
const ANTHROPIC = join("sk-", "ant-", "api03-", "Xy9Kq2Lm8Np4Rs6Tv0Wz3Ab5Cd7Ef1Gh");
const OPENAI = join("sk-", "proj-", "Q1w2E3r4T5y6U7i8O9p0A1s2D3f4G5h6");
const SLACK = join("xo", "xb-", "1234567890-0987654321-AbCdEfGhIjKlMnOp");
const PEM_BODY = "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ";
const PEM = join(
  "-----BEGIN ",
  "OPENSSH PRIVATE KEY-----\n",
  PEM_BODY,
  "\n-----END ",
  "OPENSSH PRIVATE KEY-----\n",
);
const ENV_VALUE = "Sup3rS3cretValue";
const ENV_FILE = join(".", "env");
const ENV_WARNING = {
  code: "env-not-ignored",
  message: ".gitignore does not cover .env: add it so local secrets never reach a commit.",
};

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function repo(files = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fc-secrets-")));
  git(root, "init", "-q", "-b", "work");
  write(root, "a.txt", "one\n");
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

function write(root, name, content) {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), content);
}

function prepare(root) {
  const result = spawnSync(process.execPath, [script, "--prepare"], {
    cwd: root,
    encoding: "utf8",
  });
  return { ...result, json: JSON.parse(result.stdout) };
}

function assertBlocked(root, value, locations) {
  const head = git(root, "rev-parse", "HEAD");
  const result = prepare(root);
  assert.equal(result.status, 1);
  assert.equal(result.json.status, "blocked");
  assert.equal(result.json.error.code, "secret-detected");
  assert.equal(
    result.json.error.hint,
    "Remove each secret from the file, or stop tracking the file, then run /flow-commit again.",
  );
  for (const location of locations) assert.ok(result.json.error.message.includes(location), location);
  assert.equal(result.stdout.includes(value), false, "stdout leaks the secret");
  assert.equal(result.stderr.includes(value), false, "stderr leaks the secret");
  assert.equal(Object.hasOwn(result.json, "handle"), false);
  assert.equal(git(root, "rev-parse", "HEAD"), head);
  assert.equal(git(root, "diff", "--cached", "--name-only"), "");
  return result.json.error.message;
}

const cases = [
  ["aws-access-key-id", "config.js", `const id = "${AWS}";\n`, AWS, 1],
  ["github-token", "ci.sh", `echo start\nTOKEN=${GITHUB}\n`, GITHUB, 2],
  ["github-token", "ci2.sh", `x\ny\nGH=${GITHUB_PAT}\n`, GITHUB_PAT, 3],
  ["anthropic-api-key", "llm.ts", `key: "${ANTHROPIC}"\n`, ANTHROPIC, 1],
  ["openai-api-key", "llm.py", `\nclient = OpenAI(api_key="${OPENAI}")\n`, OPENAI, 2],
  ["slack-token", "notify.js", `const t = '${SLACK}';\n`, SLACK, 1],
  ["private-key", "keys/id_ed25519", `\n${PEM}`, PEM_BODY, 2],
  ["env-secret-assignment", ENV_FILE, `DB_HOST=localhost\nDB_PASSWORD=${ENV_VALUE}\n`, ENV_VALUE, 2],
];

for (const [rule, file, content, value, line] of cases) {
  test(`blocks a new ${rule} in ${file} at file:line without showing it`, () => {
    const root = repo();
    write(root, file, content);
    const message = assertBlocked(root, value, [`${file}:${line} (${rule})`]);
    assert.equal(message.includes(content.trim()), false);
  });
}

test("blocks a secret added to a tracked file and lists every location", () => {
  const root = repo({ "src/app.js": "export const a = 1;\n" });
  write(root, "src/app.js", `export const a = 1;\nconst k = "${AWS}";\n`);
  write(root, "notify.js", `const t = '${SLACK}';\n`);
  assertBlocked(root, AWS, ["notify.js:1 (slack-token)", "src/app.js:2 (aws-access-key-id)"]);
});

test("look-alikes, placeholders and example env files do not block", () => {
  const root = repo({ ".gitignore": `${ENV_FILE}\n` });
  write(
    root,
    "notes.md",
    [
      join("AK", "IA", "SHORT1"),
      join("sk-", "ant-", "short"),
      join("sk-", "abcdefghijklmnopqrstuvwxyz"),
      join("-----BEGIN ", "PUBLIC KEY-----"),
      "",
    ].join("\n"),
  );
  write(root, `${ENV_FILE}.example`, `API_TOKEN=Real1Value\n`);
  write(root, join(ENV_FILE, ".local"), "API_TOKEN=\nAPP_SECRET= # fill me\nDB_PASSWORD=${DB_PASSWORD}\nDB_HOST=localhost\n");
  const result = prepare(root);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.json.status, "ready");
});

test("github-token and slack-token look-alikes do not block", () => {
  const root = repo();
  write(
    root,
    "notes.md",
    [
      join("gh", "p_", "shortToken123"),
      join("gh", "x_", "abcdefghijklmnopqrstuvwxyz0123456789AB"),
      join("github", "_pat_", "short1"),
      join("xo", "xb-", "abcdefghijklmnop"),
      join("xo", "xq-", "1234567890abcdef"),
      "",
    ].join("\n"),
  );
  const result = prepare(root);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.json.status, "ready");
});

test("a secret already in HEAD does not block an unrelated edit, a new copy does", () => {
  const root = repo({ "legacy.js": `const k = "${AWS}";\n` });
  write(root, "legacy.js", `const k = "${AWS}";\nconst other = 2;\n`);
  assert.equal(prepare(root).json.status, "ready");
  write(root, "legacy.js", `const k = "${AWS}";\nconst again = "${AWS}";\n`);
  assertBlocked(root, AWS, ["legacy.js:2 (aws-access-key-id)"]);
});

test("replacing the material of a private key already in HEAD blocks", () => {
  const root = repo({ id: PEM });
  const replaced = PEM.replace(PEM_BODY, "QW5vdGhlcktleU1hdGVyaWFsVGhhdElzTmV3MTIz");
  write(root, "id", replaced);
  assertBlocked(root, "QW5vdGhlcktleU1hdGVyaWFsVGhhdElzTmV3MTIz", ["id:1 (private-key)"]);
});

test("removing a key's END line and changing its body still blocks", () => {
  const root = repo({ "k.txt": PEM });
  const body = "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZX";
  write(root, "k.txt", join("-----BEGIN ", "OPENSSH PRIVATE KEY-----\n", body, "\n"));
  assertBlocked(root, body, ["k.txt:1 (private-key)"]);
});

test("a bare private key header already in HEAD does not block edits below it", () => {
  const header = join("-----BEGIN ", "PRIVATE KEY-----");
  const root = repo({ "README.md": `Never commit ${header}\nintro\n` });
  write(root, "README.md", `Never commit ${header}\nintro\nmore\n`);
  assert.equal(prepare(root).json.status, "ready");
});

test("binary files and deletions are not scanned", () => {
  const root = repo({ "old.js": `const k = "${AWS}";\n` });
  fs.writeFileSync(path.join(root, "blob.bin"), Buffer.concat([Buffer.from([0]), Buffer.from(AWS)]));
  fs.rmSync(path.join(root, "old.js"));
  const result = prepare(root);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.json.status, "ready");
});

test("warns when .gitignore does not cover .env, without blocking", () => {
  const root = repo();
  write(root, "a.txt", "changed\n");
  const ready = prepare(root);
  assert.equal(ready.status, 0);
  assert.equal(ready.json.status, "ready");
  assert.deepEqual(ready.json.warnings, [
    ENV_WARNING,
    { code: "smells-not-covered", message: "The code-smell rules do not cover 1 file (no cubierto): a.txt." },
  ]);
  git(root, "checkout", "--", "a.txt");
  const noop = prepare(root);
  assert.equal(noop.json.status, "noop");
  assert.deepEqual(noop.json.warnings, [ENV_WARNING]);
});

test("no warnings key when .gitignore covers .env", () => {
  const root = repo({ ".gitignore": `node_modules/\n${ENV_FILE}*\n` });
  write(root, "a.js", "export const ok = true;\n");
  const result = prepare(root);
  assert.equal(result.json.status, "ready");
  assert.equal(Object.hasOwn(result.json, "warnings"), false);
});
