import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS69b: `scripts/flow-states.mjs --sala <dir>` reads the members of `sala.json` and orders every open task of
// every member in waves (one task per member and per wave), a task after the wave of each dependency, its own or
// another member's by prefix (`CORE-A2`). Ported from repo-panel's `/api/room/cola` so it runs without the panel.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-states.mjs");

function roadmap(rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const columns = ["ID", "Entrega", "Depende de", "Estado", "Notas"];
  const body = rows.map(([id, deps, estado, notas = ""]) => line([id, `Entrega ${id}`, deps || "—", estado, notas]));
  return `# Roadmap\n\n${line(columns)}\n${line(columns.map(() => "---"))}\n${body.join("\n")}\n`;
}

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

function scratch(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-cola-")));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A member: a clone of a bare origin whose `main` carries the given files, so `origin/main` exists.
function member(dir, name, files) {
  const origin = path.join(dir, `${name}.git`);
  const root = path.join(dir, name);
  git(dir, "init", "-q", "--bare", "-b", "main", origin);
  git(dir, "clone", "-q", origin, root);
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test");
  git(root, "checkout", "-q", "-b", "main");
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "roadmap");
  git(root, "push", "-q", "origin", "main");
  return root;
}

function sala(dir, miembros, nombre = "sala-prueba") {
  const salaDir = path.join(dir, "sala");
  fs.mkdirSync(salaDir, { recursive: true });
  fs.writeFileSync(path.join(salaDir, "sala.json"), JSON.stringify({ nombre, miembros }));
  return salaDir;
}

// Stands in for `gh`: it answers the pull requests listed for the member folder it runs in; `null` fails.
function fakeGh(dir, prsByMember) {
  const file = path.join(dir, "fake-gh.mjs");
  fs.writeFileSync(
    file,
    `import path from "node:path";\nconst all = ${JSON.stringify(prsByMember)};\nconst name = path.basename(process.cwd());\nconst prs = name in all ? all[name] : [];\n` +
      `if (prs === null) { process.stderr.write("could not resolve host: api.github.com\\n"); process.exit(1); }\n` +
      `process.stdout.write(JSON.stringify(prs));\n`,
  );
  return file;
}

function run(args, { cwd, gh }) {
  const env = { ...process.env, FLOW_STATES_GH_SCRIPT: gh };
  const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8", env });
  return { status: result.status, stderr: result.stderr, json: JSON.parse(result.stdout) };
}

const ids = (json) => json.olas.map((ola) => ola.map((task) => `${task.miembro}:${task.id}`));
const reasons = (json) => Object.fromEntries(json.esperan.map((wait) => [`${wait.miembro}:${wait.id ?? ""}`, wait.motivos]));

test("C2: one task per member and per wave, a task after the wave of its own or a prefixed dependency", (t) => {
  const dir = scratch(t);
  const core = member(dir, "core", { "docs/ROADMAP.md": roadmap([["A1", "", "Completada"], ["A2", "A1", "Pendiente"], ["A3", "A2", "Pendiente"]]) });
  member(dir, "web", { "docs/ROADMAP.md": roadmap([["B1", "CORE-A3", "Pendiente"], ["B2", "OTRO-X1 decisión", "Pendiente"]]) });
  const salaDir = sala(dir, [{ nombre: "core", ruta: "../core", prefijo: "CORE" }, { nombre: "web", ruta: "../web", prefijo: "WEB" }]);
  const before = git(core, "status", "--porcelain");

  const { status, json } = run(["--sala", salaDir], { cwd: dir, gh: fakeGh(dir, {}) });

  assert.equal(status, 0);
  assert.equal(json.schema, "flow-states/v1");
  assert.equal(json.outcome, "ok");
  assert.equal(json.sala, "sala-prueba");
  assert.deepEqual(ids(json), [["core:A2", "web:B2"], ["core:A3"], ["web:B1"]]);
  assert.deepEqual(json.olas[0][0], { miembro: "core", id: "A2", entrega: "Entrega A2", esperaA: [] });
  assert.deepEqual(json.olas[1][0].esperaA, ["A2"]);
  assert.deepEqual(json.olas[2][0].esperaA, ["CORE-A3"]);
  assert.deepEqual(json.esperan, []);
  assert.deepEqual(json.avisos, []);
  assert.equal(git(core, "status", "--porcelain"), before, "the script writes nothing");
});

test("C2: in-flight tasks go first: `En curso` written, or an open pull request naming the ID or `PREFIJO-ID`", (t) => {
  const dir = scratch(t);
  member(dir, "core", { "docs/ROADMAP.md": roadmap([["A1", "", "Pendiente"], ["A2", "", "En curso"], ["A3", "", "Pendiente"], ["A4", "", "Pendiente"]]) });
  const gh = fakeGh(dir, { core: [{ number: 3, title: "feat: algo (CORE-A3)", headRefName: "feat/x" }, { number: 4, title: "wip", headRefName: "feat/a4-y" }] });
  const salaDir = sala(dir, [{ nombre: "core", ruta: "../core", prefijo: "CORE" }]);

  const { json } = run(["--sala", salaDir], { cwd: dir, gh });

  assert.deepEqual(ids(json), [["core:A2"], ["core:A3"], ["core:A4"], ["core:A1"]]);
  assert.deepEqual(json.olas.map((ola) => ola[0].estado), ["en curso", "en revisión", "en revisión", undefined]);
});

test("C2: blocked rows, unresolved dependencies, cycles and unreadable members wait with their reason, without hiding the others", (t) => {
  const dir = scratch(t);
  member(dir, "core", { "docs/ROADMAP.md": roadmap([["A1", "", "Bloqueada", "espera la API"], ["A2", "A1", "Pendiente"], ["A3", "WEB-Z9", "Pendiente"]]) });
  member(dir, "web", { "docs/ROADMAP.md": roadmap([["B1", "B2", "Pendiente"], ["B2", "B1", "Pendiente"]]) });
  member(dir, "ok", { "docs/ROADMAP.md": roadmap([["C1", "ROTO-X1", "Pendiente"], ["C2", "", "Pendiente"]]) });
  const salaDir = sala(dir, [
    { nombre: "core", ruta: "../core", prefijo: "CORE" },
    { nombre: "web", ruta: "../web", prefijo: "WEB" },
    { nombre: "roto", ruta: "../no-existe", prefijo: "ROTO" },
    { nombre: "ok", ruta: "../ok" },
  ]);

  const { status, json } = run(["--sala", salaDir], { cwd: dir, gh: fakeGh(dir, {}) });

  assert.equal(status, 0);
  assert.deepEqual(ids(json), [["ok:C2"]]);
  const by = reasons(json);
  assert.deepEqual(by["core:A1"], [{ tipo: "bloqueada", notas: "espera la API" }]);
  assert.deepEqual(by["core:A2"], [{ tipo: "espera", dep: "A1", bloqueada: true }]);
  assert.deepEqual(by["core:A3"], [{ tipo: "sin-resolver", dep: "WEB-Z9" }]);
  assert.deepEqual(by["web:B1"], [{ tipo: "ciclo", ruta: ["B1", "B2", "B1"] }]);
  assert.deepEqual(by["roto:"], [{ tipo: "ilegible", error: "no-base" }]);
  assert.deepEqual(by["ok:C1"], [{ tipo: "sin-resolver", dep: "ROTO-X1" }]);
});

test("C2: the roadmap history of `origin/<base>` counts, so a row waiting on an archived row can run", (t) => {
  const dir = scratch(t);
  member(dir, "core", { "docs/ROADMAP.md": roadmap([["A3", "", "Pendiente"]]), "docs/ROADMAP-historial.md": roadmap([["A1", "", "Completada"]]) });
  member(dir, "web", { "docs/ROADMAP.md": roadmap([["B1", "CORE-A1", "Pendiente"]]) });
  const salaDir = sala(dir, [{ nombre: "core", ruta: "../core", prefijo: "CORE" }, { nombre: "web", ruta: "../web" }]);

  const { json } = run(["--sala", salaDir], { cwd: dir, gh: fakeGh(dir, {}) });

  assert.deepEqual(ids(json), [["core:A3", "web:B1"]]);
  assert.deepEqual(json.esperan, []);
});

test("C2: without `gh` the member's review state is «no cubierto» in `avisos`, and the queue still comes out", (t) => {
  const dir = scratch(t);
  member(dir, "core", { "docs/ROADMAP.md": roadmap([["A1", "", "Pendiente"]]) });
  member(dir, "web", { "docs/ROADMAP.md": roadmap([["B1", "CORE-A1", "Pendiente"]]) });
  const salaDir = sala(dir, [{ nombre: "core", ruta: "../core", prefijo: "CORE" }, { nombre: "web", ruta: "../web" }]);

  const { json } = run(["--sala", salaDir], { cwd: dir, gh: fakeGh(dir, { web: null }) });

  assert.deepEqual(ids(json), [["core:A1"], ["web:B1"]]);
  assert.equal(json.avisos.length, 1);
  assert.equal(json.avisos[0].miembro, "web");
  assert.equal(json.avisos[0].codigo, "gh-failed");
  assert.match(json.avisos[0].motivo, /no cubierto.*could not resolve host/);
});

test("C2: texts from the roadmap are redacted and cut to 200 characters", (t) => {
  const dir = scratch(t);
  const token = `ghp_${"a".repeat(36)}`;
  const markdown = roadmap([["A1", "", "Pendiente"]]).replace("Entrega A1", `token ${token} ${"x".repeat(400)}`);
  member(dir, "core", { "docs/ROADMAP.md": markdown });
  const salaDir = sala(dir, [{ nombre: "core", ruta: "../core" }]);

  const { json } = run(["--sala", salaDir], { cwd: dir, gh: fakeGh(dir, {}) });

  const entrega = json.olas[0][0].entrega;
  assert.ok(!entrega.includes(token), entrega);
  assert.match(entrega, /\[redacted\]/);
  assert.ok(entrega.length <= 200);
});

test("C2: a folder without sala.json answers `no-sala` with exit 1, and a bad sala.json `error` with exit 2", (t) => {
  const dir = scratch(t);
  const gh = fakeGh(dir, {});
  const bad = (miembros) => sala(fs.mkdtempSync(path.join(dir, "bad-")), miembros);

  const none = run(["--sala", dir], { cwd: dir, gh });
  const prefijo = run(["--sala", bad([{ nombre: "core", ruta: "core", prefijo: "core" }])], { cwd: dir, gh });
  const repeated = run(["--sala", bad([{ nombre: "a", ruta: "a", prefijo: "X" }, { nombre: "b", ruta: "b", prefijo: "X" }])], { cwd: dir, gh });
  const empty = run(["--sala", bad([])], { cwd: dir, gh });
  const missing = run(["--sala"], { cwd: dir, gh });

  assert.equal(none.status, 1);
  assert.equal(none.json.outcome, "no-sala");
  for (const [result, message] of [[prefijo, /prefijo/], [repeated, /prefijo is repeated: X/], [empty, /miembros/], [missing, /--sala/]]) {
    assert.equal(result.status, 2);
    assert.equal(result.json.outcome, "error");
    assert.match(result.json.error, message);
  }
});

test("C2: a member whose ruta is a file is unreadable (`no-base`) and does not hide the others", (t) => {
  const dir = scratch(t);
  member(dir, "core", { "docs/ROADMAP.md": roadmap([["A1", "", "Pendiente"]]) });
  fs.writeFileSync(path.join(dir, "archivo.txt"), "x");
  const salaDir = sala(dir, [{ nombre: "core", ruta: "../core" }, { nombre: "roto", ruta: "../archivo.txt" }]);

  const { status, json } = run(["--sala", salaDir], { cwd: dir, gh: fakeGh(dir, {}) });

  assert.equal(status, 0);
  assert.deepEqual(ids(json), [["core:A1"]]);
  assert.deepEqual(reasons(json)["roto:"], [{ tipo: "ilegible", error: "no-base" }]);
});

// FS70a: loadSala keeps the member's `carril` for the round; the queue must not change because of it.
test("a member's carril leaves the queue as it is without one", (t) => {
  const dir = scratch(t);
  member(dir, "core", { "docs/ROADMAP.md": roadmap([["A1", "", "Pendiente"], ["A2", "A1", "Pendiente"]]) });
  const gh = fakeGh(dir, {});
  const queue = ({ at, ...rest }) => rest;

  const plain = run(["--sala", sala(dir, [{ nombre: "core", ruta: "../core" }])], { cwd: dir, gh });
  const withCarril = run(["--sala", sala(dir, [{ nombre: "core", ruta: "../core", carril: "backend" }])], { cwd: dir, gh });

  assert.equal(withCarril.status, 0);
  assert.deepEqual(queue(withCarril.json), queue(plain.json));
  assert.deepEqual(ids(withCarril.json), [["core:A1"], ["core:A2"]]);
});

test("C2: a sala.json that is not JSON answers `error` with exit 2", (t) => {
  const dir = scratch(t);
  const salaDir = path.join(dir, "sala");
  fs.mkdirSync(salaDir);
  fs.writeFileSync(path.join(salaDir, "sala.json"), "{ no json");

  const { status, json } = run(["--sala", salaDir], { cwd: dir, gh: fakeGh(dir, {}) });

  assert.equal(status, 2);
  assert.deepEqual(json, { schema: "flow-states/v1", outcome: "error", error: "sala.json is not valid JSON" });
});
