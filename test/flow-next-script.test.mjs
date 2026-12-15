import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS50: scripts/flow-next.mjs does the mechanical part of /flow-next (gate, selection, dependencies, checkable readiness
// conditions, pending screens and the move to `En curso`) and answers in JSON; the agent keeps only the judgment.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-next.mjs");

function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

const HEADER = "# Roadmap\n\n**Dónde está:** x\n**Qué sigue:** y\n**Qué lo bloquea:** nada\n\n";

function roadmap(rows, columns = ["ID", "Entrega", "Depende de", "Estado", "Notas"]) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return `${HEADER}${line(columns)}\n${line(columns.map(() => "---"))}\n${rows.map(line).join("\n")}\n`;
}

const FICHA = "# T\n\n## Qué es\n\nx\n\n## Decisiones\n\nninguna\n\n## Cuidados\n\nninguno\n\n## Plan propuesto\n\nx\n\n## Abierto\n\n- nada\n";

// A clone of a bare `origin`, on `main`, with the files committed and pushed.
function repo(t, files) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-next-")));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const origin = path.join(base, "origin.git");
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  const work = path.join(base, "work");
  git(base, "clone", "-q", origin, work);
  for (const [name, text] of Object.entries({ "README.md": "init\n", ...files })) {
    fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
    fs.writeFileSync(path.join(work, name), text);
  }
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "init");
  git(work, "push", "-q", "origin", "main");
  return work;
}

function run(cwd, ...args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  return { status: result.status, json: JSON.parse(result.stdout) };
}

const readRoadmap = (cwd) => fs.readFileSync(path.join(cwd, "docs", "ROADMAP.md"), "utf8");

const BASIC = roadmap([
  ["A1", "Hecha", "—", "Completada", "PR #1"],
  ["A2", "Espera a A3", "A3", "Pendiente", "x"],
  ["A3", "La siguiente", "A1, otro-proyecto", "Pendiente", "x"],
]);

test("C2: takes the first Pendiente row whose table dependencies are Completada; a dependency that is not a row is informative", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": BASIC });

  const { status, json } = run(cwd);

  assert.equal(status, 0);
  assert.equal(json.gate.ok, true);
  assert.equal(json.outcome, "candidate");
  assert.equal(json.row.id, "A3");
  assert.equal(json.row.entrega, "La siguiente");
  assert.deepEqual(json.row.dependencies, { table: ["A1"], informative: ["otro-proyecto"] });
  assert.deepEqual(json.blocking, []);
  assert.equal(readRoadmap(cwd), BASIC);
});

test("C1: the gate fails off the base branch, with a dirty tree, with a stash or behind the remote, and nothing is written", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": BASIC });
  const cases = [
    ["base-branch", () => git(cwd, "checkout", "-q", "-b", "feature"), () => git(cwd, "checkout", "-q", "main")],
    ["clean-tree", () => fs.writeFileSync(path.join(cwd, "new.txt"), "x"), () => fs.rmSync(path.join(cwd, "new.txt"))],
    ["no-stash", () => { fs.writeFileSync(path.join(cwd, "README.md"), "y\n"); git(cwd, "stash", "-q"); }, () => git(cwd, "stash", "drop", "-q")],
    ["up-to-date", () => git(cwd, "commit", "-q", "--allow-empty", "-m", "local"), () => git(cwd, "reset", "-q", "--hard", "origin/main")],
  ];
  for (const [missing, breakIt, restore] of cases) {
    breakIt();

    const { status, json } = run(cwd);

    assert.equal(status, 1, missing);
    assert.equal(json.outcome, "gate-failed", missing);
    assert.deepEqual(json.gate.missing, [missing]);
    assert.equal(json.row, null, missing);
    restore();
  }
  assert.equal(readRoadmap(cwd), BASIC);
});

test("C3: a row En curso is reported instead of taking another; no Pendiente row ready says why", (t) => {
  const busy = repo(t, { "docs/ROADMAP.md": roadmap([["B1", "Algo", "—", "En curso", "x"], ["B2", "Otra", "—", "Pendiente", "x"]]) });
  const waiting = repo(t, { "docs/ROADMAP.md": roadmap([["C1", "Bloq", "—", "Bloqueada", "x"], ["C2", "Espera", "C1", "Pendiente", "x"]]) });

  const inProgress = run(busy).json;
  const none = run(waiting).json;

  assert.equal(inProgress.outcome, "in-progress");
  assert.deepEqual(inProgress.inProgress, ["B1"]);
  assert.equal(none.outcome, "none");
  assert.deepEqual(none.waiting, [{ id: "C2", openDependencies: ["C1"] }]);
  assert.deepEqual(none.blocked, ["C1"]);
});

test("C3: an ID forces that row, and one that does not exist, is not Pendiente or has an open dependency is refused", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": BASIC });

  const forced = run(cwd, "A3").json;
  const missing = run(cwd, "ZZ").json;
  const done = run(cwd, "A1").json;
  const open = run(cwd, "A2").json;

  assert.equal(forced.outcome, "candidate");
  assert.equal(forced.row.id, "A3");
  assert.deepEqual([missing.outcome, missing.reason], ["not-takeable", "ZZ is not a row of docs/ROADMAP.md"]);
  assert.deepEqual([done.outcome, done.reason], ["not-takeable", "A1 is Completada, not Pendiente"]);
  assert.deepEqual([open.outcome, open.reason], ["not-takeable", "A2 waits on A3"]);
});

test("C3: a row whose Notas start with «Migrada; sin verificar» takes the verification path; the words elsewhere do not count", (t) => {
  const migrated = repo(t, { "docs/ROADMAP.md": roadmap([["M1", "Vieja", "—", "Pendiente", "Migrada; sin verificar. x"]]) });
  const prose = repo(t, { "docs/ROADMAP.md": roadmap([["M2", "Nueva", "—", "Pendiente", "Nada está «Migrada; sin verificar»"]]) });

  assert.equal(run(migrated).json.outcome, "verify-migrated");
  assert.equal(run(prose).json.outcome, "candidate");
});

test("C3: with .flow/ui.json and more than 10 pending screens a UI task is not taken; 10 screens or a non-UI task are", (t) => {
  const screens = (count) => Array.from({ length: count }, (_, at) => `- [ ] pantalla ${at}`).join("\n") + "\n- [x] revisada\n";
  const rows = roadmap([["U1", "Pantalla", "—", "Pendiente", "[ui] login"]]);
  const many = repo(t, { "docs/ROADMAP.md": rows, ".flow/ui.json": "{}", "docs/PANTALLAS-PENDIENTES.md": screens(11) });
  const ten = repo(t, { "docs/ROADMAP.md": rows, ".flow/ui.json": "{}", "docs/PANTALLAS-PENDIENTES.md": screens(10) });
  const notUi = repo(t, {
    "docs/ROADMAP.md": roadmap([["N1", "Backend", "—", "Pendiente", "x"]]),
    ".flow/ui.json": "{}",
    "docs/PANTALLAS-PENDIENTES.md": screens(11),
  });

  const blocked = run(many).json;

  assert.equal(blocked.outcome, "too-many-screens");
  assert.deepEqual(blocked.pendingScreens, { path: "docs/PANTALLAS-PENDIENTES.md", count: 11 });
  assert.equal(run(ten).json.outcome, "candidate");
  assert.equal(run(notUi).json.outcome, "candidate");
});

test("C4: the checkable blocking conditions ask: no Entrega, no Resultado visible, a cited ficha that does not exist, items under ## Abierto, --confirm", (t) => {
  const columns = ["ID", "Entrega", "Resultado visible", "Depende de", "Estado", "Notas", "Ficha"];
  const openFicha = FICHA.replace("- nada", "- ¿PDF o HTML? Recomiendo PDF.");
  const cwd = repo(t, {
    "docs/ROADMAP.md": roadmap(
      [
        ["D1", "", "", "—", "Pendiente", "x", "`odd/tasks/NO.md`"],
        ["D2", "Algo", "Se ve", "—", "Pendiente", "x", "`odd/tasks/D2.md`"],
        ["D3", "Algo", "Se ve", "—", "Pendiente", "x", "`odd/tasks/D3.md`"],
      ],
      columns,
    ),
    "odd/tasks/D2.md": openFicha,
    "odd/tasks/D3.md": FICHA,
  });

  const first = run(cwd).json;
  const open = run(cwd, "D2").json;
  const confirm = run(cwd, "D3", "--confirm").json;

  assert.equal(first.outcome, "ask");
  assert.deepEqual(first.blocking, ["missing-entrega", "missing-resultado-visible", "ficha-not-found"]);
  assert.equal(open.outcome, "ask");
  assert.deepEqual(open.blocking, ["open-decisions"]);
  assert.deepEqual(open.ficha.open, ["¿PDF o HTML? Recomiendo PDF."]);
  assert.deepEqual([confirm.outcome, confirm.blocking], ["ask", ["confirm"]]);
  assert.equal(run(cwd, "D3").json.outcome, "candidate");
});

test("C4: the result says whether the ficha already has criteria (## Criterios or ## Specs with S#); a missing default ficha does not block", (t) => {
  const cwd = repo(t, {
    "docs/ROADMAP.md": roadmap([
      ["E1", "Con criterios", "—", "Pendiente", "Ficha: `odd/tasks/E1.md`"],
      ["E2", "Con specs", "—", "Pendiente", "Ficha: `odd/tasks/E2.md`"],
      ["E3", "Sin ficha", "—", "Pendiente", "x"],
    ]),
    "odd/tasks/E1.md": `${FICHA}\n## Criterios\n\n- C1 — algo (evidencia: prueba)\n`,
    "odd/tasks/E2.md": `${FICHA}\n## Specs\n\n- S1 — algo\n`,
  });

  const withCriteria = run(cwd, "E1").json;
  const withSpecs = run(cwd, "E2").json;
  const withoutFicha = run(cwd, "E3").json;

  assert.deepEqual([withCriteria.ficha.path, withCriteria.ficha.hasCriteria], ["odd/tasks/E1.md", true]);
  assert.equal(withSpecs.ficha.hasCriteria, true);
  assert.equal(withoutFicha.outcome, "candidate");
  assert.deepEqual(withoutFicha.ficha, { path: "odd/tasks/E3.md", exists: false, hasCriteria: false, open: [] });
});

test("C5: ? only reports, even when the gate fails, and changes nothing", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": BASIC });
  git(cwd, "checkout", "-q", "-b", "feature");

  const { status, json } = run(cwd, "?");

  assert.equal(status, 0);
  assert.equal(json.mode, "report");
  assert.equal(json.gate.ok, false);
  assert.equal(json.row.id, "A3");
  assert.equal(readRoadmap(cwd), BASIC);
});

test("C5: --start <ID> writes `En curso` in that row only and refuses when the gate fails or the row is migrated", (t) => {
  const rows = roadmap([["A1", "Hecha", "—", "Completada", "x"], ["A3", "La siguiente", "A1", "Pendiente", "x"], ["M1", "Vieja", "—", "Pendiente", "Migrada; sin verificar"]]);
  const cwd = repo(t, { "docs/ROADMAP.md": rows.replace(/\n/g, "\r\n") });

  const migrated = run(cwd, "--start", "M1");
  const started = run(cwd, "--start", "A3");
  const again = run(cwd, "--start", "A3");

  assert.deepEqual([migrated.status, migrated.json.outcome], [1, "verify-migrated"]);
  assert.deepEqual([started.status, started.json.outcome, started.json.row.id], [0, "started", "A3"]);
  assert.equal(readRoadmap(cwd), rows.replace("| A3 | La siguiente | A1 | Pendiente |", "| A3 | La siguiente | A1 | En curso |").replace(/\n/g, "\r\n"));
  assert.deepEqual([again.status, again.json.outcome, again.json.gate.missing], [1, "gate-failed", ["clean-tree"]]);
});

test("C5: --start never combines with ?, so it can never skip the gate", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": BASIC });
  fs.writeFileSync(path.join(cwd, "junk.txt"), "x");

  const { status, json } = run(cwd, "--start", "A3", "?");

  assert.equal(status, 2);
  assert.deepEqual([json.outcome, json.error], ["error", "--start writes and ? only reports: use one of them"]);
  assert.equal(readRoadmap(cwd), BASIC);
});

test("a repository without docs/ROADMAP.md or without a task table is reported", (t) => {
  const empty = repo(t, {});
  const noTable = repo(t, { "docs/ROADMAP.md": "# Roadmap\n\nnada\n" });

  assert.deepEqual([run(empty).status, run(empty).json.outcome], [1, "no-roadmap"]);
  assert.equal(run(noTable).json.outcome, "no-roadmap");
});

test("C6: the skill runs the script and the package publishes it", () => {
  const skill = fs.readFileSync(path.join(repoRoot, "skills", "flow-next", "SKILL.md"), "utf8");
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));

  assert.match(skill, /`\.\.\/\.\.\/scripts\/flow-next\.mjs`/);
  assert.doesNotMatch(skill, /No runtime script/);
  assert.ok(pkg.files.includes("scripts/flow-next.mjs"));
});
