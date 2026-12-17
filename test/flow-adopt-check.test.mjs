import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { compareBlocks, loadCatalog } from "../scripts/lib/agents-blocks.mjs";

// FS68a: `scripts/flow-adopt.mjs --check` tells, per profile, whether a repo is «en condiciones» for the flow, in a
// versioned JSON that repo-panel consumes instead of computing it in its own checks.js.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-adopt.mjs");
const templates = path.join(repoRoot, "templates", "agents");

function git(cwd, ...args) {
  const result = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

// The AGENTS.md a repo gets when every block of the profiles is installed from the catalog.
function agentsFor(profiles = []) {
  return compareBlocks(null, loadCatalog(templates, profiles)).map((block) => block.target).join("\n");
}

const HEADER = "# Roadmap\n\n**Dónde está:** x\n**Qué sigue:** y\n**Qué lo bloquea:** nada\n\n";
const TABLE = "| ID | Entrega | Depende de | Estado | Notas |\n| --- | --- | --- | --- | --- |\n";
const FICHA = "# T\n\n## Qué es\n\nx\n\n## Decisiones\n\nninguna\n\n## Cuidados\n\nninguno\n\n## Plan propuesto\n\nx\n\n## Abierto\n\n- nada\n";

const ADOPTED = {
  "AGENTS.md": agentsFor(),
  "docs/ROADMAP.md": `${HEADER}${TABLE}| A1 | Hecha | — | Completada | PR #1 |\n| A2 | Sigue | A1 | Pendiente | x |\n`,
  "odd/tasks/A2.md": FICHA,
};

// A clone of a bare `origin`, on `main`, with the files committed and pushed.
function repo(t, files) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-adopt-")));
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
  return { status: result.status, json: result.stdout ? JSON.parse(result.stdout) : null, stderr: result.stderr };
}

const byId = (json, id) => json.checks.find((check) => check.id === id);

test("C4: a repo that meets the base profile is ready without requiring panel, sala or piloto", (t) => {
  const cwd = repo(t, ADOPTED);

  const { status, json } = run(cwd, "--check");

  assert.equal(status, 0);
  assert.equal(json.schema, "flow-adopt/v1");
  assert.equal(json.mode, "check");
  assert.deepEqual(json.profiles, ["base"]);
  assert.equal(json.ready, true);
  assert.deepEqual([...new Set(json.checks.map((check) => check.profile))], ["base"]);
  const required = json.checks.filter((check) => check.level === "required");
  assert.ok(required.every((check) => check.status === "pass"), JSON.stringify(required));
  assert.deepEqual(json.summary.required, { pass: required.length, total: required.length });
  assert.equal(byId(json, "panel:estado"), undefined);
});

test("C3: a repo that was never adopted is not ready, and each failing check says what is missing and how to fix it", (t) => {
  const cwd = repo(t, {});

  const { status, json } = run(cwd, "--check");

  assert.equal(status, 1);
  assert.equal(json.schema, "flow-adopt/v1");
  assert.equal(json.ready, false);
  for (const id of ["agents-file", "orquestacion:registro", "panel:tareas", "panel:entrega", "orquestacion:ciclo", "panel:calidad", "roadmap-file", "roadmap-header", "roadmap-table"])
    assert.equal(byId(json, id)?.status, "fail", id);
  for (const check of json.checks.filter((entry) => entry.status !== "pass")) {
    assert.ok(check.detail, `${check.id} has a detail`);
    assert.ok(check.remedy, `${check.id} has a remedy`);
  }
  assert.equal(byId(json, "base-branch").status, "pass");
  assert.equal(byId(json, "base-branch").remedy, null);
});

test("C3: a block with an older version is outdated, not ready", (t) => {
  const agents = agentsFor().replace("<!-- panel:calidad v1.0 -->", "<!-- panel:calidad v0.9 -->");
  const cwd = repo(t, { ...ADOPTED, "AGENTS.md": agents });

  const { status, json } = run(cwd, "--check");

  assert.equal(status, 1);
  assert.equal(byId(json, "panel:calidad").status, "outdated");
  assert.match(byId(json, "panel:calidad").detail, /0\.9/);
});

test("C3: the roadmap needs its three header lines in order and a table with unique IDs and one-word states", (t) => {
  const roadmap = "# Roadmap\n\n**Qué sigue:** y\n**Dónde está:** x\n**Qué lo bloquea:** nada\n\n" +
    `${TABLE}| A1 | Hecha | — | Lista | x |\n| A1 | Otra | — | Pendiente | x |\n`;
  const cwd = repo(t, { ...ADOPTED, "docs/ROADMAP.md": roadmap, "odd/tasks/A1.md": FICHA });

  const { json } = run(cwd, "--check");

  assert.equal(byId(json, "roadmap-header").status, "fail");
  assert.equal(byId(json, "roadmap-table").status, "fail");
  assert.match(byId(json, "roadmap-table").detail, /Lista/);
  assert.match(byId(json, "roadmap-table").detail, /A1.*more than once/);
});

test("C3: a Pendiente row whose ficha is missing or incomplete fails the fichas check", (t) => {
  const cwd = repo(t, { ...ADOPTED, "odd/tasks/A2.md": "# T\n\n## Qué es\n\nx\n" });

  const { status, json } = run(cwd, "--check");

  assert.equal(status, 1);
  assert.equal(byId(json, "fichas").status, "fail");
  assert.match(byId(json, "fichas").detail, /A2.*## Decisiones/);
});

test("C6: a missing pre-commit hook is a recommended warning that does not block readiness; an installed one passes", (t) => {
  const cwd = repo(t, ADOPTED);

  const before = run(cwd, "--check").json;
  fs.writeFileSync(path.join(cwd, ".git", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n");
  const after = run(cwd, "--check").json;

  assert.equal(byId(before, "pre-commit-hook").level, "recommended");
  assert.equal(byId(before, "pre-commit-hook").status, "fail");
  assert.equal(before.ready, true);
  assert.equal(byId(after, "pre-commit-hook").status, "pass");
});

test("C3: panel, sala and piloto are checked only when requested, and pass once installed", (t) => {
  const cwd = repo(t, ADOPTED);

  const missing = run(cwd, "--check", "--profile", "panel,sala,piloto");
  fs.writeFileSync(path.join(cwd, "AGENTS.md"), agentsFor(["panel", "sala", "piloto"]));
  fs.appendFileSync(path.join(cwd, ".git", "info", "exclude"), ".panel/\n");
  fs.writeFileSync(path.join(cwd, "docs", "ORQUESTACION.md"), "# Orquestación\n\n- **Padrón del panel:** 1.4\n");
  const installed = run(cwd, "--check", "--profile", "panel,sala,piloto");

  assert.equal(missing.status, 1);
  assert.deepEqual(missing.json.profiles, ["base", "panel", "sala", "piloto"]);
  for (const id of ["panel:estado", "panel-ignored", "padron", "sala-region", "panel:piloto"])
    assert.equal(byId(missing.json, id)?.status, "fail", id);
  assert.equal(byId(missing.json, "sala-region").profile, "sala");
  assert.equal(installed.status, 0, JSON.stringify(installed.json.checks.filter((check) => check.status !== "pass")));
  assert.equal(installed.json.ready, true);
});

test("C3: an older padrón is outdated", (t) => {
  const cwd = repo(t, { ...ADOPTED, "docs/ORQUESTACION.md": "- **Padrón del panel:** 1.3\n" });

  const { json } = run(cwd, "--check", "--profile", "panel");

  assert.equal(byId(json, "padron").status, "outdated");
});

test("an unknown profile or a folder outside Git is an error with exit 2", (t) => {
  const cwd = repo(t, ADOPTED);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "flow-adopt-nogit-"));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));

  const unknown = run(cwd, "--check", "--profile", "nope");
  const noGit = run(outside, "--check");
  const noMode = run(cwd);

  assert.equal(unknown.status, 2);
  assert.match(unknown.json.error, /Unknown profile nope/);
  assert.equal(noGit.status, 2);
  assert.match(noGit.json.error, /Git/);
  assert.equal(noMode.status, 2);
  assert.match(noMode.json.error, /--check/);
});

test("C3 contract: each check carries exactly its six keys and an error carries outcome", (t) => {
  const cwd = repo(t, {});

  const { json } = run(cwd, "--check");
  const error = run(cwd, "--check", "--profile", "nope").json;

  for (const check of json.checks)
    assert.deepEqual(Object.keys(check).sort(), ["detail", "id", "level", "profile", "remedy", "status"]);
  assert.deepEqual(Object.keys(json.summary).sort(), ["recommended", "required"]);
  assert.deepEqual(Object.keys(error).sort(), ["error", "outcome", "schema"]);
  assert.equal(error.outcome, "error");
});

test("C4: requesting one profile adds only that profile's checks", (t) => {
  const cwd = repo(t, ADOPTED);

  const { json } = run(cwd, "--check", "--profile", "panel");

  assert.deepEqual([...new Set(json.checks.map((check) => check.profile))].sort(), ["base", "panel"]);
  assert.equal(byId(json, "sala-region"), undefined);
  assert.equal(byId(json, "panel:piloto"), undefined);
});

test("C3: a CRLF AGENTS.md, roadmap and ficha are read like LF ones", (t) => {
  const crlf = Object.fromEntries(Object.entries(ADOPTED).map(([name, text]) => [name, text.replace(/\n/g, "\r\n")]));
  const cwd = repo(t, crlf);

  const { status, json } = run(cwd, "--check");

  assert.equal(status, 0, JSON.stringify(json.checks.filter((check) => check.status !== "pass")));
});

test("a repeated, =-joined, empty or unknown argument is an error, never silently ignored", (t) => {
  const cwd = repo(t, ADOPTED);

  const results = [["--profile"], ["--profile", "panel", "--profile", "sala"], ["--profile=panel"], ["--profiles", "panel"]]
    .map((args) => ({ args, ...run(cwd, "--check", ...args) }));

  for (const { args, status, json } of results) {
    assert.equal(status, 2, args.join(" "));
    assert.equal(json.outcome, "error", args.join(" "));
  }
});

// FS68d: --check absorbs what upen-ceo/estrategia/verificar-adopcion.sh validated and it did not cover yet.
test("FS68d: a dependency cycle between rows and a cell with a | fail the required roadmap checks", (t) => {
  const roadmap = `${HEADER}${TABLE}| A1 | Uno | A2 | Pendiente | x |\n| A2 | Dos | A1 | Pendiente | a | b |\n`;
  const cwd = repo(t, { ...ADOPTED, "docs/ROADMAP.md": roadmap, "odd/tasks/A1.md": FICHA });

  const { status, json } = run(cwd, "--check");

  assert.equal(status, 1);
  assert.equal(byId(json, "roadmap-dependency-cycle").status, "fail");
  assert.match(byId(json, "roadmap-dependency-cycle").detail, /A1 → A2 → A1/);
  assert.equal(byId(json, "roadmap-cells").status, "fail");
  assert.match(byId(json, "roadmap-cells").detail, /line 10: A2/);
});

test("FS68d: placeholders, loose rows, the old marker and an unpublished roadmap are recommended warnings", (t) => {
  const roadmap = `${HEADER.replace("y", "<qué sigue>")}${TABLE}| A1 | Hecha | — | Completada | \`<id>\` en código no cuenta<br> |\n\n| A3 | Suelta | — | Pendiente | x |\n`;
  const cwd = repo(t, { ...ADOPTED, "AGENTS.md": `${ADOPTED["AGENTS.md"]}\n<!-- orquestacion:bloque v0.9 -->\n` });
  fs.writeFileSync(path.join(cwd, "docs", "ROADMAP.md"), roadmap);

  const { status, json } = run(cwd, "--check");

  assert.equal(status, 0, JSON.stringify(json.checks.filter((check) => check.status !== "pass")));
  for (const id of ["roadmap-placeholders", "roadmap-loose-rows", "old-marker", "roadmap-published"]) {
    assert.equal(byId(json, id).level, "recommended", id);
    assert.equal(byId(json, id).status, "fail", id);
  }
  assert.match(byId(json, "roadmap-placeholders").detail, /<qué sigue>/);
  assert.doesNotMatch(byId(json, "roadmap-placeholders").detail, /<id>|<br>/);
  assert.match(byId(json, "roadmap-loose-rows").detail, /line 11/);
  assert.match(byId(json, "roadmap-published").detail, /differs from origin\/main/);
});

test("FS68d: an adopted, published roadmap passes every absorbed check", (t) => {
  const cwd = repo(t, ADOPTED);

  const { json } = run(cwd, "--check");

  for (const id of ["roadmap-dependency-cycle", "roadmap-cells", "roadmap-placeholders", "roadmap-loose-rows", "old-marker", "roadmap-published"])
    assert.equal(byId(json, id).status, "pass", id);
});

test("FS68d: a row that leaves out its trailing empty cells is not a | inside a cell", (t) => {
  const table = "| ID | Entrega | Depende de | Estado | Notas | Ficha |\n| --- | --- | --- | --- | --- | --- |\n| A1 | Hecha | — | Completada | PR #1 |\n";
  const cwd = repo(t, { ...ADOPTED, "docs/ROADMAP.md": `${HEADER}${table}` });

  const { json } = run(cwd, "--check");

  assert.equal(byId(json, "roadmap-cells").status, "pass", byId(json, "roadmap-cells").detail);
});
