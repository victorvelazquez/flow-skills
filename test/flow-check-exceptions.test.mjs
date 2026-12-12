import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "flow-check.mjs");
const REGISTRY = ".flow/exceptions.json";
const SCHEMA = "flow-check-exceptions/v1";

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

// A committed node project with one passing check and `person@example.com` as its git user.
function repo() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fce-")));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "user.email", "person@example.com");
  write(dir, "package.json", "{}\n");
  write(dir, "a.js", "const a = 1;\n");
  write(dir, ".flow/checks.json", JSON.stringify({ schema: "flow-check-config/v1", checks: [{ id: "ok", command: `${node} -e "process.exit(0)"` }] }));
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

// The `debugger-statement` pattern of packs/node.json is an error finding: it fails the run.
const addDebugger = (dir) => write(dir, "a.js", "const a = 1;\ndebugger;\n");

function check(dir, args, env = {}) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, ...env } });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { status: result.status, stdout: result.stdout, json };
}

const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

function entry(overrides = {}) {
  return {
    rule: "debugger-statement",
    file: "a.js",
    line: 2,
    reason: "kept on purpose for the demo",
    by: "person@example.com",
    createdAt: day(-1),
    expiresAt: day(10),
    ...overrides,
  };
}

const registry = (dir, exceptions) => write(dir, REGISTRY, JSON.stringify({ schema: SCHEMA, exceptions }, null, 2));
const readRegistry = (dir) => JSON.parse(fs.readFileSync(path.join(dir, REGISTRY), "utf8"));

test("--except appends an exception by the git user that expires in 30 days by default", () => {
  const dir = repo();

  const added = check(dir, ["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "kept on purpose"]);

  assert.equal(added.status, 0, added.stdout);
  assert.equal(added.json.mode, "except");
  assert.equal(added.json.status, "INFO");
  const expected = { rule: "debugger-statement", file: "a.js", line: 2, reason: "kept on purpose", by: "person@example.com", createdAt: day(0), expiresAt: day(30) };
  assert.deepEqual(added.json.evidence.added, expected);
  assert.deepEqual(readRegistry(dir), { schema: SCHEMA, exceptions: [expected] });
});

test("--except keeps earlier entries, takes --days and a file without line for a budget glob", () => {
  const dir = repo();
  registry(dir, [entry()]);

  const added = check(dir, ["--except", "dist/*.js", "--rule", "12.1", "--reason", "big until the split", "--days", "7"]);

  assert.equal(added.status, 0, added.stdout);
  const { exceptions } = readRegistry(dir);
  assert.equal(exceptions.length, 2);
  assert.deepEqual(exceptions[0], entry());
  assert.equal(exceptions[1].line, null);
  assert.equal(exceptions[1].file, "dist/*.js");
  assert.equal(exceptions[1].expiresAt, day(7));
});

test("--except refuses bad input and leaves the registry unchanged", () => {
  const dir = repo();
  registry(dir, [entry()]);
  const before = fs.readFileSync(path.join(dir, REGISTRY), "utf8");
  const cases = [
    [["--except", "a.js:2", "--reason", "r"], /--rule/],
    [["--except", "a.js:2", "--rule", "debugger-statement"], /--reason/],
    [["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "two\nlines"], /one line/],
    [["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "x".repeat(501)], /500/],
    [["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "r", "--days", "0"], /--days/],
    [["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "r", "--days", "366"], /--days/],
    [["--except", "--rule", "debugger-statement", "--reason", "r"], /--except/],
  ];

  for (const [args, message] of cases) {
    const refused = check(dir, args);
    assert.equal(refused.status, 1, `${args.join(" ")}: ${refused.stdout}`);
    assert.equal(refused.json.status, "ERROR");
    assert.match(refused.json.error, message);
  }
  assert.equal(fs.readFileSync(path.join(dir, REGISTRY), "utf8"), before);
});

test("--except refuses to write an exception without a git user.email", () => {
  const dir = repo();
  git(dir, "config", "--unset", "user.email");
  const empty = path.join(dir, "..", `${path.basename(dir)}-gitconfig`);
  fs.writeFileSync(empty, "");

  const refused = check(dir, ["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "r"], { GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_NOSYSTEM: "1" });

  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.json.error, /user\.email/);
  assert.equal(fs.existsSync(path.join(dir, REGISTRY)), false);
});

test("a valid exception silences its finding and lists it with its reason", () => {
  const dir = repo();
  addDebugger(dir);
  registry(dir, [entry()]);

  const run = check(dir, ["--auto"]);

  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.json.status, "PASS");
  assert.deepEqual(run.json.evidence.findings, []);
  assert.equal(run.json.evidence.exceptions.silenced.length, 1);
  const [silenced] = run.json.evidence.exceptions.silenced;
  assert.equal(silenced.file, "a.js");
  assert.equal(silenced.line, 2);
  assert.equal(silenced.pattern, "debugger-statement");
  assert.equal(silenced.exception.reason, "kept on purpose for the demo");
  assert.deepEqual(run.json.evidence.exceptions.expired, []);
  assert.ok(!run.json.recommendations.some((text) => text.includes("debugger")), run.json.recommendations.join("\n"));
});

test("an exception still silences on its expiry day", () => {
  const dir = repo();
  addDebugger(dir);
  registry(dir, [entry({ expiresAt: day(0) })]);

  const run = check(dir, ["--auto"]);

  assert.equal(run.json.status, "PASS", run.stdout);
});

test("an expired exception brings its finding back and says it expired", () => {
  const dir = repo();
  addDebugger(dir);
  registry(dir, [entry({ createdAt: day(-40), expiresAt: day(-1) })]);

  const run = check(dir, ["--auto"]);

  assert.equal(run.status, 1, run.stdout);
  assert.equal(run.json.status, "FAIL");
  assert.equal(run.json.evidence.findings.length, 1);
  assert.equal(run.json.evidence.findings[0].pattern, "debugger-statement");
  assert.deepEqual(run.json.evidence.exceptions.silenced, []);
  assert.deepEqual(run.json.evidence.exceptions.expired, [entry({ createdAt: day(-40), expiresAt: day(-1) })]);
  assert.ok(run.json.recommendations.some((text) => text.includes("a.js:2") && text.includes("expired")), run.json.recommendations.join("\n"));
});

test("an exception only matches the same rule, file and line", () => {
  const dir = repo();
  addDebugger(dir);
  registry(dir, [entry({ line: 1 }), entry({ rule: "eval-call" }), entry({ file: "b.js" })]);

  const run = check(dir, ["--auto"]);

  assert.equal(run.json.status, "FAIL", run.stdout);
  assert.equal(run.json.evidence.findings.length, 1);
  assert.deepEqual(run.json.evidence.exceptions.silenced, []);
});

test("a malformed registry is an ERROR naming the entry and the field", () => {
  const cases = [
    ["{not json", /not valid JSON/],
    [JSON.stringify({ schema: "other", exceptions: [] }), /flow-check-exceptions\/v1/],
    [JSON.stringify({ schema: SCHEMA, exceptions: [entry({ reason: "" })] }), /exceptions\[0\].*reason/],
    [JSON.stringify({ schema: SCHEMA, exceptions: [entry(), entry({ by: "" })] }), /exceptions\[1\].*by/],
    [JSON.stringify({ schema: SCHEMA, exceptions: [entry({ line: "2" })] }), /exceptions\[0\].*line/],
    [JSON.stringify({ schema: SCHEMA, exceptions: [entry({ expiresAt: "2026-13-40" })] }), /exceptions\[0\].*expiresAt/],
    [JSON.stringify({ schema: SCHEMA, exceptions: [entry({ createdAt: day(5), expiresAt: day(1) })] }), /exceptions\[0\].*expiresAt/],
  ];
  for (const [content, message] of cases) {
    const dir = repo();
    addDebugger(dir);
    write(dir, REGISTRY, content);

    const run = check(dir, ["--auto"]);

    assert.equal(run.status, 1, run.stdout);
    assert.equal(run.json.status, "ERROR");
    assert.match(run.json.error, message);
  }
});

test("--evidence turns STALE once an exception the run relied on has expired", () => {
  const dir = repo();
  addDebugger(dir);
  registry(dir, [entry()]);
  const run = check(dir, ["--auto"]);
  assert.equal(run.json.status, "PASS", run.stdout);
  const evidenceFile = path.resolve(dir, run.json.evidence.stored);
  assert.equal(JSON.parse(fs.readFileSync(evidenceFile, "utf8")).exceptionsExpireAt, day(10));
  assert.equal(check(dir, ["--evidence"]).json.status, "FRESH");

  const stored = JSON.parse(fs.readFileSync(evidenceFile, "utf8"));
  fs.writeFileSync(evidenceFile, JSON.stringify({ ...stored, exceptionsExpireAt: day(-1) }));
  const stale = check(dir, ["--evidence"]);

  assert.equal(stale.json.status, "STALE", stale.stdout);
  assert.deepEqual(stale.json.evidence.reasons, ["exception expired"]);
});

test("without a registry the run reports no exceptions and stores no expiry", () => {
  const dir = repo();
  addDebugger(dir);

  const run = check(dir, ["--auto"]);

  assert.equal(run.json.status, "FAIL", run.stdout);
  assert.deepEqual(run.json.evidence.exceptions, { silenced: [], expired: [] });
  assert.equal(JSON.parse(fs.readFileSync(path.resolve(dir, run.json.evidence.stored), "utf8")).exceptionsExpireAt, null);
});

test("--except refuses --days without a whole number value", () => {
  const dir = repo();

  for (const days of [["--days"], ["--days", ""], ["--days", "1e1"]]) {
    const refused = check(dir, ["--except", "a.js:2", "--rule", "debugger-statement", "--reason", "r", ...days]);

    assert.equal(refused.status, 1, `${days.join(" ")}: ${refused.stdout}`);
    assert.match(refused.json.error, /--days must be a whole number from 1 to 365/);
  }
  assert.equal(fs.existsSync(path.join(dir, REGISTRY)), false);
});

test("--except refuses line 0, so it never writes a registry that later fails to load", () => {
  const dir = repo();

  const refused = check(dir, ["--except", "a.js:0", "--rule", "debugger-statement", "--reason", "r"]);

  assert.equal(refused.status, 1, refused.stdout);
  assert.match(refused.json.error, /line must be a positive integer/);
  assert.equal(fs.existsSync(path.join(dir, REGISTRY)), false);
  addDebugger(dir);
  assert.equal(check(dir, ["--auto"]).json.status, "FAIL");
});
