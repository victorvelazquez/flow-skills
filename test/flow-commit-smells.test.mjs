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
const SMELL_HINT =
  "Remove each debugger statement and handle or rethrow the error in each empty catch, then run /flow-commit again.";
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

function write(root, name, content) {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), content);
}

function repo(files = {}, { ignoreEnv = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fc-smells-")));
  git(root, "init", "-q", "-b", "work");
  write(root, "a.txt", "one\n");
  if (ignoreEnv) write(root, ".gitignore", ".env\n");
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

function prepare(root) {
  const result = spawnSync(process.execPath, [script, "--prepare"], {
    cwd: root,
    encoding: "utf8",
  });
  return { ...result, json: JSON.parse(result.stdout) };
}

function assertBlocked(root, code) {
  const head = git(root, "rev-parse", "HEAD");
  const status = git(root, "status", "--porcelain");
  const result = prepare(root);
  assert.equal(result.status, 1);
  assert.equal(result.json.status, "blocked");
  assert.equal(result.json.error.code, code);
  assert.equal(Object.hasOwn(result.json, "handle"), false);
  assert.equal(git(root, "rev-parse", "HEAD"), head);
  assert.equal(git(root, "diff", "--cached", "--name-only"), "");
  assert.equal(git(root, "status", "--porcelain"), status);
  return result.json.error;
}

test("a new debugger statement blocks with code-smell-blocked at file:line", () => {
  const root = repo({ "a.js": "export const a = 1;\n" });
  write(root, "a.js", "export const a = 1;\ndebugger;\n");
  const error = assertBlocked(root, "code-smell-blocked");
  assert.equal(
    error.message,
    "Blocking code smells in the prepared changes: a.js:2 (debugger-statement).",
  );
  assert.equal(error.hint, SMELL_HINT);
});

test("a new empty catch blocks, also in C#", () => {
  const root = repo();
  write(root, "web.ts", "try { go(); } catch (err) {}\n");
  write(root, "Svc.cs", "try\n{\n    Go();\n}\ncatch (Exception)\n{\n}\n");
  const error = assertBlocked(root, "code-smell-blocked");
  assert.equal(
    error.message,
    "Blocking code smells in the prepared changes: Svc.cs:5 (empty-catch), web.ts:1 (empty-catch).",
  );
});

test("a debugger statement already in HEAD does not block an unrelated change", () => {
  const root = repo({ "a.js": "debugger;\n" });
  write(root, "a.js", "debugger;\nexport const ok = true;\n");
  const result = prepare(root);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "ready");
  assert.equal(Object.hasOwn(result.json, "warnings"), false);
});

test("non-blocking smells are warnings with file:line and a debt draft", () => {
  const root = repo();
  write(root, "a.js", "export const wait = () => sleep(37);\n");
  const result = prepare(root);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "ready");
  assert.ok(result.json.handle);
  assert.equal(result.json.warnings.length, 1);
  const [warning] = result.json.warnings;
  assert.equal(warning.code, "code-smell");
  assert.equal(warning.rule, "magic-number");
  assert.equal(warning.path, "a.js");
  assert.equal(warning.line, 1);
  assert.equal(
    warning.message,
    "a.js:1 (magic-number): A magic number is used instead of a named constant.",
  );
  assert.equal(warning.draft.schema, "flow-debt-draft/v1");
  assert.equal(warning.draft.producer.reference, "flow-refactor:magic-number:a.js:1");
});

test("smell warnings follow the existing env-not-ignored warning", () => {
  const root = repo({}, { ignoreEnv: false });
  write(root, "a.js", "// TODO: retry later\n");
  const result = prepare(root);
  assert.equal(result.json.status, "ready");
  assert.deepEqual(result.json.warnings[0], ENV_WARNING);
  assert.equal(result.json.warnings[1].rule, "todo-without-task");
  assert.equal(result.json.warnings.length, 2);
});

test("a clean change has no warnings key", () => {
  const root = repo();
  write(root, "a.js", "export const ok = true;\n");
  write(root, "Program.cs", "namespace App;\n\npublic static class Program\n{\n    public static int Main() => Run();\n}\n");
  const result = prepare(root);
  assert.equal(result.json.status, "ready");
  assert.equal(Object.hasOwn(result.json, "warnings"), false);
});

test("an invalid .flow/refactor.json blocks with refactor-config-invalid", () => {
  const root = repo();
  write(root, ".flow/refactor.json", JSON.stringify({ schema: "flow-refactor-config/v1", limits: { nesting: -1 } }));
  write(root, "a.js", "export const ok = true;\n");
  const error = assertBlocked(root, "refactor-config-invalid");
  assert.equal(error.message, ".flow/refactor.json limit nesting must be a positive integer.");
});

test("the secret gate still runs first", () => {
  const root = repo();
  const value = ["AK", "IA", "Z7QH3KD2NB5XW4LP"].join("");
  write(root, "a.js", `debugger;\nconst id = "${value}";\n`);
  assertBlocked(root, "secret-detected");
});

test("a moved file keeps its existing debugger and empty catch without blocking", () => {
  const root = repo({ "a.js": "debugger;\ntry { go(); } catch (e) {}\nexport const a = true;\n" });
  fs.renameSync(path.join(root, "a.js"), path.join(root, "b.js"));
  const result = prepare(root);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "ready");
  assert.equal(Object.hasOwn(result.json, "warnings"), false);
});

test("a moved file still blocks on a debugger added while moving it", () => {
  const root = repo({ "a.js": "export const a = true;\n" });
  fs.rmSync(path.join(root, "a.js"));
  write(root, "b.js", "export const a = true;\ndebugger;\n");
  const error = assertBlocked(root, "code-smell-blocked");
  assert.equal(error.message, "Blocking code smells in the prepared changes: b.js:2 (debugger-statement).");
});

test("an empty catch whose closing brace is the only added line blocks", () => {
  const root = repo({ "a.js": "try {\n  go();\n} catch (e) {\n  log(e);\n  }\n" });
  write(root, "a.js", "try {\n  go();\n} catch (e) {\n}\n");
  const error = assertBlocked(root, "code-smell-blocked");
  assert.equal(error.message, "Blocking code smells in the prepared changes: a.js:3 (empty-catch).");
});

test("C# generated files and bin/obj are skipped", () => {
  const root = repo();
  write(root, "Form1.Designer.cs", "try { } catch { }\n");
  write(root, "obj/y.cs", "try { } catch {}\n");
  assert.equal(prepare(root).json.status, "ready");
});

test("files the smell rules do not know are reported as not covered, after the smells, never blocking", () => {
  const root = repo();
  write(root, "a.js", "// TODO: retry later\n");
  write(root, "App.csproj", "<Project />\n");
  write(root, "packages.lock.json", "{}\n");
  write(root, "obj/x.json", "{}\n");
  write(root, "Form1.Designer.cs", "partial class Form1 {}\n");
  const result = prepare(root);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "ready");
  assert.equal(result.json.warnings[0].rule, "todo-without-task");
  assert.deepEqual(result.json.warnings[1], {
    code: "smells-not-covered",
    message: "The code-smell rules do not cover 2 files (no cubierto): App.csproj, packages.lock.json.",
  });
  assert.equal(result.json.warnings.length, 2);
});

test("the not-covered warning lists 20 files and counts the rest", () => {
  const root = repo();
  for (let i = 0; i < 22; i++) write(root, `d${String(i).padStart(2, "0")}.xml`, "<a/>\n");
  const [warning] = prepare(root).json.warnings;
  assert.equal(warning.code, "smells-not-covered");
  assert.match(warning.message, /^The code-smell rules do not cover 22 files \(no cubierto\): d00\.xml, .*, d19\.xml and 2 more\.$/);
});

test("a debugger already in a HEAD file over 1 MB does not block", () => {
  const filler = "export const value = true;\n".repeat(60000);
  const root = repo({ "big.js": `debugger;\n${filler}` });
  write(root, "big.js", `debugger;\n${filler}export const more = true;\n`);
  const result = prepare(root);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "ready");
});

test("smell warnings are capped at 50 plus one truncation warning", () => {
  const root = repo();
  write(root, "a.js", Array.from({ length: 60 }, (_, i) => `// TODO: item ${i}`).join("\n") + "\n");
  const result = prepare(root);
  assert.equal(result.json.status, "ready");
  assert.equal(result.json.warnings.length, 51);
  assert.equal(result.json.warnings[49].code, "code-smell");
  assert.deepEqual(result.json.warnings[50], {
    code: "code-smell-truncated",
    message: "10 more code smells are not listed: run /flow-refactor for the full report.",
  });
});

test("an invalid .flow/refactor.json does not block a noop prepare", () => {
  const root = repo({ ".flow/refactor.json": "{" });
  const result = prepare(root);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "noop");
});

test("an empty catch inside a string or a comment does not block", () => {
  const root = repo();
  write(root, "fixture.test.js", 'write("a.js", "try { go(); } catch (err) {}\\n");\n// try { go(); } catch {}\n');
  write(root, "Fixture.cs", 'var text = "try { } catch { }";\n');
  const result = prepare(root);
  assert.equal(result.status, 0);
  assert.equal(result.json.status, "ready");
});
