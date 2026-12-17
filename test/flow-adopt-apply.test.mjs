import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS68b: `scripts/flow-adopt.mjs --plan` shows what the adoption would do (the profile's AGENTS.md blocks and the
// pre-commit hook that rejects commits on the base branch) and `--apply` writes only what was confirmed, never
// deleting a rule, a file or an existing hook.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-adopt.mjs");

function git(cwd, ...args) {
  return spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
  });
}

function gitOk(cwd, ...args) {
  const result = git(cwd, ...args);
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

const MANUAL_RULES = "# AGENTS.md\n\n## Project rules\n\n- Keep this manual rule.\n";
const ROADMAP = "# Roadmap\n\n**Dónde está:** x\n**Qué sigue:** y\n**Qué lo bloquea:** nada\n\n| ID | Entrega | Depende de | Estado | Notas |\n| --- | --- | --- | --- | --- |\n| A1 | Hecha | — | Completada | PR #1 |\n";

// A clone of a bare `origin`, on `main`, with the files committed and pushed: a repo not adopted yet.
function repo(t, files = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-adopt-apply-")));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const origin = path.join(base, "origin.git");
  gitOk(base, "init", "-q", "--bare", "-b", "main", origin);
  const work = path.join(base, "work");
  gitOk(base, "clone", "-q", origin, work);
  for (const [name, text] of Object.entries({ "README.md": "init\n", ...files })) {
    fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
    fs.writeFileSync(path.join(work, name), text);
  }
  gitOk(work, "add", ".");
  gitOk(work, "commit", "-q", "-m", "init");
  gitOk(work, "push", "-q", "origin", "main");
  return work;
}

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  return { status: result.status, json: result.stdout ? JSON.parse(result.stdout) : null, stderr: result.stderr };
}

const hookFile = (cwd) => path.join(cwd, ".git", "hooks", "pre-commit");
const readAgents = (cwd) => fs.readFileSync(path.join(cwd, "AGENTS.md"), "utf8");

test("C1: --plan lists the blocks and the hook it would install and writes nothing", (t) => {
  const cwd = repo(t, { "AGENTS.md": MANUAL_RULES });

  const { status, json } = run(cwd, "--plan");

  assert.equal(status, 0);
  assert.equal(json.schema, "flow-adopt/v1");
  assert.equal(json.mode, "plan");
  assert.equal(json.base, "main");
  assert.deepEqual(json.profiles, ["base"]);
  assert.ok(json.offer.includes("panel:tareas"), JSON.stringify(json.offer));
  assert.ok(!json.offer.includes("panel:estado"), "panel blocks are offered only with --profile panel");
  assert.equal(json.hook.status, "missing");
  assert.equal(json.nextAction, "ask-adopt");
  assert.equal(readAgents(cwd), MANUAL_RULES);
  assert.equal(fs.existsSync(hookFile(cwd)), false);
  assert.equal(gitOk(cwd, "status", "--porcelain"), "");
});

test("C2: --apply writes the confirmed blocks, keeps the manual rules, and --check then reports ready", (t) => {
  const cwd = repo(t, { "AGENTS.md": MANUAL_RULES, "docs/ROADMAP.md": ROADMAP });
  const { json: plan } = run(cwd, "--plan");

  const { status, json } = run(cwd, "--apply", "--block", plan.offer.join(","), "--hook");

  assert.equal(status, 0, JSON.stringify(json));
  assert.equal(json.mode, "apply");
  assert.deepEqual(json.applied, plan.offer);
  assert.equal(json.hook.status, "installed");
  const agents = readAgents(cwd);
  assert.ok(agents.startsWith(MANUAL_RULES), "the manual rules stay first and untouched");
  for (const name of plan.offer) assert.match(agents, new RegExp(`<!-- ${name} v`));
  const check = run(cwd, "--check");
  assert.equal(check.status, 0, JSON.stringify(check.json.checks.filter((entry) => entry.status !== "pass")));
  assert.equal(check.json.ready, true);
  assert.equal(check.json.checks.find((entry) => entry.id === "pre-commit-hook").status, "pass");
  assert.equal(run(cwd, "--plan").json.nextAction, "done");
});

test("C2: --apply applies only the confirmed blocks and does not install the hook without --hook", (t) => {
  const cwd = repo(t);

  const { status, json } = run(cwd, "--apply", "--block", "panel:tareas");

  assert.equal(status, 0, JSON.stringify(json));
  assert.deepEqual(json.applied, ["panel:tareas"]);
  assert.equal(json.hook.status, "missing");
  assert.match(readAgents(cwd), /<!-- panel:tareas v/);
  assert.doesNotMatch(readAgents(cwd), /<!-- panel:entrega v/);
  assert.equal(fs.existsSync(hookFile(cwd)), false);
});

test("C2: --apply refuses a block that is not offered and writes nothing", (t) => {
  const cwd = repo(t, { "AGENTS.md": MANUAL_RULES });

  const { status, json } = run(cwd, "--apply", "--block", "panel:tareas,panel:estado", "--hook");

  assert.equal(status, 2);
  assert.match(json.error, /panel:estado/);
  assert.equal(readAgents(cwd), MANUAL_RULES);
  assert.equal(fs.existsSync(hookFile(cwd)), false);
});

test("C6: an existing pre-commit hook is never replaced; --plan warns and --apply --hook refuses", (t) => {
  const cwd = repo(t, { "AGENTS.md": MANUAL_RULES });
  const own = "#!/bin/sh\n# my own hook\nexit 0\n";
  fs.writeFileSync(hookFile(cwd), own);

  const plan = run(cwd, "--plan");
  const apply = run(cwd, "--apply", "--block", "panel:tareas", "--hook");

  assert.equal(plan.json.hook.status, "present");
  assert.match(plan.json.hook.detail, /never replace/i);
  assert.equal(apply.status, 2);
  assert.match(apply.json.error, /pre-commit/);
  assert.equal(fs.readFileSync(hookFile(cwd), "utf8"), own);
  assert.equal(readAgents(cwd), MANUAL_RULES);
});

test("C6: with the hook, a commit on the base branch is rejected and one on a task branch passes", (t) => {
  const cwd = repo(t);
  assert.equal(run(cwd, "--apply", "--hook").status, 0);
  fs.writeFileSync(path.join(cwd, "a.txt"), "a\n");
  gitOk(cwd, "add", "a.txt");
  const before = gitOk(cwd, "rev-parse", "HEAD");

  const onBase = git(cwd, "commit", "-q", "-m", "on base");
  gitOk(cwd, "switch", "-q", "-c", "feat/FS1-task");
  const onTask = git(cwd, "commit", "-q", "-m", "on task");

  assert.notEqual(onBase.status, 0);
  assert.match(onBase.stderr, /base branch main/);
  assert.equal(onTask.status, 0, onTask.stderr);
  assert.notEqual(gitOk(cwd, "rev-parse", "HEAD"), before);
  assert.equal(gitOk(cwd, "rev-parse", "main"), before);
});

test("C6: without a base branch on origin the hook is unavailable and --apply --hook refuses", (t) => {
  const cwd = repo(t);
  gitOk(cwd, "remote", "remove", "origin");

  const plan = run(cwd, "--plan");
  const apply = run(cwd, "--apply", "--hook");

  assert.equal(plan.json.hook.status, "unavailable");
  assert.equal(apply.status, 2);
  assert.equal(fs.existsSync(hookFile(cwd)), false);
});

for (const args of [["--plan", "--apply"], ["--apply"], ["--plan", "--hook"], ["--apply", "--block"]]) {
  test(`flow-adopt refuses ${args.join(" ")} as an error`, (t) => {
    const cwd = repo(t);

    const { status, json } = run(cwd, ...args);

    assert.equal(status, 2);
    assert.equal(json.outcome, "error");
  });
}

test("C6: with core.hooksPath set the hook is unavailable and nothing is written", (t) => {
  const cwd = repo(t);
  gitOk(cwd, "config", "core.hooksPath", ".githooks");

  const plan = run(cwd, "--plan");
  const apply = run(cwd, "--apply", "--hook");

  assert.equal(plan.json.hook.status, "unavailable");
  assert.match(plan.json.hook.detail, /core\.hooksPath/);
  assert.equal(apply.status, 2);
  assert.equal(fs.existsSync(path.join(cwd, ".githooks", "pre-commit")), false);
  assert.equal(fs.existsSync(hookFile(cwd)), false);
});

test("C6: a pre-commit that is a directory counts as an existing hook and is left alone", (t) => {
  const cwd = repo(t);
  fs.mkdirSync(hookFile(cwd));
  fs.writeFileSync(path.join(hookFile(cwd), "keep.sh"), "x\n");

  const plan = run(cwd, "--plan");
  const apply = run(cwd, "--apply", "--hook");

  assert.equal(plan.json.hook.status, "present");
  assert.equal(apply.status, 2);
  assert.deepEqual(fs.readdirSync(hookFile(cwd)), ["keep.sh"]);
});
