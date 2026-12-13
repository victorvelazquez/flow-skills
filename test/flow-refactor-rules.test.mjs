import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "flow-refactor.mjs");

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

function write(root, name, content) {
  const file = path.join(root, ...name.split("/"));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// Commits `base` files, then writes `changes` to the working tree.
function repo(base, changes = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "flow-refactor-"));
  git(root, "init", "-q", "-b", "work");
  write(root, "keep.txt", "keep\n");
  for (const [name, content] of Object.entries(base)) write(root, name, content);
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "base");
  for (const [name, content] of Object.entries(changes)) write(root, name, content);
  return root;
}

function run(root, ...args) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { ...result, json: JSON.parse(result.stdout) };
}

const rulesOf = (report, file) =>
  report.json.findings
    .filter((finding) => !file || finding.path === file)
    .map((finding) => `${finding.rule}:${finding.line}`);

const lines = (count, make) => Array.from({ length: count }, (_, i) => make(i));

test("debugger statement is a blocking finding; a debugger-named identifier is not", () => {
  const root = repo({ "a.js": "export const a = 1;\n" }, {
    "a.js": "export const a = 1;\nfunction f() {\n  debugger;\n  const debuggerEnabled = false;\n}\n",
  });
  const report = run(root);
  assert.equal(report.status, 0);
  assert.deepEqual(rulesOf(report), ["debugger-statement:3"]);
  assert.equal(report.json.findings[0].severity, "error");
});

test("empty catch blocks on one or two lines and in C#; a handled catch is clean", () => {
  const root = repo({}, {
    "a.ts": "try { go(); } catch (err) {}\ntry {\n  go();\n} catch (e) {\n}\ntry { go(); } catch (e) { log(e); }\n",
    "b.cs": "try { Go(); }\ncatch (Exception) { }\n",
  });
  const report = run(root);
  assert.deepEqual(rulesOf(report, "a.ts"), ["empty-catch:1", "empty-catch:4"]);
  assert.deepEqual(rulesOf(report, "b.cs"), ["empty-catch:2"]);
  assert.ok(report.json.findings.every((finding) => finding.severity === "error"));
});

test("commented-out code is reported; an explanatory comment is not", () => {
  const root = repo({}, {
    "a.js": "// const x = compute(a);\n// Explains why the retry waits.\nexport const b = 2;\n",
  });
  assert.deepEqual(rulesOf(run(root)), ["commented-code:1"]);
});

test("magic numbers are reported outside named constants, strings and comments", () => {
  const root = repo({}, {
    "a.js": [
      "const MAX_RETRIES = 37;",
      "if (retries > 37) stop();",
      'const label = "version 37";',
      "// waits 37 seconds",
      "const half = total / 2;",
      "  retries: 37,",
      "if (/^[a-f0-9]{64}$/.test(id)) go();",
      "",
    ].join("\n"),
  });
  const report = run(root);
  assert.deepEqual(rulesOf(report), ["magic-number:2"]);
  assert.equal(report.json.findings[0].severity, "warning");
});

test("a function longer than 50 lines is reported; 50 lines is not", () => {
  const body = (count) => lines(count, (i) => `  const a${i} = b${i};`).join("\n");
  const root = repo({}, {
    "long.js": `function long() {\n${body(50)}\n}\n`,
    "ok.js": `function ok() {\n${body(48)}\n}\n`,
  });
  const report = run(root);
  assert.deepEqual(rulesOf(report, "long.js"), ["long-function:1"]);
  assert.deepEqual(rulesOf(report, "ok.js"), []);
});

test("nesting deeper than 4 levels inside a function is reported once", () => {
  const nest = (depth) => {
    const out = ["function f(a) {"];
    for (let d = 1; d <= depth; d += 1) out.push(`${"  ".repeat(d)}if (a) {`);
    out.push(`${"  ".repeat(depth + 1)}go();`);
    for (let d = depth; d >= 1; d -= 1) out.push(`${"  ".repeat(d)}}`);
    out.push("}", "");
    return out.join("\n");
  };
  const root = repo({}, { "deep.js": nest(5), "ok.js": nest(4) });
  const report = run(root);
  assert.deepEqual(rulesOf(report, "deep.js"), ["deep-nesting:6"]);
  assert.deepEqual(rulesOf(report, "ok.js"), []);
});

test("a file that grows past 300 lines is reported; editing an already large file in place is not", () => {
  const text = (count, tag) => lines(count, (i) => `export const v${i} = "${tag}";`).join("\n") + "\n";
  const root = repo(
    { "grow.js": text(290, "a"), "big.js": text(310, "a") },
    { "grow.js": text(310, "a"), "big.js": text(310, "a").replace('v5 = "a"', 'v5 = "b"') },
  );
  const report = run(root);
  assert.deepEqual(rulesOf(report, "grow.js"), ["large-file:291"]);
  assert.deepEqual(rulesOf(report, "big.js"), []);
});

test("a duplicated block of 6 lines is reported; 5 repeated lines are not", () => {
  const block = (count) => lines(count, (i) => `total += price${i} * qty${i};`).join("\n");
  const root = repo({}, {
    "dup.js": `${block(6)}\nreset();\n${block(6)}\n`,
    "ok.js": `${block(5)}\nreset();\n${block(5)}\n`,
  });
  const report = run(root);
  assert.deepEqual(rulesOf(report, "dup.js"), ["duplicate-block:8"]);
  assert.deepEqual(rulesOf(report, "ok.js"), []);
});

test("a TODO without a task reference is reported; one with a task reference is not", () => {
  const root = repo({}, {
    "a.py": "# TODO: handle retries\n# TODO(FS22b): handle retries\n# TODO #12 handle retries\nx = 1\n",
  });
  assert.deepEqual(rulesOf(run(root)), ["todo-without-task:1"]);
});

test("only changed lines count: smells already in HEAD are not reported", () => {
  const old = "function f() {\n  debugger;\n  if (x > 37) go();\n}\n";
  const root = repo({ "a.js": old }, { "a.js": `${old}export const ok = true;\n` });
  const report = run(root);
  assert.equal(report.json.status, "clean");
  assert.deepEqual(report.json.findings, []);
});

test("console output still reports debug-output and exits 0 with a draft per finding", () => {
  const root = repo({}, { "a.js": "console.log(value);\n" });
  const report = run(root);
  assert.equal(report.status, 0);
  assert.equal(report.json.schema, "flow-refactor-report/v1");
  assert.equal(report.json.status, "findings");
  assert.deepEqual(rulesOf(report), ["debug-output:1"]);
  assert.equal(report.json.drafts.length, 1);
  assert.equal(report.json.drafts[0].schema, "flow-debt-draft/v1");
  assert.equal(report.json.drafts[0].producer.reference, "flow-refactor:debug-output:a.js:1");
});

test("tests, docs and unknown file types get no warnings; blocking rules still apply to tests", () => {
  const root = repo({}, {
    "test/a.test.js": "assert.equal(sum(), 37);\ndebugger;\n",
    "README.md": "// TODO: write docs\nconst x = 37;\n",
    "data.csv": "debugger\n",
  });
  assert.deepEqual(rulesOf(run(root)), ["debugger-statement:2"]);
});

test(".flow/refactor.json overrides a limit", () => {
  const text = lines(310, (i) => `export const v${i} = 0;`).join("\n") + "\n";
  const root = repo(
    { ".flow/refactor.json": JSON.stringify({ schema: "flow-refactor-config/v1", limits: { fileLines: 400 } }) },
    { "grow.js": text },
  );
  assert.deepEqual(rulesOf(run(root)), []);
});

test("an invalid .flow/refactor.json is an error with exit 1", () => {
  for (const config of [
    "{",
    JSON.stringify({ schema: "flow-refactor-config/v1", limits: { fileLines: 0 } }),
    JSON.stringify({ schema: "flow-refactor-config/v1", limits: { colour: 3 } }),
    JSON.stringify({ schema: "other/v1", limits: {} }),
  ]) {
    const root = repo({ ".flow/refactor.json": config }, { "a.js": "debugger;\n" });
    const report = run(root);
    assert.equal(report.status, 1, config);
    assert.equal(report.json.status, "error");
    assert.equal(report.json.code, "refactor-config-invalid");
    assert.deepEqual(report.json.findings, []);
  }
});

test("a clean C# change stays clean (no false findings in .NET)", () => {
  const root = repo({}, {
    "Program.cs": "namespace App;\n\npublic static class Program\n{\n    public static int Main() => Run();\n}\n",
  });
  assert.equal(run(root).json.status, "clean");
});

test("debug-output: a console.log or console.debug call is reported; a logger or a console-named identifier is not", () => {
  const root = repo({}, {
    "a.js": "console.debug(value);\nlogger.log(value);\nconst consoleLog = value;\nconsole.error(value);\n",
  });
  const report = run(root);
  assert.deepEqual(rulesOf(report).filter((rule) => rule.startsWith("debug-output:")), ["debug-output:1"]);
});

test("C# test files only report blocking smells, like JS tests", () => {
  const body = "public class T\n{\n    void A()\n    {\n        Console.WriteLine(42 * 7);\n    }\n}\n";
  const root = repo({}, { "OrdersTests.cs": body, "Api.Tests/Helpers.cs": body, "src/OrderTest.cs": body, "src/Orders.cs": body });
  const report = run(root);
  assert.deepEqual(rulesOf(report, "OrdersTests.cs"), []);
  assert.deepEqual(rulesOf(report, "Api.Tests/Helpers.cs"), []);
  assert.deepEqual(rulesOf(report, "src/OrderTest.cs"), []);
  assert.deepEqual(rulesOf(report, "src/Orders.cs"), ["debug-output:5", "magic-number:5"]);
});

test("C# Console.WriteLine is debug output; attribute arguments are not magic numbers", () => {
  const root = repo({}, {
    "Order.cs": [
      "public class Order",
      "{",
      "    [Range(18, 120)]",
      "    [StringLength(50, MinimumLength = 3)]",
      "    [HttpGet(\"{id:int}\"), ProducesResponseType(404)]",
      "    public int Age { get; set; }",
      "    void Log() { Console.Write(\"x\"); Console.WriteLine(\"y\"); }",
      "}",
      "",
    ].join("\n"),
  });
  assert.deepEqual(rulesOf(run(root), "Order.cs"), ["debug-output:7"]);
});

test("C# attributes sharing a line with a member or a parameter are not magic numbers; an index still is", () => {
  const root = repo({}, {
    "M.cs": [
      "public class M",
      "{",
      "    [Range(18, 120)] public int Age { get; set; }",
      "    public IActionResult Get([FromQuery, Range(1, 500)] int size) => Ok();",
      "    int Pick(int[] a) => a[42];",
      "}",
      "",
    ].join("\n"),
  });
  assert.deepEqual(rulesOf(run(root), "M.cs"), ["magic-number:5"]);
});
