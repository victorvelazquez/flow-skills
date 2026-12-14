import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS64: a task is created «ready». `/flow-commit` blocks a `Pendiente` roadmap row the commit adds or modifies
// while its ficha is missing, lacks one of the five sections or leaves an open item without a recommendation.
const script = fileURLToPath(new URL("../scripts/flow-commit.mjs", import.meta.url));
const HINT =
  "Complete each listed ficha with ## Qué es, ## Decisiones, ## Cuidados, ## Plan propuesto and ## Abierto (each open item with its recommendation, or «nada»), then run /flow-commit again.";

function git(cwd, ...args) {
  const result = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function write(root, name, content) {
  fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
  fs.writeFileSync(path.join(root, name), content);
}

function repo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fc-ficha-"));
  git(root, "init", "-q", "-b", "work");
  write(root, "a.txt", "a\n");
  for (const [name, content] of Object.entries(files)) write(root, name, content);
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

function prepare(root) {
  const result = spawnSync(process.execPath, [script, "--prepare"], { cwd: root, encoding: "utf8" });
  return { ...result, json: JSON.parse(result.stdout) };
}

function assertBlocked(root) {
  const head = git(root, "rev-parse", "HEAD");
  const status = git(root, "status", "--porcelain");
  const result = prepare(root);
  assert.equal(result.status, 1, result.stdout);
  assert.equal(result.json.status, "blocked");
  assert.equal(result.json.error.code, "task-ficha-incomplete");
  assert.equal(result.json.error.hint, HINT);
  assert.equal(Object.hasOwn(result.json, "handle"), false);
  assert.equal(git(root, "rev-parse", "HEAD"), head);
  assert.equal(git(root, "diff", "--cached", "--name-only"), "");
  assert.equal(git(root, "status", "--porcelain"), status);
  return result.json.error.message;
}

function assertReady(root) {
  const result = prepare(root);
  assert.equal(result.status, 0, result.stdout);
  assert.equal(result.json.status, "ready");
}

const roadmap = (...rows) =>
  [
    "# Roadmap",
    "",
    "| ID | Entrega | Depende de | Estado | Notas |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ].join("\n");
const row = (id, estado, notas = `Ficha: \`odd/tasks/${id}.md\``) => `| ${id} | Entrega ${id} | — | ${estado} | ${notas} |`;
const ficha = (abierto = "- nada", omit = []) =>
  ["# Ficha", ""]
    .concat(
      [
        ["## Qué es", "Algo simple."],
        ["## Decisiones", "- ninguna"],
        ["## Cuidados", "- ninguno"],
        ["## Plan propuesto", "- Propuesto por el agente: tocar a.txt."],
        ["## Abierto", abierto],
      ]
        .filter(([heading]) => !omit.includes(heading))
        .flatMap(([heading, body]) => [heading, "", body, ""]),
    )
    .join("\n");
const MSG = "Pending roadmap rows with an incomplete ficha: ";

test("FS64 C2: a new Pendiente row whose ficha does not exist blocks and names the row and the ficha", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap(row("T1", "Completada")) });
  write(root, "docs/ROADMAP.md", roadmap(row("T1", "Completada"), row("T2", "Pendiente")));

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:6 T2 (odd/tasks/T2.md does not exist).`);
});

test("FS64 C2: a ficha missing sections blocks naming each missing section", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap() });
  write(root, "docs/ROADMAP.md", roadmap(row("T2", "Pendiente")));
  write(root, "odd/tasks/T2.md", ficha("- nada", ["## Plan propuesto", "## Abierto"]));

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:5 T2 (odd/tasks/T2.md lacks ## Plan propuesto, ## Abierto).`);
});

test("FS64 C2: an open item without a recommendation blocks and names the item", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap() });
  write(root, "docs/ROADMAP.md", roadmap(row("T2", "Pendiente")));
  write(root, "odd/tasks/T2.md", ficha("- ¿PDF o HTML? Recomendación: PDF, falta el formato del cliente.\n- ¿Qué color?"));

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:5 T2 (odd/tasks/T2.md has ## Abierto item 2 without a recommendation).`);
});

test("FS64 C2: a modified Pendiente row is checked like a new one, and every failing row is listed", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap(row("T1", "Pendiente"), row("T2", "Pendiente")) });
  write(root, "docs/ROADMAP.md", roadmap(row("T1", "Pendiente", "Notas nuevas. Ficha: `odd/tasks/T1.md`"), row("T2", "Pendiente", "Otra. Ficha: `odd/tasks/T2.md`")));

  const message = assertBlocked(root);

  assert.equal(
    message,
    `${MSG}docs/ROADMAP.md:5 T1 (odd/tasks/T1.md does not exist), docs/ROADMAP.md:6 T2 (odd/tasks/T2.md does not exist).`,
  );
});

test("FS64 C2: a complete ficha with recommended open items, or «nada», is ready; a row without a cited ficha uses odd/tasks/<ID>.md", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap() });
  write(root, "docs/ROADMAP.md", roadmap(row("T2", "Pendiente"), row("T3", "Pendiente", "Sin ficha citada")));
  write(root, "odd/tasks/T2.md", ficha("- ¿PDF o HTML? Recomendación: PDF; falta el formato del cliente."));
  write(root, "odd/tasks/T3.md", ficha("- Nada."));

  assertReady(root);
});

const withFicha = (...rows) =>
  ["# Roadmap", "", "| ID | Entrega | Depende de | Estado | Notas | Ficha |", "| --- | --- | --- | --- | --- | --- |", ...rows, ""].join("\n");
const linked = (id, cell, estado = "Pendiente") => `| ${id} | Entrega ${id} | — | ${estado} | n | ${cell} |`;

test("FS64 C2: a Ficha column link is relative to docs/, like /flow-pr reads it", () => {
  const root = repo({ "docs/ROADMAP.md": withFicha() });
  write(root, "docs/ROADMAP.md", withFicha(linked("T2", "[T2](../odd/tasks/T2.md#abierto)"), linked("T3", "[T3](fichas/T3.md)")));
  write(root, "odd/tasks/T2.md", ficha());

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:6 T3 (docs/fichas/T3.md does not exist).`);
});

test("FS64 C4: a Ficha link that escapes the repository from docs/ blocks", () => {
  const root = repo({ "docs/ROADMAP.md": withFicha() });
  write(root, "docs/ROADMAP.md", withFicha(linked("T2", "[T2](../../x.md)")));

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:5 T2 (../../x.md is outside the repository).`);
});

test("FS64 C2: a backticked ID and a bold Pendiente are read like plain ones", () => {
  const root = repo({ "docs/ROADMAP.md": withFicha() });
  write(root, "docs/ROADMAP.md", withFicha(linked("`T2`", "—", "**Pendiente**")));

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:5 T2 (odd/tasks/T2.md does not exist).`);
});

test("FS64 C2: a recommendation in a sub-bullet, «Recomiendo», «Nada por ahora» and decomposed accents are accepted", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap() });
  write(root, "docs/ROADMAP.md", roadmap(row("T2", "Pendiente"), row("T3", "Pendiente")));
  write(root, "odd/tasks/T2.md", ficha("- ¿PDF o HTML?\n  - Recomendación: PDF.\n  - Dato que falta: el formato.\n- ¿Color? Recomiendo azul."));
  write(root, "odd/tasks/T3.md", ficha("- Nada por ahora.").normalize("NFD"));

  assertReady(root);
});

test("FS64 C3: old rows the commit does not touch are not checked", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap(row("T1", "Pendiente"), row("T2", "Pendiente")) });
  write(root, "docs/ROADMAP.md", roadmap(row("T1", "Pendiente"), row("T2", "Completada")));

  assertReady(root);
});

test("FS64 C3: a commit that does not touch the roadmap, or a repository without one, never blocks", () => {
  const withRoadmap = repo({ "docs/ROADMAP.md": roadmap(row("T1", "Pendiente")) });
  write(withRoadmap, "a.txt", "b\n");
  assertReady(withRoadmap);

  const without = repo({});
  write(without, "a.txt", "b\n");
  assertReady(without);
});

test("FS64 C4: a cited ficha outside the repository blocks instead of being read", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap() });
  const outside = path.join(path.dirname(root), "T2.md");
  fs.writeFileSync(outside, ficha());
  write(root, "docs/ROADMAP.md", roadmap(row("T2", "Pendiente", "Ficha: `../T2.md`")));

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:5 T2 (../T2.md is outside the repository).`);
  fs.rmSync(outside);
});

test("FS64 C4: a row whose ID is not a valid task ID blocks instead of building a path from it", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap() });
  write(root, "docs/ROADMAP.md", roadmap(row("../x", "Pendiente", "Sin ficha")));

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:5 (the ID is not a valid task ID).`);
});

test("FS64 C4: a ficha Git ignores blocks, because the commit would not carry it", () => {
  const root = repo({ "docs/ROADMAP.md": roadmap(), ".gitignore": "odd/\n" });
  write(root, "docs/ROADMAP.md", roadmap(row("T2", "Pendiente")));
  write(root, "odd/tasks/T2.md", ficha());

  const message = assertBlocked(root);

  assert.equal(message, `${MSG}docs/ROADMAP.md:5 T2 (odd/tasks/T2.md is ignored by Git).`);
});
