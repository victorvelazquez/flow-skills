import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS68d: `/flow-adopt` moves the tasks a repository kept in another system to docs/ROADMAP.md. The script migrates
// only the OpenSpec changes with unchecked steps; every other source is only reported, for the agent to migrate.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-adopt.mjs");

function gitOk(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

// A clone of a bare `origin`, on `main`, with the files committed and pushed.
function repo(t, files = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-adopt-tasks-")));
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

const read = (cwd, relative) => fs.readFileSync(path.join(cwd, relative), "utf8");
const exists = (cwd, relative) => fs.existsSync(path.join(cwd, relative));

const PENDING_CHANGE = "## 1. Setup\n\n- [x] 1.1 Create the module\n- [ ] 1.2 Wire the route\n- [ ] 1.3 Add the tests\n";
const DONE_CHANGE = "- [x] 1.1 Everything\n- [X] 1.2 Also done\n";
const LEGACY = {
  "openspec/changes/add-login/tasks.md": PENDING_CHANGE,
  "openspec/changes/add-login/proposal.md": "# Proposal\n",
  "openspec/changes/fix-typo/tasks.md": DONE_CHANGE,
  "openspec/changes/archive/2025-01-01-old/tasks.md": "- [ ] 1.1 Archived, never migrated\n",
  "planning/backlog.md": "- do something\n",
  "ROADMAP.md": "# Old roadmap\n",
};
const ROADMAP =
  "# Roadmap\n\n**Dónde está:** x\n**Qué sigue:** y\n**Qué lo bloquea:** nada\n\n| ID | Entrega | Depende de | Estado | Notas |\n| --- | --- | --- | --- | --- |\n| A1 | Hecha | — | Completada | PR #1 |\n";

test("C1: --plan reports the old task sources and what the script would migrate, writing nothing", (t) => {
  const cwd = repo(t, LEGACY);

  const { status, json } = run(cwd, "--plan");

  assert.equal(status, 0, JSON.stringify(json));
  assert.equal(json.tasks.roadmap, "missing");
  assert.deepEqual(json.tasks.migrate, [
    { id: "add-login", change: "openspec/changes/add-login/tasks.md", unchecked: 2, total: 3, ficha: "odd/tasks/add-login.md" },
  ]);
  assert.deepEqual(
    json.tasks.sources.map(({ path: where, migratedBy }) => [where, migratedBy]),
    [
      ["ROADMAP.md", "agent"],
      ["openspec/changes/add-login/tasks.md", "script"],
      ["openspec/changes/fix-typo/tasks.md", "nothing-pending"],
      ["planning/", "agent"],
    ],
  );
  assert.equal(json.nextAction, "ask-adopt");
  assert.equal(exists(cwd, "docs/ROADMAP.md"), false);
  assert.equal(gitOk(cwd, "status", "--porcelain"), "");
});

test("C1: a repository without old tasks and with a roadmap has nothing to migrate", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP });

  const { json } = run(cwd, "--plan");

  assert.deepEqual(json.tasks, { roadmap: "present", sources: [], migrate: [] });
});

test("C2: --apply --tasks creates the roadmap with one migrated row and its ficha per pending change, deleting nothing", (t) => {
  const cwd = repo(t, LEGACY);

  const { status, json } = run(cwd, "--apply", "--tasks");

  assert.equal(status, 0, JSON.stringify(json));
  assert.deepEqual(json.tasks.migrated, ["add-login"]);
  const roadmap = read(cwd, "docs/ROADMAP.md");
  assert.match(roadmap, /^\*\*Dónde está:\*\*/m);
  assert.match(roadmap, /^\*\*Qué sigue:\*\*/m);
  assert.match(roadmap, /^\*\*Qué lo bloquea:\*\*/m);
  const row = roadmap.split("\n").find((line) => line.startsWith("| add-login |"));
  assert.ok(row, roadmap);
  assert.match(row, /\| — \| Pendiente \| Migrada; sin verificar si ya se implementó \(2 de 3 pasos sin marcar\)/);
  assert.match(row, /`openspec\/changes\/add-login\/tasks\.md`/);
  assert.doesNotMatch(roadmap, /En curso|fix-typo|2025-01-01-old/);
  const ficha = read(cwd, "odd/tasks/add-login.md");
  for (const heading of ["## Qué es", "## Decisiones", "## Cuidados", "## Plan propuesto", "## Abierto"]) assert.match(ficha, new RegExp(`^${heading}$`, "m"));
  assert.match(ficha, /1\.2 Wire the route/);
  assert.doesNotMatch(ficha, /1\.1 Create the module/);
  for (const [name, text] of Object.entries(LEGACY)) assert.equal(read(cwd, name), text, `${name} stays untouched`);
  const check = run(cwd, "--check").json.checks;
  for (const id of ["roadmap-file", "roadmap-header", "roadmap-table", "fichas"]) assert.equal(check.find((entry) => entry.id === id).status, "pass", id);
  assert.deepEqual(run(cwd, "--plan").json.tasks.migrate, []);
});

test("C2: --apply --tasks appends to an existing roadmap and keeps every existing line", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP, "openspec/changes/add-login/tasks.md": PENDING_CHANGE });

  const { status } = run(cwd, "--apply", "--tasks");

  assert.equal(status, 0);
  const roadmap = read(cwd, "docs/ROADMAP.md");
  assert.ok(roadmap.startsWith(ROADMAP), roadmap);
  assert.match(roadmap.slice(ROADMAP.length), /^\| add-login \| .* \| — \| Pendiente \| Migrada; sin verificar/);
});

test("C2: --apply --tasks refuses an existing ficha and writes nothing", (t) => {
  const own = "# my notes\n";
  const cwd = repo(t, { "openspec/changes/add-login/tasks.md": PENDING_CHANGE, "odd/tasks/add-login.md": own });

  const { status, json } = run(cwd, "--apply", "--tasks");

  assert.equal(status, 2);
  assert.match(json.error, /odd\/tasks\/add-login\.md/);
  assert.equal(read(cwd, "odd/tasks/add-login.md"), own);
  assert.equal(exists(cwd, "docs/ROADMAP.md"), false);
});

test("C2: a change whose name is already a row is not migrated again", (t) => {
  const roadmap = `${ROADMAP}| add-login | Ya está | — | Completada | PR #2 |\n`;
  const cwd = repo(t, { "docs/ROADMAP.md": roadmap, "openspec/changes/add-login/tasks.md": PENDING_CHANGE });

  assert.deepEqual(run(cwd, "--plan").json.tasks.migrate, []);
  assert.equal(run(cwd, "--apply", "--tasks").status, 2);
  assert.equal(read(cwd, "docs/ROADMAP.md"), roadmap);
});

test("C2: a change whose name cannot be a task ID is left to the agent, never written as an invalid row", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP, "openspec/changes/my change/tasks.md": PENDING_CHANGE });

  const { json } = run(cwd, "--plan");
  const apply = run(cwd, "--apply", "--tasks");

  assert.deepEqual(json.tasks.migrate, []);
  assert.deepEqual(json.tasks.sources, [{ path: "openspec/changes/my change/tasks.md", migratedBy: "invalid-id" }]);
  assert.equal(apply.status, 2);
  assert.equal(read(cwd, "docs/ROADMAP.md"), ROADMAP);
});

test("C2: changes that map to the same ID, or a change named U0 in a new roadmap, are left to the agent", (t) => {
  const cwd = repo(t, {
    "openspec/changes/1x/tasks.md": PENDING_CHANGE,
    "openspec/changes/OS-1x/tasks.md": PENDING_CHANGE,
    "openspec/changes/U0/tasks.md": PENDING_CHANGE,
    "openspec/changes/add-login/tasks.md": PENDING_CHANGE,
  });

  const { json } = run(cwd, "--plan");

  assert.deepEqual(json.tasks.migrate.map((item) => item.id), ["add-login"]);
  assert.deepEqual(
    json.tasks.sources.map((source) => [source.path, source.migratedBy]),
    [
      ["openspec/changes/1x/tasks.md", "duplicate-id"],
      ["openspec/changes/OS-1x/tasks.md", "duplicate-id"],
      ["openspec/changes/U0/tasks.md", "duplicate-id"],
      ["openspec/changes/add-login/tasks.md", "script"],
    ],
  );
});

for (const linked of ["odd/tasks", "docs"]) {
  test(`C2: --apply --tasks never writes through a linked ${linked} folder`, (t) => {
    const cwd = repo(t, { "openspec/changes/add-login/tasks.md": PENDING_CHANGE });
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "flow-adopt-outside-"));
    t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
    fs.mkdirSync(path.dirname(path.join(cwd, linked)), { recursive: true });
    fs.symlinkSync(outside, path.join(cwd, linked), "junction");

    const { status, json } = run(cwd, "--apply", "--tasks");

    assert.equal(status, 2, JSON.stringify(json));
    assert.match(json.error, /outside the repository/);
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.equal(fs.lstatSync(path.join(cwd, "docs"), { throwIfNoEntry: false })?.isDirectory() ?? false, false);
  });
}

test("C2: the rows go to the task table, not to an earlier table that also starts with ID", (t) => {
  const roadmap = `# Roadmap\n\n**Dónde está:** x\n**Qué sigue:** y\n**Qué lo bloquea:** nada\n\n| ID | Significado |\n| --- | --- |\n| P | prioridad |\n\n${ROADMAP.slice(ROADMAP.indexOf("| ID | Entrega"))}`;
  const cwd = repo(t, { "docs/ROADMAP.md": roadmap, "openspec/changes/add-login/tasks.md": PENDING_CHANGE });

  assert.equal(run(cwd, "--apply", "--tasks").status, 0);

  const lines = read(cwd, "docs/ROADMAP.md").split("\n");
  assert.ok(lines[lines.findIndex((line) => line.startsWith("| A1 |")) + 1].startsWith("| add-login |"), lines.join("\n"));
});
