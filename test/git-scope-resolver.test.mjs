import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const flowUi = path.join(root, "scripts", "flow-ui.mjs");
const scopeModule = pathToFileURL(path.join(root, "scripts", "lib", "scope.mjs")).href;

// FS57b: these files used to carry their own copy of the git scope chain.
const FORMER_COPIES = ["scripts/lib/scope.mjs", "scripts/flow-ui.mjs"];

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

function write(dir, file, content = "x\n") {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

// A repo on `main` with one commit holding `files`.
function repo(files = ["README.md"]) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fs57b-")));
  git(dir, "init", "-q", "-b", "main");
  for (const file of files) write(dir, file);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

function commit(dir, file) {
  write(dir, file);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", file);
}

function ui(dir, ...args) {
  const result = spawnSync(process.execPath, [flowUi, ...args], { cwd: dir, encoding: "utf8" });
  return { status: result.status, stderr: result.stderr, json: JSON.parse(result.stdout) };
}

// flow-refactor's scope, resolved in `dir` as flow-refactor does from its own cwd.
function refactorScope(dir, flags) {
  const code = `import { getScopeInfo } from ${JSON.stringify(scopeModule)};
process.stdout.write(JSON.stringify(getScopeInfo(JSON.parse(process.argv[1]))));`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", code, JSON.stringify(flags)], {
    cwd: dir,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return { stderr: result.stderr, scope: JSON.parse(result.stdout) };
}

test("the former copies list git changes only through git-scope, without a shell", () => {
  for (const file of FORMER_COPIES) {
    const source = fs.readFileSync(path.join(root, file), "utf8");

    assert.doesNotMatch(source, /\b(runSafe|execSync)\b/, `${file} still runs commands through a shell`);
    assert.doesNotMatch(source, /--name-only/, `${file} still builds its own list of changes`);
    assert.match(source, /from "\.{1,2}\/(lib\/)?git-scope\.mjs"/, `${file} does not import git-scope`);
  }
});

test("flow-ui ignores an unsafe --since ref instead of running it in a shell", () => {
  const dir = repo();

  const result = ui(dir, "--scope", "--since", "HEAD&echo pwned>pwned");

  assert.equal(result.status, 0);
  assert.match(result.stderr, /WARNING: ignoring unsafe --since ref 'HEAD&echo pwned>pwned'/);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith("pwned")), []);
});

test("flow-ui lists a non-ASCII file name exactly as it is on disk", () => {
  const dir = repo();
  write(dir, "src/página.tsx");

  const result = ui(dir, "--scope", "--working-tree");

  assert.deepEqual(result.json.files, ["src/página.tsx"]);
  assert.equal(result.json.detectionMethod, "git-working-tree");
});

test("flow-refactor lists a non-ASCII file name exactly as it is on disk", () => {
  const dir = repo();
  write(dir, "src/acción.mjs");

  const { scope } = refactorScope(dir, {});

  assert.deepEqual(scope.files, ["src/acción.mjs"]);
  assert.equal(scope.detectionMethod, "git-working-tree");
});

test("flow-ui keeps its staged, since and last-commit scopes", () => {
  const dir = repo();
  git(dir, "checkout", "-q", "-b", "feature");
  commit(dir, "src/a.tsx");
  write(dir, "src/b.tsx");
  git(dir, "add", "src/b.tsx");

  const staged = ui(dir, "--scope", "--staged").json;
  const since = ui(dir, "--scope", "--since", "main").json;
  git(dir, "commit", "-q", "-m", "b");
  const last = ui(dir, "--scope").json;

  assert.deepEqual([staged.detectionMethod, staged.files], ["git-staged", ["src/b.tsx"]]);
  assert.deepEqual([since.detectionMethod, since.files], ["git-since-main", ["src/a.tsx"]]);
  assert.deepEqual([last.detectionMethod, last.files], ["git-diff-head", ["src/b.tsx"]]);
});

test("flow-refactor keeps its since, last-commit and unsafe-ref behaviour", () => {
  const dir = repo();
  git(dir, "checkout", "-q", "-b", "feature");
  commit(dir, "src/a.mjs");

  const since = refactorScope(dir, { since: "main" }).scope;
  const autoBase = refactorScope(dir, { since: true }).scope;
  const last = refactorScope(dir, {}).scope;
  const unsafe = refactorScope(dir, { since: "main;rm" });

  assert.deepEqual([since.detectionMethod, since.files], ["git-since-main", ["src/a.mjs"]]);
  assert.deepEqual([autoBase.detectionMethod, autoBase.files], ["git-since-main", ["src/a.mjs"]]);
  assert.deepEqual([last.detectionMethod, last.files], ["git-diff-head", ["src/a.mjs"]]);
  assert.match(unsafe.stderr, /WARNING: ignoring unsafe --since ref 'main;rm'/);
  assert.equal(unsafe.scope.detectionMethod, "git-diff-head");
});
