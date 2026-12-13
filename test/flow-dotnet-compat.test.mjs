import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS36: a minimal .NET project goes through /flow-commit and /flow-pr without
// false blocks, and nothing reports PASS for a gate that did not run. Since
// FS37a the dotnet pack knows it: its C# test counts, since FS37b its
// dependencies are read from its XML manifests, and since FS37c /flow-pr asks
// for its review like in Node.

const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "scripts");
const flowCommit = path.join(scripts, "flow-commit.mjs");
const flowPr = path.join(scripts, "flow-pr.mjs");
const flowReview = path.join(scripts, "flow-review.mjs");
const TITLE = "fix(app): handle empty input";
// --execute commits through the script's own git: give it an identity, CI has none.
const IDENTITY = { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}
function write(dir, file, content) {
  const full = path.join(dir, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}
const temp = (prefix) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
const fileUrl = (dir) => `file:///${dir.replace(/\\/g, "/").replace(/^\/+/, "")}`;

function run(dir, env, script, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: dir, encoding: "utf8", env });
  return { code: result.status, json: JSON.parse(result.stdout) };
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

// main pushed to a local bare origin behind a github.com URL, a fake `gh` with
// no open PR, and a task branch with the uncommitted .NET project.
function dotnetRepo() {
  const dir = temp("fdn-");
  git(dir, "init", "-q", "-b", "main");
  write(dir, ".gitignore", ".env\nbin/\nobj/\n");
  write(dir, "README.md", "# App\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "init");
  const bare = temp("fdn-bare-");
  git(bare, "init", "-q", "--bare", "-b", "main");
  git(dir, "remote", "add", "origin", "https://github.com/acme/app.git");
  git(dir, "config", `url.${fileUrl(bare)}.insteadOf`, "https://github.com/acme/app.git");
  git(dir, "push", "-q", "origin", "main");
  git(dir, "switch", "-q", "-c", "fix/app");
  write(dir, "App.csproj", '<Project Sdk="Microsoft.NET.Sdk">\n</Project>\n');
  write(dir, "Program.cs", "namespace App;\n\npublic static class Program\n{\n    public static int Main() => Run();\n}\n");
  write(dir, "App.Tests/ProgramTests.cs", "namespace App.Tests;\n\npublic class ProgramTests\n{\n    public void HandlesEmptyInput() { }\n}\n");
  write(dir, "Form1.Designer.cs", "partial class Form1 { void Init() { try { } catch { } } }\n");
  write(dir, "Migrations/AppDbContextModelSnapshot.cs", "partial class AppDbContextModelSnapshot { }\n");
  write(dir, "packages.lock.json", `${JSON.stringify({ version: 1, dependencies: {} })}\n`);
  write(dir, "obj/project.assets.json", "{}\n");
  write(dir, "bin/Debug/App.dll", "MZ\n");
  const ghScript = path.join(temp("fdn-gh-"), "gh.mjs");
  fs.writeFileSync(
    ghScript,
    `const a = process.argv.slice(2);
if (a[0] === "pr" && a[1] === "list") { console.log("[]"); process.exit(0); }
if (a[0] === "repo" && a[1] === "view") { console.log(JSON.stringify({ defaultBranchRef: { name: "main" } })); process.exit(0); }
console.error("unexpected gh " + a.join(" ")); process.exit(1);
`,
  );
  return { dir, env: { ...process.env, ...IDENTITY, FLOW_PR_GH_SCRIPT: ghScript } };
}

function commitAll(repo) {
  const prepared = run(repo.dir, repo.env, flowCommit, "--prepare");
  assert.equal(prepared.code, 0, JSON.stringify(prepared.json));
  const intent = { schema: "flow-commit/author-intent-v1", units: [{ ordinals: prepared.json.changes.map((_, i) => i), title: TITLE }] };
  const payload = Buffer.from(canonical(intent)).toString("base64url");
  const authored = run(repo.dir, repo.env, flowCommit, "--author-intent", "--handle", prepared.json.handle, "--payload-b64url", payload);
  assert.equal(authored.code, 0, JSON.stringify(authored.json));
  const sealed = run(repo.dir, repo.env, flowCommit, "--seal", "--handle", authored.json.authoredHandle);
  assert.equal(sealed.code, 0, JSON.stringify(sealed.json));
  const executed = run(repo.dir, repo.env, flowCommit, "--execute", "--handle", sealed.json.executeHandle);
  return { prepared: prepared.json, executed };
}

function finalizePr(repo) {
  const prepared = run(repo.dir, repo.env, flowPr, "--prepare");
  assert.equal(prepared.code, 0, JSON.stringify(prepared.json));
  const intent = JSON.parse(fs.readFileSync(prepared.json.intentPath, "utf8"));
  fs.writeFileSync(prepared.json.intentPath, JSON.stringify({ ...intent, title: TITLE, body: "## Resumen\n\nHandles empty input." }));
  return run(repo.dir, repo.env, flowPr, "--prepare", "--handle", prepared.json.handle, "--verbose");
}

test("a minimal .NET project goes through /flow-commit and /flow-pr without false blocks or a false PASS", () => {
  const repo = dotnetRepo();

  const { prepared, executed } = commitAll(repo);
  assert.equal(executed.code, 0, JSON.stringify(executed.json));
  assert.equal(executed.json.status, "success");
  assert.deepEqual(prepared.warnings, [
    {
      code: "smells-not-covered",
      message: "The code-smell rules do not cover 2 files (no cubierto): App.csproj, packages.lock.json.",
    },
  ]);
  assert.equal(git(repo.dir, "status", "--porcelain"), "");

  // Program.cs and the snapshot under Migrations/ raise high risk: without verdicts the review gate blocks, like in Node.
  const blocked = finalizePr(repo);
  assert.equal(blocked.code, 2, JSON.stringify(blocked.json));
  assert.equal(blocked.json.blocker.code, "review-missing");
  assert.equal(blocked.json.recovery.code, "review");
  const reviewed = run(repo.dir, repo.env, flowReview, "--prepare", "--since", git(repo.dir, "rev-parse", "main"));
  assert.equal(reviewed.json.review.level, "full");
  assert.deepEqual(reviewed.json.review.risk.signals.map((signal) => signal.id), ["auth", "migrations"]);
  for (const item of [...reviewed.json.review.candidates, ...reviewed.json.review.pairs])
    assert.equal(run(repo.dir, repo.env, flowReview, "--verdict", "ok", "--id", item.id).code, 0);

  const out = finalizePr(repo);
  assert.equal(out.code, 0, JSON.stringify(out.json));
  const { approval } = out.json;
  assert.equal(approval.size.status, "OK");
  assert.deepEqual(approval.rules.regression, { status: "TESTED", fix: true, tests: ["App.Tests/ProgramTests.cs"], exception: null });
  assert.deepEqual(approval.rules.dependencies, { status: "COVERED", added: [], lockfile: [], uncovered: [] });
  assert.deepEqual(approval.rules.rollback, { status: "NO_RISK", findings: [] });
  assert.equal(approval.localChecks.status, "UNCOVERED");
  assert.equal(approval.review.status, "COMPLETE");
  assert.equal(approval.review.level, "full");
  assert.equal(approval.criteria.status, "UNCOVERED");
  const body = out.json.diagnostics.request.pr.body;
  assert.doesNotMatch(body, /No cubierto \(ningún paquete cubre estas reglas en este proyecto\)/);
  assert.doesNotMatch(body, /PASS/);
  assert.equal(git(repo.dir, "status", "--porcelain"), "");
});
