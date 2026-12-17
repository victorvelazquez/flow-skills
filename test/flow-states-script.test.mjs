import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS69a: scripts/flow-states.mjs computes the states nobody writes in docs/ROADMAP.md (`Lista` from Git,
// `En revisión` from the open pull requests of `gh`) and the next row, in versioned JSON. Without Git
// coverage or without `gh` a row is «no cubierto», never an invented state.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-states.mjs");
const avanceScript = path.join(repoRoot, "scripts", "flow-avance.mjs");

function roadmap(rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const columns = ["ID", "Entrega", "Depende de", "Estado", "Notas"];
  return `# Roadmap\n\n${line(columns)}\n${line(columns.map(() => "---"))}\n${rows.map(line).join("\n")}\n`;
}

const ROADMAP = roadmap([
  ["A1", "Hecha", "—", "Completada", "x"],
  ["A2", "Con PR abierto", "A1", "Pendiente", "x"],
  ["A3", "Con rama sin fusionar", "—", "En curso", "x"],
  ["A4", "Trabada", "—", "Bloqueada", "x"],
  ["A5", "La siguiente", "A1", "Pendiente", "x"],
  ["A6", "Espera a A2", "A2", "Pendiente", "x"],
]);

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

function scratch(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-states-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A clone of a bare origin whose `main` carries the roadmap, so `origin/main` exists as in a real repository.
function repo(t, markdown = ROADMAP) {
  const dir = scratch(t);
  const origin = path.join(dir, "origin.git");
  const root = path.join(dir, "work");
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, root);
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test");
  git(root, "checkout", "-q", "-b", "main");
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "docs", "ROADMAP.md"), markdown);
  git(root, "add", "docs/ROADMAP.md");
  git(root, "commit", "-q", "-m", "roadmap");
  git(root, "push", "-q", "origin", "main");
  return { dir, root };
}

// A Node script that stands in for `gh`: it records each call and answers the given pull requests, or fails.
function fakeGh(dir, { prs = [], fail = false } = {}) {
  const file = path.join(dir, "fake-gh.mjs");
  const log = path.join(dir, "gh-calls.log");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";\nfs.appendFileSync(${JSON.stringify(log)}, process.argv.slice(2).join(" ") + "\\n");\n` +
      (fail ? `process.stderr.write("could not resolve host: api.github.com\\n");\nprocess.exit(1);\n` : `process.stdout.write(${JSON.stringify(JSON.stringify(prs))});\n`),
  );
  return { file, calls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []) };
}

function run(scriptPath, cwd, gh) {
  const env = { ...process.env, FLOW_STATES_GH_SCRIPT: gh.file };
  const result = spawnSync(process.execPath, [scriptPath], { cwd, encoding: "utf8", env });
  return { status: result.status, stderr: result.stderr, json: JSON.parse(result.stdout) };
}

function branchWithCommit(root, name) {
  git(root, "checkout", "-q", "-b", name);
  fs.writeFileSync(path.join(root, `${name.replace(/\W/g, "-")}.txt`), "work\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", name);
  git(root, "checkout", "-q", "main");
}

const computedOf = (json) => Object.fromEntries(json.rows.map((row) => [row.id, row.computed]));

test("C1: computes `En revisión` from an open pull request, `Lista` from an unmerged branch, and the next row", (t) => {
  const { dir, root } = repo(t);
  branchWithCommit(root, "feat/a3-ready");
  const gh = fakeGh(dir, { prs: [{ number: 7, title: "feat: do the thing (A2)", headRefName: "feat/other" }] });
  const before = git(root, "status", "--porcelain");

  const { status, json } = run(script, root, gh);

  assert.equal(status, 0);
  assert.equal(json.schema, "flow-states/v1");
  assert.equal(json.outcome, "ok");
  assert.deepEqual(json.coverage, { git: true, host: true, gaps: [] });
  assert.deepEqual(computedOf(json), { A2: "En revisión", A3: "Lista", A5: null, A6: null });
  assert.deepEqual(json.rows.find((row) => row.id === "A2"), { id: "A2", estado: "Pendiente", computed: "En revisión", via: "pr", pr: 7 });
  assert.deepEqual(json.rows.find((row) => row.id === "A3"), { id: "A3", estado: "En curso", computed: "Lista", via: "branch", branch: "feat/a3-ready" });
  assert.deepEqual(json.next, { id: "A5", entrega: "La siguiente" });
  assert.equal(git(root, "status", "--porcelain"), before, "the script writes nothing");
});

test("C1: an open pull request wins over a branch, and the ID only matches as a whole token", (t) => {
  const { dir, root } = repo(t);
  branchWithCommit(root, "feat/A2-x");
  branchWithCommit(root, "feat/a5.1-y");
  const gh = fakeGh(dir, { prs: [{ number: 9, title: "wip", headRefName: "feat/A2-x" }] });

  const { json } = run(script, root, gh);

  assert.equal(json.rows.find((row) => row.id === "A2").computed, "En revisión");
  assert.equal(json.rows.find((row) => row.id === "A5").computed, null, "`a5.1` is another task, not A5");
});

test("C1: uncommitted changes on the branch of a task make it `Lista`; a merged branch does not", (t) => {
  const { dir, root } = repo(t);
  git(root, "branch", "feat/a6-merged");
  git(root, "checkout", "-q", "-b", "feat/a5-now");
  fs.writeFileSync(path.join(root, "draft.txt"), "dirty\n");
  const gh = fakeGh(dir);

  const { json } = run(script, root, gh);

  assert.deepEqual(json.rows.find((row) => row.id === "A5"), { id: "A5", estado: "Pendiente", computed: "Lista", via: "branch", branch: "feat/a5-now" });
  assert.deepEqual(json.rows.find((row) => row.id === "A6"), { id: "A6", estado: "Pendiente", computed: "En curso", via: "branch", branch: "feat/a6-merged" }, "a merged branch is not `Lista`, only started");
  assert.deepEqual(json.next, { id: "A2", entrega: "Con PR abierto" }, "the next row skips the one already `Lista`");
});

// FS69b, decided on 17-dic: as repo-panel does, a local branch without work names a task that someone started.
test("FS69b: a local branch without work makes a `Pendiente` row `En curso`, and the next row skips it", (t) => {
  const { dir, root } = repo(t);
  git(root, "branch", "feat/a2-started");
  git(root, "branch", "feat/a3-started");
  const gh = fakeGh(dir);

  const { json } = run(script, root, gh);

  assert.deepEqual(json.rows.find((row) => row.id === "A2"), { id: "A2", estado: "Pendiente", computed: "En curso", via: "branch", branch: "feat/a2-started" });
  assert.equal(json.rows.find((row) => row.id === "A3").computed, null, "a row already written `En curso` is not computed again");
  assert.deepEqual(json.next, { id: "A5", entrega: "La siguiente" });
});

test("C3: when `gh` fails, every open row is «no cubierto» and the gap says why", (t) => {
  const { dir, root } = repo(t);
  branchWithCommit(root, "feat/a3-ready");
  const gh = fakeGh(dir, { fail: true });

  const { status, json } = run(script, root, gh);

  assert.equal(status, 0);
  assert.equal(json.coverage.git, true);
  assert.equal(json.coverage.host, false);
  assert.equal(json.coverage.gaps.length, 1);
  assert.equal(json.coverage.gaps[0].source, "host");
  assert.match(json.coverage.gaps[0].reason, /could not resolve host/);
  assert.deepEqual(computedOf(json), { A2: "no cubierto", A3: "no cubierto", A5: "no cubierto", A6: "no cubierto" });
});

test("C3: without `origin` nothing is computed and `gh` is never called", (t) => {
  const dir = scratch(t);
  const root = path.join(dir, "work");
  fs.mkdirSync(path.join(root, "docs"), { recursive: true });
  git(root, "init", "-q");
  fs.writeFileSync(path.join(root, "docs", "ROADMAP.md"), ROADMAP);
  const gh = fakeGh(dir, { prs: [{ number: 7, title: "(A2)", headRefName: "x" }] });

  const { status, json } = run(script, root, gh);

  assert.equal(status, 0);
  assert.equal(json.coverage.git, false);
  assert.equal(json.coverage.host, false);
  assert.deepEqual(json.coverage.gaps.map((gap) => gap.source), ["git", "host"]);
  assert.ok(json.rows.every((row) => row.computed === "no cubierto"));
  assert.deepEqual(gh.calls(), []);
});

test("C1: a repository without a roadmap answers `no-roadmap` with exit 1", (t) => {
  const dir = scratch(t);
  git(dir, "init", "-q");

  const result = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });

  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).outcome, "no-roadmap");
});

test("C4: /flow-avance takes the computed states and the next row from the same computation", (t) => {
  const { dir, root } = repo(t);
  branchWithCommit(root, "feat/a5-ready");
  const gh = fakeGh(dir, { prs: [{ number: 7, title: "feat: x (A2)", headRefName: "feat/a2" }] });

  const { status, json } = run(avanceScript, root, gh);

  assert.equal(status, 0);
  assert.equal(json.states.schema, "flow-states/v1");
  assert.deepEqual(computedOf(json.states), { A2: "En revisión", A3: null, A5: "Lista", A6: null });
  assert.deepEqual(json.next, null, "A2 is in review, A5 is ready and A6 waits on A2: no row is free");
});
