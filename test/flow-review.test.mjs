import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "flow-review.mjs");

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

// A committed repo; with `node` it has a package.json, so the node pack covers it.
function repo({ node = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "frv-")));
  git(dir, "init", "-q", "-b", "main");
  if (node) write(dir, "package.json", "{\"name\":\"x\"}\n");
  write(dir, "README.md", "# x\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

function review(dir, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

const evidenceFile = (dir) => path.join(dir, ".git", "flow", "review-evidence.json");
const stored = (dir) => JSON.parse(fs.readFileSync(evidenceFile(dir), "utf8"));
const storedBytes = (dir) => fs.readFileSync(evidenceFile(dir), "utf8");

const UNSAFE = "export function load(raw) {\n  const body = JSON.parse(raw);\n  return eval(body.code);\n}\n";

test("a documentation-only diff has no candidates, no blocks and is COMPLETE at once", () => {
  const dir = repo();
  write(dir, "README.md", "# x\n\nMore docs with JSON.parse(raw) in prose.\n");
  write(dir, "docs/guide.md", "eval(x)\n");
  const run = review(dir, "--prepare");
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.json.schema, "flow-review/v1");
  assert.equal(run.json.mode, "prepare");
  assert.equal(run.json.status, "COMPLETE");
  assert.equal(run.json.review.level, "light");
  assert.deepEqual(run.json.review.files.docs.sort(), ["README.md", "docs/guide.md"]);
  assert.deepEqual(run.json.review.files.code, []);
  assert.deepEqual(run.json.review.blocks, []);
  assert.deepEqual(run.json.review.candidates, []);
  assert.deepEqual(run.json.review.pairs, []);
  assert.equal(run.json.review.pending, 0);
  assert.equal(run.json.evidence.stored, ".git/flow/review-evidence.json");
});

test("code lines matching a review pattern become candidates with file:line and checklist ID", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  const run = review(dir, "--prepare");
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.json.status, "PENDING");
  assert.equal(run.json.review.level, "light");
  assert.deepEqual(run.json.review.files.code, ["src/load.js"]);
  assert.deepEqual(run.json.review.blocks, ["3", "4", "6", "7"]);
  const found = run.json.review.candidates.map((c) => [c.id, c.pattern, c.checklist, c.file, c.line, c.verdict]);
  assert.deepEqual(found, [
    ["c1", "json-parse-unvalidated", "4.4", "src/load.js", 2, null],
    ["c2", "eval-call", "6.4", "src/load.js", 3, null],
  ]);
  assert.deepEqual(run.json.review.pairs, []);
  assert.equal(run.json.review.pending, 2);
  assert.deepEqual(run.json.review.risk, { level: "normal", requested: null, signals: [] });
});

test("only added lines count, and patterns outside the review blocks are not candidates", () => {
  const dir = repo();
  write(dir, "src/old.js", "const a = JSON.parse(x);\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "old");
  write(dir, "src/old.js", "const a = JSON.parse(x);\nconst b = 2;\ndebugger;\n");
  const run = review(dir, "--prepare");
  assert.deepEqual(run.json.review.candidates, []);
  assert.equal(run.json.status, "COMPLETE");
});

test("each review pattern of the pack detects its example and ignores the other", () => {
  const pack = JSON.parse(fs.readFileSync(path.join(root, "packs", "node.json"), "utf8"));
  assert.ok(pack.review.patterns.length >= 3);
  for (const pattern of pack.review.patterns) {
    const dir = repo();
    write(dir, "src/a.ts", `${pattern.examples.detect}\n`);
    write(dir, "src/b.ts", `${pattern.examples.ignore}\n`);
    const ids = review(dir, "--prepare").json.review.candidates.map((c) => `${c.pattern}@${c.file}`);
    assert.ok(ids.includes(`${pattern.id}@src/a.ts`), `${pattern.id} must detect: ${pattern.examples.detect}`);
    assert.ok(!ids.includes(`${pattern.id}@src/b.ts`), `${pattern.id} must ignore: ${pattern.examples.ignore}`);
  }
});

test("tests, data and generated files are classified apart and never scanned", () => {
  const dir = repo();
  write(dir, "src/a.test.js", "eval(x);\n");
  write(dir, "config/app.yml", "eval: true\n");
  write(dir, "dist/bundle.js", "eval(x);\n");
  const run = review(dir, "--prepare");
  assert.deepEqual(run.json.review.files.tests, ["src/a.test.js"]);
  assert.deepEqual(run.json.review.files.data, ["config/app.yml"]);
  assert.deepEqual(run.json.review.files.skipped, ["dist/bundle.js"]);
  assert.deepEqual(run.json.review.candidates, []);
  assert.deepEqual(run.json.review.coverage.uncovered, []);
});

test("an auth path makes the risk high and the review full: one pair per code file and block", () => {
  const dir = repo();
  write(dir, "src/auth/session.ts", "export const ttl = 1;\n");
  write(dir, "src/util.ts", "export const x = 1;\n");
  const run = review(dir, "--prepare");
  assert.equal(run.json.status, "PENDING");
  assert.equal(run.json.review.level, "full");
  assert.equal(run.json.review.risk.level, "high");
  assert.deepEqual(run.json.review.risk.signals.map((s) => [s.id, s.files]), [["auth", ["src/auth/session.ts"]]]);
  const pairs = run.json.review.pairs.map((p) => `${p.id} ${p.file}#${p.block}`);
  assert.deepEqual(pairs, [
    "r1 src/auth/session.ts#3",
    "r2 src/auth/session.ts#4",
    "r3 src/auth/session.ts#6",
    "r4 src/auth/session.ts#7",
    "r5 src/util.ts#3",
    "r6 src/util.ts#4",
    "r7 src/util.ts#6",
    "r8 src/util.ts#7",
  ]);
  assert.equal(run.json.review.pending, 8);
});

test("a migration or a CI workflow makes the risk high too", () => {
  const dir = repo();
  write(dir, "prisma/migrations/001_init/migration.sql", "DROP TABLE users;\n");
  write(dir, ".github/workflows/ci.yml", "on: push\n");
  const signals = review(dir, "--prepare").json.review.risk.signals.map((s) => s.id);
  assert.deepEqual(signals, ["migrations", "delivery"]);
});

test("each high-risk signal of the pack is raised by its example path and not by a look-alike", () => {
  const examples = {
    auth: { detect: "src/auth/login.ts", ignore: "src/authors.ts" },
    migrations: { detect: "db/migrations/001_init.sql", ignore: "prisma/seed.ts" },
    contracts: { detect: "src/users.controller.ts", ignore: "src/users.service.ts" },
    delivery: { detect: ".github/workflows/ci.yml", ignore: "scripts/deploy.sh" },
  };
  const pack = JSON.parse(fs.readFileSync(path.join(root, "packs", "node.json"), "utf8"));
  assert.deepEqual(pack.review.highRisk.map((signal) => signal.id).sort(), Object.keys(examples).sort());
  for (const [id, { detect, ignore }] of Object.entries(examples)) {
    const detected = repo();
    write(detected, detect, "export const a = 1;\n");
    const ignored = repo();
    write(ignored, ignore, "export const a = 1;\n");
    const signalsOf = (dir) => review(dir, "--prepare").json.review.risk.signals.map((s) => s.id);
    assert.deepEqual(signalsOf(detected), [id], `${id} must be raised by ${detect}`);
    assert.deepEqual(signalsOf(ignored), [], `${id} must not be raised by ${ignore}`);
  }
});

test("--risk high raises the risk without signals; lowering it is refused and stores nothing", () => {
  const dir = repo();
  write(dir, "src/a.js", "export const a = 1;\n");
  const raised = review(dir, "--prepare", "--risk", "high");
  assert.equal(raised.json.review.risk.level, "high");
  assert.equal(raised.json.review.risk.requested, "high");
  assert.equal(raised.json.review.level, "full");
  assert.equal(raised.json.review.pairs.length, 4);

  const other = repo();
  write(other, "src/auth/a.js", "export const a = 1;\n");
  const lowered = review(other, "--prepare", "--risk", "normal");
  assert.equal(lowered.status, 1);
  assert.equal(lowered.json.status, "ERROR");
  assert.equal(lowered.json.error, "--risk only accepts high: lowering the risk is the person's decision, with riskException in the /flow-pr intent");
  assert.equal(fs.existsSync(evidenceFile(other)), false);
});

test("--verdict records ok, fixed and accepted; the review is COMPLETE when nothing is pending", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const first = review(dir, "--verdict", "ok", "--id", "c1", "--reason", "raw comes from a trusted file");
  assert.equal(first.status, 0, first.stdout);
  assert.equal(first.json.mode, "verdict");
  assert.equal(first.json.status, "PENDING");
  assert.equal(first.json.review.pending, 1);
  const second = review(dir, "--verdict", "accepted", "--id", "c2", "--reason", "sandboxed plugin code");
  assert.equal(second.json.status, "COMPLETE");
  const saved = stored(dir);
  assert.equal(saved.status, "COMPLETE");
  assert.deepEqual(
    saved.review.candidates.map((c) => [c.id, c.verdict.value, c.verdict.reason, c.verdict.by]),
    [
      ["c1", "ok", "raw comes from a trusted file", "agent"],
      ["c2", "accepted", "sandboxed plugin code", "agent"],
    ],
  );
  assert.match(saved.review.candidates[0].verdict.at, /^\d{4}-\d{2}-\d{2}T/);
  const fixed = review(dir, "--verdict", "fixed", "--id", "c1");
  assert.equal(fixed.status, 0);
  assert.equal(stored(dir).review.candidates[0].verdict.value, "fixed");
});

test("invalid verdicts are refused with exit 1 and leave the evidence untouched", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const before = storedBytes(dir);
  const cases = [
    [["--verdict", "accepted", "--id", "c1"], "accepted needs --reason with the motive"],
    [["--verdict", "maybe", "--id", "c1"], "--verdict must be ok, fixed or accepted"],
    [["--verdict", "ok", "--id", "c9"], "c9 is not a candidate or pair of the stored review"],
    [["--verdict", "ok"], "--verdict needs --id <candidate or pair id>"],
    [["--verdict", "ok", "--id", "c1", "--by", "boss"], "--by must be agent, person or reviewer"],
  ];
  for (const [args, error] of cases) {
    const run = review(dir, ...args);
    assert.equal(run.status, 1, args.join(" "));
    assert.equal(run.json.status, "ERROR");
    assert.equal(run.json.error, error);
    assert.equal(storedBytes(dir), before);
  }
});

test("the independent reviewer signs ok and fixed with --by reviewer", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const ok = review(dir, "--verdict", "ok", "--id", "c1", "--by", "reviewer");
  assert.equal(ok.status, 0, ok.stdout);
  const fixed = review(dir, "--verdict", "fixed", "--id", "c2", "--by", "reviewer");
  assert.equal(fixed.status, 0, fixed.stdout);
  assert.equal(fixed.json.status, "COMPLETE");
  assert.deepEqual(
    stored(dir).review.candidates.map((c) => [c.id, c.verdict.value, c.verdict.by]),
    [
      ["c1", "ok", "reviewer"],
      ["c2", "fixed", "reviewer"],
    ],
  );
});

for (const [risk, file] of [
  ["normal", "src/load.js"],
  ["high", "src/auth/load.js"],
]) {
  test(`the reviewer can never record accepted, even with a motive (${risk} risk)`, () => {
    const dir = repo();
    write(dir, file, UNSAFE);
    assert.equal(review(dir, "--prepare").json.review.risk.level, risk);
    const before = storedBytes(dir);
    // The last --by wins, so a person signature followed by reviewer is still refused.
    for (const by of [["--by", "reviewer"], ["--by", "person", "--by", "reviewer"]]) {
      const run = review(dir, "--verdict", "accepted", "--id", "c1", "--reason", "looks intentional", ...by);
      assert.equal(run.status, 1);
      assert.equal(run.json.status, "ERROR");
      assert.equal(
        run.json.error,
        "the reviewer never records accepted: stop and ask the person, who records it with --by person",
      );
      assert.equal(storedBytes(dir), before);
    }
  });
}

test("in a high-risk review, accepted must come from the person", () => {
  const dir = repo();
  write(dir, "src/auth/load.js", UNSAFE);
  review(dir, "--prepare");
  const before = storedBytes(dir);
  const byAgent = review(dir, "--verdict", "accepted", "--id", "c1", "--reason", "fine");
  assert.equal(byAgent.status, 1);
  assert.equal(byAgent.json.error, "high-risk review: accepted is the person's decision; record it with --by person after they give the motive");
  assert.equal(storedBytes(dir), before);
  const byPerson = review(dir, "--verdict", "accepted", "--id", "c1", "--reason", "the person accepts it", "--by", "person");
  assert.equal(byPerson.status, 0);
  assert.equal(stored(dir).review.candidates[0].verdict.by, "person");
  const pair = review(dir, "--verdict", "ok", "--id", "r1");
  assert.equal(pair.status, 0);
  assert.equal(stored(dir).review.pairs[0].verdict.value, "ok");
});

test("in a high-risk review, an accepted verdict the agent gave earlier is dropped and pending again", () => {
  const dir = repo();
  write(dir, "src/a.js", "const a = JSON.parse(raw);\n");
  review(dir, "--prepare");
  assert.equal(review(dir, "--verdict", "accepted", "--id", "c1", "--reason", "why").status, 0);
  const high = review(dir, "--prepare", "--risk", "high").json;
  assert.equal(high.review.candidates[0].verdict, null);
  for (const pair of high.review.pairs) review(dir, "--verdict", "ok", "--id", pair.id);
  assert.equal(stored(dir).status, "PENDING");
  assert.equal(stored(dir).review.pending, 1);
});

test("a file that raises the risk is reviewed in full even when it is not code", () => {
  const dir = repo();
  write(dir, "prisma/migrations/001_init/migration.sql", "DROP TABLE users;\n");
  const run = review(dir, "--prepare").json;
  assert.equal(run.review.risk.level, "high");
  assert.equal(run.status, "PENDING");
  assert.deepEqual(run.review.blocks, ["3", "4", "6", "7"]);
  assert.deepEqual(
    run.review.pairs.map((p) => `${p.file}#${p.block}`),
    ["3", "4", "6", "7"].map((block) => `prisma/migrations/001_init/migration.sql#${block}`),
  );
});

test("accepted with a blank reason is refused and leaves the evidence untouched", () => {
  const dir = repo();
  write(dir, "src/a.js", "const a = JSON.parse(raw);\n");
  review(dir, "--prepare");
  const before = storedBytes(dir);
  const run = review(dir, "--verdict", "accepted", "--id", "c1", "--reason", "   ");
  assert.equal(run.status, 1);
  assert.equal(run.json.error, "accepted needs --reason with the motive");
  assert.equal(storedBytes(dir), before);
});

test("outside a git repository the error names flow-review", () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "frv-nogit-")));
  const run = review(dir, "--prepare");
  assert.equal(run.status, 1);
  assert.equal(run.json.error, "not a git repository: flow-review takes its scope from git");
});

test("--evidence is MISSING, then FRESH, then STALE when the tree changes", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  const missing = review(dir, "--evidence");
  assert.equal(missing.status, 0);
  assert.equal(missing.json.status, "MISSING");
  assert.equal(missing.json.evidence.stored, null);
  assert.deepEqual(missing.json.recommendations, ["No stored review for this tree: run /flow-review --prepare."]);

  review(dir, "--prepare");
  const fresh = review(dir, "--evidence");
  assert.equal(fresh.json.status, "FRESH");
  assert.deepEqual(fresh.json.evidence.reasons, []);
  assert.equal(fresh.json.evidence.stored.status, "PENDING");
  assert.deepEqual(git(dir, "status", "--porcelain").trimEnd().split("\n"), ["?? src/"]);

  write(dir, "src/load.js", `${UNSAFE}// more\n`);
  const stale = review(dir, "--evidence");
  assert.equal(stale.json.status, "STALE");
  assert.deepEqual(stale.json.evidence.reasons, ["tree changed"]);
  assert.deepEqual(stale.json.recommendations, ["The stored review is stale (tree changed): run /flow-review --prepare again; verdicts of unchanged candidates are kept."]);

  const before = storedBytes(dir);
  const late = review(dir, "--verdict", "ok", "--id", "c1");
  assert.equal(late.status, 1);
  assert.equal(late.json.error, "the stored review is stale (tree changed): run /flow-review --prepare again before recording verdicts");
  assert.equal(storedBytes(dir), before);
});

test("--prepare again keeps verdicts of unchanged candidates, even on another line, and resets pairs of changed files", () => {
  const dir = repo();
  write(dir, "src/auth/load.js", UNSAFE);
  review(dir, "--prepare");
  review(dir, "--verdict", "ok", "--id", "c1", "--reason", "validated by the caller");
  review(dir, "--verdict", "ok", "--id", "r1");
  write(dir, "src/auth/load.js", `// header\n${UNSAFE}`);
  const again = review(dir, "--prepare").json.review;
  const parse = again.candidates.find((c) => c.pattern === "json-parse-unvalidated");
  assert.equal(parse.line, 3);
  assert.equal(parse.verdict.value, "ok");
  assert.equal(parse.verdict.reason, "validated by the caller");
  assert.equal(again.candidates.find((c) => c.pattern === "eval-call").verdict, null);
  assert.equal(again.pairs[0].verdict, null);
});

test("a project no pack covers is UNCOVERED, never COMPLETE, and blocks nothing", () => {
  const dir = repo({ node: false });
  write(dir, "src/Program.cs", "var x = 1;\n");
  const run = review(dir, "--prepare");
  assert.equal(run.status, 0);
  assert.equal(run.json.status, "UNCOVERED");
  assert.deepEqual(run.json.review.coverage, { packs: [], uncovered: ["src/Program.cs"] });
  assert.deepEqual(run.json.review.candidates, []);
  assert.deepEqual(run.json.recommendations, ["No review pack covers this project: the review is «no cubierto» and blocks nothing."]);
});

test("files of an unknown language in a covered project are listed as uncovered", () => {
  const dir = repo();
  write(dir, "src/a.js", "export const a = 1;\n");
  write(dir, "legacy/Program.cs", "var x = eval(y);\n");
  const run = review(dir, "--prepare");
  assert.equal(run.json.status, "COMPLETE");
  assert.deepEqual(run.json.review.coverage, { packs: ["node"], uncovered: ["legacy/Program.cs"] });
  assert.deepEqual(run.json.review.candidates, []);
});

test("--since reviews the branch against its base", () => {
  const dir = repo();
  git(dir, "checkout", "-q", "-b", "feat");
  write(dir, "src/load.js", UNSAFE);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "feat");
  assert.deepEqual(review(dir, "--prepare").json.review.candidates, []);
  const branch = review(dir, "--prepare", "--since", "main");
  assert.equal(branch.json.review.candidates.length, 2);
  assert.equal(stored(dir).scope.mode, "since");
  assert.equal(review(dir, "--evidence", "--since", "main").json.status, "FRESH");
  assert.deepEqual(review(dir, "--evidence").json.evidence.reasons, ["scope changed"]);
});

test("a corrupt evidence file is an ERROR, exit 1", () => {
  const dir = repo();
  review(dir, "--prepare");
  fs.writeFileSync(evidenceFile(dir), "{not json");
  const run = review(dir, "--evidence");
  assert.equal(run.status, 1);
  assert.equal(run.json.status, "ERROR");
  assert.match(run.json.error, /^\.git\/flow\/review-evidence\.json is not valid evidence/);
});

test("no mode prints the usage as an ERROR", () => {
  const dir = repo();
  const run = review(dir);
  assert.equal(run.status, 1);
  assert.match(run.json.error, /^usage: flow-review\.mjs --prepare/);
});

// FS37c: the dotnet pack reviews C#, and its appsettings*.json only through the patterns that ask for them.
function dotnetRepo() {
  const dir = repo({ node: false });
  write(dir, "App.csproj", '<Project Sdk="Microsoft.NET.Sdk.Web">\n</Project>\n');
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "csproj");
  return dir;
}

const CS_UNSAFE = [
  "namespace App;",
  "",
  "public class OrdersController",
  "{",
  "    [AllowAnonymous]",
  "    public object Get(int id) => db.Users.FromSqlRaw($\"SELECT * FROM Users WHERE Id = {id}\");",
  "    public object Health() => db.Users.FromSqlInterpolated($\"SELECT * FROM Users WHERE Id = {id}\");",
  "    [Authorize(Roles = \"Admin\")]",
  "    public object Load(byte[] raw)",
  "    {",
  "        try { return new BinaryFormatter().Deserialize(raw); }",
  "        catch (Exception) { }",
  "        try { return JsonSerializer.Deserialize<Order>(raw); }",
  "        catch (Exception ex) { logger.LogError(ex, \"load\"); throw; }",
  "    }",
  "}",
  "",
].join("\n");

const APPSETTINGS = [
  "{",
  '  "Jwt": { "Secret": "s3cr3t-value", "Issuer": "app" },',
  '  "Smtp": { "Password": "", "ApiKey": "${SMTP_KEY}", "Token": "#{Token}#" },',
  '  "ConnectionStrings": {',
  '    "Default": "Server=db;Database=app;User Id=sa;Password=Sup3r;",',
  '    "Reports": "Server=db;Database=reports;Integrated Security=true;"',
  "  }",
  "}",
  "",
].join("\n");

test("a .NET change is reviewed by the dotnet pack: C# patterns and appsettings secrets are candidates, their safe forms are not", () => {
  const dir = dotnetRepo();
  write(dir, "src/Api/OrdersController.cs", CS_UNSAFE);
  write(dir, "src/Api/appsettings.json", APPSETTINGS);
  write(dir, "src/Api/data.json", '{ "Password": "not-a-setting" }\n');
  write(dir, "App.Tests/OrdersTests.cs", "public class OrdersTests { void T() { try { } catch (Exception) { } } }\n");
  const run = review(dir, "--prepare");
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.json.status, "PENDING");
  assert.deepEqual(run.json.review.coverage, { packs: ["dotnet"], uncovered: [] });
  assert.equal(run.json.review.level, "light");
  assert.deepEqual(run.json.review.files.code, ["src/Api/OrdersController.cs"]);
  assert.deepEqual(run.json.review.files.tests, ["App.Tests/OrdersTests.cs"]);
  assert.deepEqual(run.json.review.files.data, ["src/Api/appsettings.json", "src/Api/data.json"]);
  assert.deepEqual(run.json.review.blocks, ["3", "4", "6", "7"]);
  assert.deepEqual(
    run.json.review.candidates.map((c) => `${c.file}:${c.line}:${c.pattern}:${c.checklist}`),
    [
      "src/Api/OrdersController.cs:5:allow-anonymous:6.6",
      "src/Api/OrdersController.cs:6:ef-sql-raw-interpolation:6.3",
      "src/Api/OrdersController.cs:11:binary-formatter:6.1",
      "src/Api/OrdersController.cs:12:empty-catch:4.1",
      "src/Api/appsettings.json:2:appsettings-secret:6.7",
      "src/Api/appsettings.json:5:appsettings-connection-password:6.7",
    ],
  );
});

test("an appsettings change alone is reviewed; a Node project with appsettings.json is not", () => {
  const dir = dotnetRepo();
  write(dir, "appsettings.Development.json", '{ "Auth": { "ClientSecret": "abc123" } }\n');
  const run = review(dir, "--prepare");
  assert.equal(run.status, 0, run.stdout);
  assert.deepEqual(run.json.review.candidates.map((c) => `${c.file}:${c.pattern}`), ["appsettings.Development.json:appsettings-secret"]);

  const node = repo();
  write(node, "appsettings.json", '{ "ClientSecret": "abc123" }\n');
  const nodeRun = review(node, "--prepare");
  assert.equal(nodeRun.status, 0, nodeRun.stdout);
  assert.deepEqual(nodeRun.json.review.coverage.packs, ["node"]);
  assert.deepEqual(nodeRun.json.review.candidates, []);
  assert.equal(nodeRun.json.status, "COMPLETE");
});

test("a .NET change raises high risk on migrations, auth, permission and policy files and Program.cs", () => {
  const cases = [
    ["src/Data/Migrations/20261213_AddOrders.cs", "migrations"],
    ["src/Api/Auth/TokenService.cs", "auth"],
    ["src/Api/JwtAuthHandler.cs", "auth"],
    ["src/Api/OrderPermissions.cs", "auth"],
    ["src/Api/AdminPolicy.cs", "auth"],
    ["src/Api/Program.cs", "auth"],
  ];
  for (const [file, signal] of cases) {
    const dir = dotnetRepo();
    write(dir, file, "namespace App;\n\npublic class X { }\n");
    const run = review(dir, "--prepare");
    assert.equal(run.status, 0, run.stdout);
    assert.equal(run.json.review.level, "full", file);
    assert.deepEqual(run.json.review.risk.signals.map((s) => [s.id, s.files]), [[signal, [file]]], file);
  }
  const dir = dotnetRepo();
  write(dir, "src/Api/OrdersService.cs", "namespace App;\n\npublic class OrdersService { }\n");
  const run = review(dir, "--prepare");
  assert.equal(run.json.review.level, "light");
  assert.deepEqual(run.json.review.risk.signals, []);
});

const batch = (entries) => ["--verdicts", JSON.stringify(entries)];

test("--verdicts records every verdict of the batch in one call; the review is COMPLETE when nothing is pending", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const run = review(dir, ...batch([
    { id: "c1", verdict: "ok", reason: "raw comes from a trusted file" },
    { id: "c2", verdict: "accepted", reason: "sandboxed plugin code" },
  ]));
  assert.equal(run.status, 0, run.stdout);
  assert.equal(run.json.mode, "verdicts");
  assert.equal(run.json.status, "COMPLETE");
  assert.equal(run.json.review.pending, 0);
  const saved = stored(dir);
  assert.equal(saved.status, "COMPLETE");
  assert.deepEqual(
    saved.review.candidates.map((c) => [c.id, c.verdict.value, c.verdict.reason, c.verdict.by]),
    [
      ["c1", "ok", "raw comes from a trusted file", "agent"],
      ["c2", "accepted", "sandboxed plugin code", "agent"],
    ],
  );
  assert.match(saved.review.candidates[1].verdict.at, /^\d{4}-\d{2}-\d{2}T/);
});

test("--by signs the whole batch: the reviewer records ok and fixed in one call", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const run = review(dir, ...batch([{ id: "c1", verdict: "ok" }, { id: "c2", verdict: "fixed" }]), "--by", "reviewer");
  assert.equal(run.status, 0, run.stdout);
  assert.deepEqual(
    stored(dir).review.candidates.map((c) => [c.id, c.verdict.value, c.verdict.reason, c.verdict.by]),
    [
      ["c1", "ok", null, "reviewer"],
      ["c2", "fixed", null, "reviewer"],
    ],
  );
});

test("one invalid verdict refuses the whole batch with exit 1 and stores none of it", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const before = storedBytes(dir);
  const good = { id: "c1", verdict: "ok", reason: "fine" };
  const cases = [
    [["--verdicts", "not json"], /^--verdicts must be a JSON array of \{id, verdict, reason\}: /],
    [["--verdicts", "{\"id\":\"c1\"}"], "--verdicts must be a non-empty JSON array of {id, verdict, reason}"],
    [batch([]), "--verdicts must be a non-empty JSON array of {id, verdict, reason}"],
    [["--verdicts"], "--verdicts must be a non-empty JSON array of {id, verdict, reason}"],
    [batch([good, "c2"]), "verdict 2: must be an object {id, verdict, reason}"],
    [batch([good, { id: "c2", verdict: "maybe" }]), "verdict 2 (c2): verdict must be ok, fixed or accepted"],
    [batch([good, { verdict: "ok" }]), "verdict 2: needs an id, the candidate or pair id"],
    [batch([good, { id: "c9", verdict: "ok" }]), "verdict 2 (c9): c9 is not a candidate or pair of the stored review"],
    [batch([good, { id: "c2", verdict: "accepted" }]), "verdict 2 (c2): accepted needs a reason with the motive"],
    [batch([good, { id: "c2", verdict: "accepted", reason: "  " }]), "verdict 2 (c2): accepted needs a reason with the motive"],
    [batch([good, { id: "c1", verdict: "fixed" }]), "verdict 2 (c1): c1 appears twice in the batch"],
    [batch([good, { id: "c2", verdict: "ok", by: "person" }]), "verdict 2 (c2): unknown field by: an entry has only id, verdict and reason, and --by signs the whole batch"],
    [[...batch([good]), "--by", "boss"], "--by must be agent, person or reviewer"],
    [[...batch([good]), "--verdict", "ok", "--id", "c1"], "use --verdict or --verdicts, not both"],
  ];
  for (const [args, error] of cases) {
    const run = review(dir, ...args);
    assert.equal(run.status, 1, args.join(" "));
    assert.equal(run.json.status, "ERROR");
    if (error instanceof RegExp) assert.match(run.json.error, error);
    else assert.equal(run.json.error, error);
    assert.equal(storedBytes(dir), before, args.join(" "));
  }
});

for (const [risk, file] of [
  ["normal", "src/load.js"],
  ["high", "src/auth/load.js"],
]) {
  test(`a batch can never carry the reviewer's accepted, even with a motive (${risk} risk)`, () => {
    const dir = repo();
    write(dir, file, UNSAFE);
    assert.equal(review(dir, "--prepare").json.review.risk.level, risk);
    const before = storedBytes(dir);
    const entries = [{ id: "c1", verdict: "ok" }, { id: "c2", verdict: "accepted", reason: "looks intentional" }];
    for (const by of [["--by", "reviewer"], ["--by", "person", "--by", "reviewer"]]) {
      const run = review(dir, ...batch(entries), ...by);
      assert.equal(run.status, 1);
      assert.equal(run.json.error, "verdict 2 (c2): the reviewer never records accepted: stop and ask the person, who records it with --by person");
      assert.equal(storedBytes(dir), before);
    }
  });
}

test("in a high-risk batch, accepted must come from the person", () => {
  const dir = repo();
  write(dir, "src/auth/load.js", UNSAFE);
  review(dir, "--prepare");
  const before = storedBytes(dir);
  const entries = [{ id: "r1", verdict: "ok" }, { id: "c1", verdict: "accepted", reason: "fine" }];
  const byAgent = review(dir, ...batch(entries));
  assert.equal(byAgent.status, 1);
  assert.equal(byAgent.json.error, "verdict 2 (c1): high-risk review: accepted is the person's decision; record it with --by person after they give the motive");
  assert.equal(storedBytes(dir), before);
  const byPerson = review(dir, ...batch(entries), "--by", "person");
  assert.equal(byPerson.status, 0, byPerson.stdout);
  const saved = stored(dir).review;
  assert.deepEqual([saved.pairs[0].verdict.value, saved.candidates[0].verdict.value, saved.candidates[0].verdict.by], ["ok", "accepted", "person"]);
});

test("a batch on a stale review is refused and stores nothing", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  write(dir, "src/load.js", `${UNSAFE}// more\n`);
  const before = storedBytes(dir);
  const run = review(dir, ...batch([{ id: "c1", verdict: "ok" }]));
  assert.equal(run.status, 1);
  assert.equal(run.json.error, "the stored review is stale (tree changed): run /flow-review --prepare again before recording verdicts");
  assert.equal(storedBytes(dir), before);
});

test("the skill and the reviewer agent record verdicts in one --verdicts call", () => {
  const skill = fs.readFileSync(path.join(root, "skills", "flow-review", "SKILL.md"), "utf8");
  const agent = fs.readFileSync(path.join(root, "hosts", "pi", "agents", "flow-review.md"), "utf8");
  assert.match(skill, /node "\$SCRIPT" --verdicts '\[/);
  assert.match(agent, /--verdicts '<json>' --by reviewer/);
});

test("a batch refuses prototype keys, non-string ids and non-text reasons without storing anything", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const before = storedBytes(dir);
  const cases = [
    ['[{"id":"c1","verdict":"ok","__proto__":{"by":"person"}}]', "verdict 1 (c1): unknown field __proto__: an entry has only id, verdict and reason, and --by signs the whole batch"],
    ['[{"id":"c1","verdict":"ok","constructor":1}]', "verdict 1 (c1): unknown field constructor: an entry has only id, verdict and reason, and --by signs the whole batch"],
    ['[{"id":"toString","verdict":"ok"}]', "verdict 1 (toString): toString is not a candidate or pair of the stored review"],
    ['[{"id":1,"verdict":"ok"}]', "verdict 1: needs an id, the candidate or pair id"],
    ['[{"id":"c1","verdict":"ok","reason":123}]', "verdict 1 (c1): reason must be text"],
    ['[{"id":"c2","verdict":"accepted","reason":{}}]', "verdict 1 (c2): reason must be text"],
  ];
  for (const [json, error] of cases) {
    const run = review(dir, "--verdicts", json);
    assert.equal(run.status, 1, json);
    assert.equal(run.json.error, error);
    assert.equal(storedBytes(dir), before, json);
  }
});

test("--verdict before --verdicts is refused too", () => {
  const dir = repo();
  write(dir, "src/load.js", UNSAFE);
  review(dir, "--prepare");
  const before = storedBytes(dir);
  const run = review(dir, "--verdict", "ok", "--id", "c1", "--verdicts", '[{"id":"c1","verdict":"ok"}]');
  assert.equal(run.status, 1);
  assert.equal(run.json.error, "use --verdict or --verdicts, not both");
  assert.equal(storedBytes(dir), before);
});
