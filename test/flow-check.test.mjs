import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "flow-check.mjs");
const fixScript = path.join(root, "scripts", "flow-check-fix.mjs");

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

// A committed repo with `files`; `checks` becomes .flow/checks.json when given.
function repo(files, checks) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "fc-")));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "print-args.mjs", "console.log(JSON.stringify(process.argv.slice(2)));\n");
  for (const [file, content] of Object.entries(files)) write(dir, file, content);
  if (checks) {
    write(dir, ".flow/checks.json", JSON.stringify({ schema: "flow-check-config/v1", checks }, null, 2));
  }
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}

function check(dir, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8" });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    json = null;
  }
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

const node = JSON.stringify(process.execPath);
const exitWith = (code) => `${node} -e "process.exit(${code})"`;
const printArgs = `${node} print-args.mjs {files}`;

function result(json, id) {
  const found = json.evidence.checks.find((entry) => entry.id === id);
  assert.ok(found, `check ${id} missing`);
  return found;
}

test("without configuration nothing runs, the status is never PASS and the recommendation points to --detect and --init", () => {
  const dir = repo({ "a.txt": "a\n" });
  for (const mode of ["--auto", "--run-all"]) {
    const out = check(dir, mode);
    assert.equal(out.status, 0, out.stderr);
    assert.equal(out.json.schema, "flow-check/v1");
    assert.equal(out.json.status, "UNCONFIGURED");
    assert.deepEqual(out.json.evidence.checks, []);
    assert.ok(out.json.recommendations.some((line) => line.includes("--detect") && line.includes("--init")));
  }
});

test("a failing check exits 1 in --auto, --run-all and --run, and the recommendation names it", () => {
  const dir = repo({ "a.txt": "a\n" }, [
    { id: "ok", command: exitWith(0) },
    { id: "broken", command: exitWith(3) },
  ]);
  for (const args of [["--auto"], ["--run-all"], ["--run", "broken"]]) {
    const out = check(dir, ...args);
    assert.equal(out.status, 1, `${args.join(" ")}: ${out.stdout}`);
    assert.equal(out.json.schema, "flow-check/v1");
    assert.equal(out.json.status, "FAIL");
    assert.equal(result(out.json, "broken").status, "failed");
    assert.equal(result(out.json, "broken").exitCode, 3);
    assert.ok(out.json.recommendations.some((line) => line.includes("'broken'")));
  }
});

test("passing checks exit 0 with PASS and no recommendation", () => {
  const dir = repo({ "a.txt": "a\n" }, [{ id: "ok", command: exitWith(0) }]);
  for (const args of [["--auto"], ["--run", "ok"]]) {
    const out = check(dir, ...args);
    assert.equal(out.status, 0, out.stdout);
    assert.equal(out.json.status, "PASS");
    assert.equal(result(out.json, "ok").status, "passed");
    assert.deepEqual(out.json.recommendations, []);
  }
});

test("a command that cannot start is an error and exits 1", () => {
  const dir = repo({ "a.txt": "a\n" }, [{ id: "missing", command: "flow-check-no-such-binary-xyz" }]);
  const out = check(dir, "--auto");
  assert.equal(out.status, 1, out.stdout);
  assert.equal(out.json.status, "FAIL");
  assert.equal(result(out.json, "missing").status, "error");
  assert.ok(out.json.recommendations.some((line) => line.includes("'missing'") && line.includes(".flow/checks.json")));
});

test("the scope reaches the command: only changed and untracked files with the declared extensions", () => {
  const dir = repo(
    { "a.js": "a\n", "d.js": "d\n", "b.txt": "b\n", "sub/e.js": "e\n" },
    [
      { id: "lint", command: printArgs, extensions: [".js"] },
      { id: "whole", command: exitWith(0) },
    ],
  );
  write(dir, "a.js", "a2\n");
  write(dir, "b.txt", "b2\n");
  write(dir, "c.js", "c\n");
  write(dir, "sub/e.js", "e2\n");

  const out = check(dir, "--auto");
  assert.equal(out.status, 0, out.stdout);
  const lint = result(out.json, "lint");
  assert.equal(lint.scopeApplied, true);
  assert.deepEqual(JSON.parse(lint.keyLines[0]).sort(), ["a.js", "c.js", "sub/e.js"]);
  assert.deepEqual(out.json.evidence.scope.files.sort(), ["a.js", "b.txt", "c.js", "sub/e.js"]);

  const whole = result(out.json, "whole");
  assert.equal(whole.scopeApplied, false);
  assert.equal(whole.status, "passed");

  const narrowed = check(dir, "--auto", "--scope", "sub");
  assert.deepEqual(JSON.parse(result(narrowed.json, "lint").keyLines[0]), ["sub/e.js"]);
  assert.deepEqual(narrowed.json.evidence.scope.files, ["sub/e.js"]);
});

test("--since compares against the merge base, --all takes every tracked file, and an empty scope skips file checks", () => {
  const dir = repo({ "a.js": "a\n", "d.js": "d\n" }, [{ id: "lint", command: printArgs, extensions: [".js"] }]);
  const clean = check(dir, "--auto");
  assert.equal(clean.status, 0, clean.stdout);
  assert.equal(clean.json.status, "SKIP");
  assert.equal(result(clean.json, "lint").status, "skipped");

  git(dir, "checkout", "-q", "-b", "work");
  write(dir, "n.js", "n\n");
  git(dir, "add", "n.js");
  git(dir, "commit", "-q", "-m", "n");
  const since = check(dir, "--auto", "--since", "main");
  assert.deepEqual(JSON.parse(result(since.json, "lint").keyLines[0]), ["n.js"]);

  const all = check(dir, "--auto", "--all");
  assert.deepEqual(JSON.parse(result(all.json, "lint").keyLines[0]).sort(), ["a.js", "d.js", "n.js"]);
});

test("--report aggregates supplied results with the same schema and exit codes", () => {
  const dir = repo({ "a.txt": "a\n" });
  write(dir, "ok.json", JSON.stringify([{ id: "lint", status: "passed", exitCode: 0 }]));
  write(dir, "bad.json", JSON.stringify([{ id: "lint", status: "passed", exitCode: 0 }, { id: "test", status: "failed", exitCode: 1 }]));
  const ok = check(dir, "--report", "--file", "ok.json");
  assert.equal(ok.status, 0, ok.stdout);
  assert.equal(ok.json.schema, "flow-check/v1");
  assert.equal(ok.json.status, "PASS");
  const bad = check(dir, "--report", "--file", "bad.json");
  assert.equal(bad.status, 1, bad.stdout);
  assert.equal(bad.json.status, "FAIL");
  assert.ok(bad.json.recommendations.some((line) => line.includes("'test'")));
});

test("invalid input exits 1 with an ERROR in the same schema", () => {
  const dir = repo({ "a.txt": "a\n" }, [{ id: "ok", command: exitWith(0) }]);
  for (const args of [[], ["--run", "nope"], ["--fix"], ["--checks-only"], ["--report", "--file", "missing.json"]]) {
    const out = check(dir, ...args);
    assert.equal(out.status, 1, `${args.join(" ")}: ${out.stdout}`);
    assert.equal(out.json.schema, "flow-check/v1");
    assert.equal(out.json.status, "ERROR");
    assert.equal(typeof out.json.error, "string");
  }
});

test("--detect only proposes from the pack and --init writes it once", () => {
  const dir = repo({
    "package.json": JSON.stringify({ scripts: { lint: "eslint .", test: "node --test" } }),
    "pnpm-lock.yaml": "lockfileVersion: 9\n",
  });
  const detected = check(dir, "--detect");
  assert.equal(detected.status, 0, detected.stdout);
  assert.equal(detected.json.status, "INFO");
  assert.deepEqual(detected.json.evidence.packs, ["node"]);
  assert.equal(detected.json.evidence.configured, false);
  const proposal = detected.json.evidence.proposal;
  assert.ok(proposal.checks.some((entry) => entry.id === "lint" && entry.command === "pnpm run lint"));
  assert.ok(proposal.checks.some((entry) => entry.id === "test" && entry.command === "pnpm run test"));
  assert.equal(fs.existsSync(path.join(dir, ".flow")), false);

  const init = check(dir, "--init");
  assert.equal(init.status, 0, init.stdout);
  const written = fs.readFileSync(path.join(dir, ".flow", "checks.json"), "utf8");
  assert.deepEqual(JSON.parse(written), proposal);

  const again = check(dir, "--init");
  assert.equal(again.status, 1, again.stdout);
  assert.equal(again.json.status, "ERROR");
  assert.equal(fs.readFileSync(path.join(dir, ".flow", "checks.json"), "utf8"), written);
});

test("--detect keeps the earlier proposal when the detected packs propose no check (a .NET solution)", () => {
  const dir = repo({ "Animus.sln": "Microsoft Visual Studio Solution File\n", "src/Animus.Api/Animus.Api.csproj": "<Project />\n" });
  const detected = check(dir, "--detect");
  assert.equal(detected.status, 0, detected.stdout);
  assert.deepEqual(detected.json.evidence.packs, ["dotnet"]);
  const typecheck = detected.json.evidence.proposal.checks.find((entry) => entry.id === "typecheck");
  assert.deepEqual(typecheck, { id: "typecheck", command: 'dotnet build "Animus.sln"' });
  assert.equal(detected.json.evidence.sources.typecheck, "legacy-detector");
});

test("--detect on a Node project with nothing to propose keeps proposing nothing", () => {
  const detected = check(repo({ "package.json": "{}\n" }), "--detect");
  assert.deepEqual(detected.json.evidence.packs, ["node"]);
  assert.deepEqual(detected.json.evidence.proposal.checks, []);
});

test("pack patterns look only at added lines; an error finding fails and a warning only recommends", () => {
  const files = { "package.json": "{}\n", "old.js": "debugger;\n", "a.js": "const a = 1;\n" };
  const dir = repo(files, [{ id: "ok", command: exitWith(0) }]);
  write(dir, "a.js", "const a = 1;\nconst b = eval(input);\n");
  const warned = check(dir, "--auto");
  assert.equal(warned.status, 0, warned.stdout);
  assert.equal(warned.json.status, "PASS");
  const finding = warned.json.evidence.findings.find((entry) => entry.file === "a.js");
  assert.equal(finding.line, 2);
  assert.equal(finding.severity, "warning");
  assert.equal(finding.checklist, "6.4");
  assert.ok(warned.json.recommendations.some((line) => line.includes("a.js:2")));
  assert.equal(warned.json.evidence.findings.some((entry) => entry.file === "old.js"), false);

  write(dir, "a.js", "const a = 1;\n  debugger;\n");
  const failed = check(dir, "--auto");
  assert.equal(failed.status, 1, failed.stdout);
  assert.equal(failed.json.status, "FAIL");
  assert.ok(failed.json.evidence.findings.some((entry) => entry.file === "a.js" && entry.severity === "error"));
});

test("a risky migration is reported as a warning finding and the same SQL elsewhere is not", () => {
  const migration = "prisma/migrations/2_drop/migration.sql";
  const dir = repo({ "package.json": "{}\n" }, [{ id: "ok", command: exitWith(0) }]);
  write(dir, migration, '-- DropColumn\nALTER TABLE "User" DROP COLUMN "email";\n');
  write(dir, "scripts/reset.sql", 'ALTER TABLE "User" DROP COLUMN "email";\n');
  const out = check(dir, "--auto");
  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.json.status, "PASS");
  assert.deepEqual(
    out.json.evidence.findings.map(({ pattern, file, line, severity }) => ({ pattern, file, line, severity })),
    [{ pattern: "migration-drop", file: migration, line: 2, severity: "warning" }],
  );
  assert.deepEqual(out.json.evidence.scope.classes.migrations, [migration]);
  assert.ok(out.json.recommendations.some((line) => line.includes(`${migration}:2`)));
});

test("a removed controller route is a contract warning with its line in the base, and an added route is not", () => {
  const controller = "apps/api/src/users.controller.ts";
  const routes = '@Controller("users")\nexport class UsersController {\n  @Get(":id")\n  find() {}\n}\n';
  const dir = repo({ "package.json": "{}\n", [controller]: routes }, [{ id: "ok", command: exitWith(0) }]);
  write(dir, controller, routes.replace('  @Get(":id")\n', ""));
  write(dir, "apps/api/src/orders.controller.ts", '@Controller("orders")\n');
  const out = check(dir, "--auto");
  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.json.status, "PASS");
  assert.deepEqual(
    out.json.evidence.findings.map(({ pattern, file, line, severity }) => ({ pattern, file, line, severity })),
    [{ pattern: "contract-route", file: controller, line: 3, severity: "warning" }],
  );
  assert.ok(out.json.recommendations.some((line) => line.includes(`${controller}:3`)));
});

test("removed OpenAPI lines that start with --- or -- keep their line numbers in the base", () => {
  const openapi = "docs/openapi.yaml";
  const dir = repo({ "package.json": "{}\n", [openapi]: "---\nopenapi: 3.1.0\n-- x\n" }, [{ id: "ok", command: exitWith(0) }]);
  write(dir, openapi, "openapi: 3.1.0\n");
  const out = check(dir, "--auto");
  assert.equal(out.status, 0, out.stdout);
  assert.deepEqual(
    out.json.evidence.findings.map(({ pattern, file, line }) => `${pattern} ${file}:${line}`),
    [`contract-openapi ${openapi}:1`, `contract-openapi ${openapi}:3`],
  );
});

test("without contract files in the diff there is no contract finding", () => {
  const dir = repo({ "package.json": "{}\n", "src/a.ts": "export const a = 1;\nexport const b = 2;\n" }, [{ id: "ok", command: exitWith(0) }]);
  write(dir, "src/a.ts", "export const a = 1;\n");
  const out = check(dir, "--auto");
  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.json.status, "PASS");
  assert.deepEqual(out.json.evidence.findings, []);
  assert.deepEqual(out.json.evidence.scope.classes.contracts, []);
});

test("a tracked file with a space in its name still gets pattern findings", () => {
  const dir = repo({ "package.json": "{}\n", "a b.js": "const a = 1;\n" }, [{ id: "ok", command: exitWith(0) }]);
  write(dir, "a b.js", "const a = 1;\ndebugger;\n");
  const out = check(dir, "--auto");
  assert.equal(out.status, 1, out.stdout);
  assert.equal(out.json.status, "FAIL");
  assert.ok(out.json.evidence.findings.some((entry) => entry.file === "a b.js" && entry.line === 2));
});

test("file names reach {files} literally and never as shell syntax", () => {
  const dir = repo({ "a.txt": "a\n" }, [{ id: "lint", command: printArgs, extensions: [".js"] }]);
  write(dir, "$(echo PWNED).js", "x\n");
  write(dir, "it's.js", "x\n");
  const out = check(dir, "--auto");
  assert.equal(out.status, 0, out.stdout);
  assert.deepEqual(JSON.parse(result(out.json, "lint").keyLines[0]).sort(), ["$(echo PWNED).js", "it's.js"]);

  write(dir, "%PATH%.js", "x\n");
  const percent = check(dir, "--auto");
  const lint = result(percent.json, "lint");
  if (process.platform === "win32") {
    assert.equal(percent.status, 1, percent.stdout);
    assert.equal(lint.status, "error");
    assert.ok(lint.keyLines.some((line) => line.includes("%PATH%.js")));
  } else {
    assert.ok(JSON.parse(lint.keyLines[0]).includes("%PATH%.js"));
  }
});

test("a real failure that mentions a missing file stays failed", () => {
  const failing = `${node} -e "console.error('ENOENT: no such file or directory'); process.exit(1)"`;
  const dir = repo({ "a.txt": "a\n" }, [{ id: "test", command: failing }]);
  const out = check(dir, "--auto");
  assert.equal(out.status, 1, out.stdout);
  assert.equal(result(out.json, "test").status, "failed");
});

test("from a subdirectory the root configuration applies and --scope is relative to it", () => {
  const dir = repo({ "sub/a.js": "a\n", "b.js": "b\n" }, [{ id: "lint", command: printArgs, extensions: [".js"] }]);
  write(dir, "sub/a.js", "a2\n");
  write(dir, "b.js", "b2\n");
  const sub = path.join(dir, "sub");
  const out = check(sub, "--auto");
  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.json.evidence.configured, true);
  assert.deepEqual(JSON.parse(result(out.json, "lint").keyLines[0]).sort(), ["b.js", "sub/a.js"]);
  const narrowed = check(sub, "--auto", "--scope", ".");
  assert.deepEqual(JSON.parse(result(narrowed.json, "lint").keyLines[0]), ["sub/a.js"]);
  const init = check(sub, "--init");
  assert.equal(init.status, 1, init.stdout);
  assert.equal(fs.existsSync(path.join(sub, ".flow")), false);
});

test("a renamed file is scanned only for the lines it really adds", () => {
  const dir = repo({ "package.json": "{}\n", "legacy.js": "debugger;\nconst a = 1;\n" }, [{ id: "ok", command: exitWith(0) }]);
  git(dir, "mv", "legacy.js", "moved.js");
  const out = check(dir, "--auto");
  assert.equal(out.status, 0, out.stdout);
  assert.deepEqual(out.json.evidence.findings, []);
  assert.ok(out.json.evidence.scope.files.includes("moved.js"));
});

test("an absolute --scope inside the repository narrows it and one outside is an error", () => {
  const dir = repo({ "sub/a.js": "a\n", "b.js": "b\n" }, [{ id: "lint", command: printArgs, extensions: [".js"] }]);
  write(dir, "sub/a.js", "a2\n");
  write(dir, "b.js", "b2\n");
  const inside = check(dir, "--auto", "--scope", path.join(dir, "sub"));
  assert.equal(inside.status, 0, inside.stdout);
  assert.deepEqual(JSON.parse(result(inside.json, "lint").keyLines[0]), ["sub/a.js"]);
  const outside = check(dir, "--auto", "--scope", os.tmpdir());
  assert.equal(outside.status, 1, outside.stdout);
  assert.equal(outside.json.status, "ERROR");
  assert.equal(outside.json.mode, "auto");
});

test("--scope classifies files with the pack", () => {
  const dir = repo({ "package.json": "{}\n" });
  write(dir, "package-lock.json", "{}\n");
  write(dir, "prisma/migrations/1_init/migration.sql", "select 1;\n");
  write(dir, "dist/out.js", "x\n");
  write(dir, "openapi.yaml", "openapi: 3.1.0\n");
  const out = check(dir, "--scope");
  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.json.status, "INFO");
  const classes = out.json.evidence.scope.classes;
  assert.deepEqual(classes.lockfiles, ["package-lock.json"]);
  assert.deepEqual(classes.migrations, ["prisma/migrations/1_init/migration.sql"]);
  assert.deepEqual(classes.generated, ["dist/out.js"]);
  assert.deepEqual(classes.contracts, ["openapi.yaml"]);
});

test("flow-check-fix keeps its contract under the new name", () => {
  const dir = repo({ "package.json": JSON.stringify({ scripts: { "lint:fix": "eslint . --fix" } }) });
  const preview = spawnSync(process.execPath, [fixScript, "preview"], { cwd: dir, encoding: "utf8" });
  assert.equal(preview.status, 0, preview.stderr);
  const json = JSON.parse(preview.stdout);
  assert.equal(json.schema, "flow-check-fix/v1");
  assert.deepEqual(json.fixes.map((fix) => fix.step), ["lint"]);
  const refused = spawnSync(process.execPath, [fixScript, "execute"], { cwd: dir, encoding: "utf8" });
  assert.equal(refused.status, 1);
  assert.equal(JSON.parse(refused.stdout).reason, "approval-required");
});

test("the old names are gone and nothing outside history still points to them", () => {
  for (const old of ["scripts/flow-audit.mjs", "scripts/flow-audit-fix.mjs", "skills/flow-audit", "skills/flow-audit-fix", "scripts/lib/flow-audit-cache.mjs", "scripts/lib/flow-audit-output.mjs"]) {
    assert.equal(fs.existsSync(path.join(root, old)), false, old);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  for (const entry of ["skills/flow-check", "skills/flow-check-fix"]) assert.ok(pkg.pi.skills.includes(entry), entry);
  for (const entry of ["scripts/flow-check.mjs", "scripts/flow-check-fix.mjs", "scripts/lib/flow-check-packs.mjs", "scripts/lib/flow-check-legacy.mjs", "scripts/lib/flow-check-budgets.mjs", "packs/**"]) {
    assert.ok(pkg.files.includes(entry), entry);
  }
  // The roadmap, the fichas, the ADR and the changelog release-please generates from the commits tell the
  // history of the rename; everything else must use the new names.
  const skip = new Set(["docs/ROADMAP.md", "docs/adr/0001-nucleo-agnostico.md", "CHANGELOG.md", "test/flow-check.test.mjs"]);
  // Only files git knows about: ignored local files (generated registries, .panel/) are not part of the package.
  const listed = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  const offenders = listed.stdout
    .split("\n")
    .filter((rel) => rel && !rel.startsWith("odd/") && !skip.has(rel) && /\.(md|mjs|json|ya?ml)$/.test(rel))
    .filter((rel) => fs.existsSync(path.join(root, rel)) && fs.readFileSync(path.join(root, rel), "utf8").includes("flow-audit"));
  assert.deepEqual(offenders, []);
});

// ─── Performance budgets (FS31) ───────────────────────────────────────────────

// A repo whose ignored dist/ holds `bytes` random (incompressible) bytes, built after the commit like a real build.
function builtRepo(budgets, bytes) {
  const config = { schema: "flow-check-config/v1", checks: [{ id: "ok", command: exitWith(0) }], budgets };
  const dir = repo({ ".gitignore": "dist/\n", ".flow/checks.json": JSON.stringify(config) });
  if (bytes) write(dir, "dist/assets/app.js", crypto.randomBytes(bytes));
  return dir;
}

const budget = (maxGzipKb) => ({ id: "web-js", files: "dist/**/*.js", maxGzipKb });

test("a bundle under its budget passes without a warning", () => {
  const dir = builtRepo([budget(10)], 2000);

  const out = check(dir, "--auto");

  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.json.status, "PASS");
  const [measured] = out.json.evidence.budgets;
  assert.equal(measured.id, "web-js");
  assert.equal(measured.status, "within");
  assert.equal(measured.files, 1);
  assert.ok(measured.gzipBytes > 2000 && measured.gzipBytes < 10 * 1024, String(measured.gzipBytes));
  assert.deepEqual(out.json.evidence.findings, []);
});

test("a bundle over its budget is a warning with the measured size and the budget, never a block", () => {
  const dir = builtRepo([budget(1)], 3000);

  const out = check(dir, "--auto");

  assert.equal(out.status, 0, out.stdout);
  assert.equal(out.json.status, "PASS");
  assert.equal(out.json.evidence.budgets[0].status, "over");
  const kb = (out.json.evidence.budgets[0].gzipBytes / 1024).toFixed(1);
  assert.deepEqual(out.json.evidence.findings, [
    {
      file: "dist/**/*.js",
      line: null,
      checklist: "12.1",
      severity: "warning",
      message: `budget 'web-js' exceeded: ${kb} KB gzip in 1 file, budget 1 KB`,
    },
  ]);
  assert.ok(out.json.recommendations.includes(`dist/**/*.js budget 'web-js' exceeded: ${kb} KB gzip in 1 file, budget 1 KB (checklist 12.1, warning).`), out.stdout);
});

test("a budget with no built files is not covered, never a pass of the budget", () => {
  const dir = builtRepo([budget(1)], 0);

  const out = check(dir, "--auto");

  assert.equal(out.status, 0, out.stdout);
  assert.deepEqual(out.json.evidence.budgets, [{ id: "web-js", files: 0, gzipBytes: null, maxGzipKb: 1, status: "not-covered" }]);
  assert.deepEqual(out.json.evidence.findings, []);
  assert.ok(out.json.recommendations.some((line) => line.includes("'web-js'") && line.includes("not covered") && line.includes("dist/**/*.js")), out.stdout);
});

test("budgets are declared per project and a malformed one is refused with what to fix", () => {
  const dir = builtRepo([{ id: "web-js", files: "dist/**/*.js", maxGzipKb: "250" }], 10);

  const out = check(dir, "--auto");

  assert.equal(out.status, 1);
  assert.equal(out.json.status, "ERROR");
  assert.equal(out.json.error, ".flow/checks.json: budget 'web-js' needs files (a glob) and maxGzipKb (a positive number)");
});

test("a project without budgets reports none and keeps its findings", () => {
  const dir = repo({}, [{ id: "ok", command: exitWith(0) }]);

  const out = check(dir, "--auto");

  assert.equal(out.json.status, "PASS");
  assert.deepEqual(out.json.evidence.budgets, []);
  assert.deepEqual(out.json.evidence.findings, []);
});
