import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS56: scripts/flow-avance.mjs does the counting of /flow-avance (rows by state, the route ordered by dependencies,
// the next row and the debt inventory) and answers in JSON; the agent only writes the report.
const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(repoRoot, "scripts", "flow-avance.mjs");
const debtScript = path.join(repoRoot, "scripts", "flow-debt.mjs");

function roadmap(rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  const columns = ["ID", "Entrega", "Depende de", "Estado", "Notas"];
  return `# Roadmap\n\n${line(columns)}\n${line(columns.map(() => "---"))}\n${rows.map(line).join("\n")}\n`;
}

const ROADMAP = roadmap([
  ["A1", "Hecha", "—", "Completada", "PR #1"],
  ["A2", "Espera a A4", "A4", "Pendiente", "x"],
  ["A3", "Trabado", "—", "Bloqueada", "Falta la decisión de la persona"],
  ["A4", "La siguiente", "A1, otro-proyecto", "Pendiente", "x"],
  ["A5", "Empezada", "—", "En curso", "x"],
]);

function repo(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "flow-avance-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const init = spawnSync("git", ["init", "-q"], { cwd: root, encoding: "utf8" });
  assert.equal(init.status, 0, init.stderr);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

function run(cwd) {
  const result = spawnSync(process.execPath, [script], { cwd, encoding: "utf8" });
  return { status: result.status, stderr: result.stderr, json: JSON.parse(result.stdout) };
}

function debt(root, ...args) {
  const result = spawnSync(process.execPath, [debtScript, ...args], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stdout);
  return JSON.parse(result.stdout);
}

function applyDebt(root, ...prepareArgs) {
  const prepared = debt(root, ...prepareArgs);
  return debt(root, "execute", "--handle", prepared.preparation, "--host-approval", "approved");
}

const draft = (title, priority) => ({
  schema: "flow-debt-draft/v1",
  title,
  problem: "The current behavior is unclear when a retry is requested.",
  priority,
  severity: "medium",
  scope: ["scripts/example.mjs"],
  acceptanceCriteria: ["Document the retry outcome."],
  verification: ["Read the documented retry outcome."],
  producer: { kind: "manual", reference: "local-observation" },
  evidence: [{ reference: "manual:local-observation", summary: "Observed behavior needs documentation." }],
});

test("C1: counts the rows of docs/ROADMAP.md by state, with the total", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP });

  const { status, json } = run(cwd);

  assert.equal(status, 0);
  assert.equal(json.schema, "flow-avance/v1");
  assert.equal(json.outcome, "ok");
  assert.deepEqual(json.counts, { Pendiente: 2, "En curso": 1, Completada: 1, Bloqueada: 1 });
  assert.equal(json.total, 5);
  assert.deepEqual(json.inProgress, ["A5"]);
});

test("C2: the route orders the open rows by their table dependencies, says which row is next and why a row is blocked", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP });

  const { json } = run(cwd);

  assert.deepEqual(
    json.route.map((row) => row.id),
    ["A3", "A4", "A2", "A5"],
  );
  const a2 = json.route.find((row) => row.id === "A2");
  assert.deepEqual(a2.openDependencies, ["A4"]);
  const a4 = json.route.find((row) => row.id === "A4");
  assert.deepEqual(a4.openDependencies, []);
  assert.deepEqual(a4.informativeDependencies, ["otro-proyecto"]);
  assert.equal(a4.entrega, "La siguiente");
  assert.equal(json.route.find((row) => row.id === "A3").reason, "Falta la decisión de la persona");
  assert.deepEqual(json.next, { id: "A4", entrega: "La siguiente" });
});

test("C2: a dependency cycle keeps its rows in the route, marked, and no row of the cycle is next", (t) => {
  const cwd = repo(t, {
    "docs/ROADMAP.md": roadmap([
      ["B1", "Uno", "B2", "Pendiente", "x"],
      ["B2", "Dos", "B1", "Pendiente", "x"],
    ]),
  });

  const { status, json } = run(cwd);

  assert.equal(status, 0);
  assert.deepEqual(json.route.map((row) => [row.id, row.cycle]), [["B1", true], ["B2", true]]);
  assert.equal(json.next, null);
});

test("C3: lists the pending and promoted debt with their counts; done only counts and archived is left out", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP });
  applyDebt(cwd, "prepare-create", "--draft-json", JSON.stringify([draft("Debt pending", "p1"), draft("Debt promoted", "p2")]));
  const promoted = debt(cwd, "list", "--status", "all").items.find((item) => item.draft.title === "Debt promoted");
  applyDebt(cwd, "prepare-promote", "--id", promoted.id, "--row", "A2");

  const { json } = run(cwd);

  assert.equal(json.debt.ok, true);
  assert.equal(json.debt.availability, "available");
  assert.deepEqual(json.debt.counts, { pending: 1, promoted: 1, done: 0 });
  assert.deepEqual(json.debt.pending.map(({ title, priority }) => ({ title, priority })), [{ title: "Debt pending", priority: "p1" }]);
  assert.deepEqual(json.debt.promoted.map(({ title, roadmapId }) => ({ title, roadmapId })), [{ title: "Debt promoted", roadmapId: "A2" }]);
});

test("C3: without a debt store the debt is absent and empty", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP });

  const { json } = run(cwd);

  assert.deepEqual(json.debt, { ok: true, availability: "absent", counts: { pending: 0, promoted: 0, done: 0 }, pending: [], promoted: [] });
});

test("C4: writes nothing, and a missing roadmap answers no-roadmap with exit 1", (t) => {
  const cwd = repo(t, { "docs/ROADMAP.md": ROADMAP });
  const before = fs.readFileSync(path.join(cwd, "docs", "ROADMAP.md"));

  run(cwd);

  assert.ok(fs.readFileSync(path.join(cwd, "docs", "ROADMAP.md")).equals(before), "the roadmap stays byte-identical");
  assert.equal(fs.existsSync(path.join(cwd, ".flow")), false, "no debt store is created");
  const empty = repo(t, { "README.md": "x\n" });
  const { status, json } = run(empty);
  assert.equal(status, 1);
  assert.equal(json.outcome, "no-roadmap");
});
