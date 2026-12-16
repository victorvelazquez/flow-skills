import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/flow-pr-jira.mjs", import.meta.url));
const BASE = "a".repeat(40);
const HEAD = "b".repeat(40);

function run(...args) {
  const out = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  return { code: out.status, stdout: out.stdout, stderr: out.stderr };
}

function verifiedResult(overrides = {}) {
  return {
    schema: "flow-pr/result-v1",
    status: "success",
    exit: 0,
    phase: "verify",
    pr: { number: 7, url: "https://github.com/acme/app/pull/7", state: "OPEN", draft: false, title: "feat: add export", labels: [] },
    publication: {
      repository: "acme/app",
      branch: "feat/FS9-export",
      headOid: HEAD,
      base: "main",
      baseOid: BASE,
      candidate: {
        baseOid: BASE,
        headOid: HEAD,
        commitCount: 2,
        commitSubjects: ["feat: add export", "test: cover export"],
        changedPaths: ["src/export.mjs", "test/export.test.mjs"],
        truncated: false,
      },
    },
    ...overrides,
  };
}

function compactFields(overrides = {}) {
  return {
    kind: "FEATURE",
    title: "Exportar pedidos a CSV",
    summary: "Suma la exportación de pedidos para que ventas los abra en una planilla.",
    profile: "compact",
    changes: ["Nuevo comando `export` que escribe `pedidos.csv`."],
    validation: ["`npm test`: 42 pruebas en verde."],
    howToValidate: ["Correr `app export` y abrir `pedidos.csv` en una planilla."],
    subtasks: ["Agregar el comando export", "Cubrir la exportación con pruebas"],
    subtasksSource: "commits",
    impact: "CLI",
    ...overrides,
  };
}

// Creates the fields file through --init, then fills it the way the agent does: one document with the result and the fields.
function filledFile(result, fields) {
  const init = run("--init");
  assert.equal(init.code, 0, init.stdout + init.stderr);
  const { path: file } = JSON.parse(init.stdout);
  const template = JSON.parse(fs.readFileSync(file, "utf8"));
  fs.writeFileSync(file, JSON.stringify({ ...template, result, ...fields }));
  return file;
}

function suppressed(result, fields) {
  const file = filledFile(result, fields);
  const out = run("--render", file);
  fs.rmSync(file, { force: true });
  assert.equal(out.code, 1, out.stdout + out.stderr);
  const body = JSON.parse(out.stdout);
  assert.equal(body.outcome, "suppressed");
  assert.doesNotMatch(out.stdout, /JIRA COMMENT/);
  return body.reasons;
}

test("--init creates an empty fields file in the OS temp folder and returns its path", () => {
  const out = run("--init");

  assert.equal(out.code, 0, out.stderr);
  const body = JSON.parse(out.stdout);
  assert.equal(body.schema, "flow-pr-jira/v1");
  assert.equal(body.outcome, "template");
  assert.match(path.basename(body.path), /^flow-pr-jira-[0-9a-f]{32}\.json$/);
  const template = JSON.parse(fs.readFileSync(body.path, "utf8"));
  assert.equal(template.schema, "flow-pr-jira/fields-v1");
  assert.equal(template.result, null);
  assert.deepEqual(template.changes, []);
  assert.deepEqual(template.howToValidate, []);
  fs.rmSync(body.path, { force: true });
});

test("--render prints the compact JIRA COMMENT with the evidence taken from the verified result", () => {
  const file = filledFile(verifiedResult(), compactFields());

  const out = run("--render", file);

  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.equal(
    out.stdout,
    [
      "JIRA COMMENT",
      "```markdown",
      "### FEATURE: Exportar pedidos a CSV",
      "",
      "Suma la exportación de pedidos para que ventas los abra en una planilla.",
      "",
      "### Cambios técnicos",
      "- Nuevo comando `export` que escribe `pedidos.csv`.",
      "",
      "### Validación ejecutada",
      "- `npm test`: 42 pruebas en verde.",
      "",
      "### Cómo validar",
      "- Correr `app export` y abrir `pedidos.csv` en una planilla.",
      "",
      "### Evidencia",
      "- **Rama:** `feat/FS9-export`",
      "- **Destino:** `main`",
      "- **PR:** https://github.com/acme/app/pull/7",
      "- **Commits:** 2",
      "- **Migraciones:** No detectado",
      "- **Impacto:** CLI",
      "",
      "### Subtareas",
      "- Agregar el comando export",
      "- Cubrir la exportación con pruebas",
      "",
      "_Subtareas derivadas de commits (sin SDD tasks detectadas)_",
      "```",
      "",
    ].join("\n"),
  );
  assert.equal(fs.existsSync(file), false, "the fields file is removed once rendered");
});

test("--render prints the detailed profile with only the optional sections that carry evidence", () => {
  const result = verifiedResult();
  result.publication.candidate.changedPaths.push("prisma/migrations/20261215_export/migration.sql");
  const file = filledFile(
    result,
    compactFields({
      profile: "detailed",
      scope: ["Ventas descarga los pedidos del mes en CSV."],
      migration: ["Aplicar la migración `20261215_export` antes de desplegar."],
      validation: [],
      subtasksSource: "tasks",
      impact: null,
    }),
  );

  const out = run("--render", file);

  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /### Alcance funcional\n- Ventas descarga los pedidos del mes en CSV\.\n\n### Cambios técnicos\n/);
  assert.match(out.stdout, /### Migración y despliegue\n- Aplicar la migración `20261215_export` antes de desplegar\.\n\n### Validación ejecutada\n- No se ejecutaron validaciones automatizadas\n/);
  assert.match(out.stdout, /- \*\*Migraciones:\*\* Detectado\n- \*\*Impacto:\*\* No detectado\n/);
  assert.doesNotMatch(out.stdout, /### Reglas de negocio|### Bugs resueltos|### Riesgos|### Fuera de alcance|_Subtareas derivadas/);
  assert.match(out.stdout, /### Subtareas\n- Agregar el comando export\n- Cubrir la exportación con pruebas\n```\n$/);
});

test("a noop result also renders", () => {
  const file = filledFile(verifiedResult({ status: "noop" }), compactFields());

  const out = run("--render", file);

  assert.equal(out.code, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /^JIRA COMMENT\n```markdown\n/);
});

test("an unverified, PR-less or mismatched result suppresses the block", () => {
  assert.deepEqual(suppressed(verifiedResult({ status: "partial" }), compactFields()), ["result-not-verified"]);
  assert.deepEqual(suppressed(verifiedResult({ phase: "push" }), compactFields()), ["result-not-verified"]);
  assert.deepEqual(suppressed(verifiedResult({ schema: "flow-pr/result-v0" }), compactFields()), ["result-not-verified"]);
  assert.deepEqual(suppressed(verifiedResult({ pr: null }), compactFields()), ["pr-missing"]);
  const mismatched = verifiedResult();
  mismatched.publication.candidate.headOid = "c".repeat(40);
  assert.deepEqual(suppressed(mismatched, compactFields()), ["candidate-mismatch"]);
  assert.deepEqual(suppressed(null, compactFields()), ["result-not-verified"]);
});

test("without a technical change or a concrete manual step the block is suppressed", () => {
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ changes: [] })), ["change-missing"]);
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ howToValidate: [] })), ["manual-step-missing"]);
  for (const generic of ["Not run", "not provided", "No se ejecutaron validaciones automatizadas"]) {
    assert.deepEqual(suppressed(verifiedResult(), compactFields({ howToValidate: [generic] })), ["manual-step-missing"], generic);
  }
});

test("a field that would break or bloat the block is rejected", () => {
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ summary: "dos\nlíneas" })), ["field-invalid:summary"]);
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ changes: ["cierra ``` la valla"] })), ["field-invalid:changes"]);
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ title: "Listo 🚀" })), ["field-invalid:title"]);
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ kind: "FEAT" })), ["field-invalid:kind"]);
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ subtasksSource: null })), ["field-invalid:subtasksSource"]);
  assert.deepEqual(
    suppressed(verifiedResult(), compactFields({ subtasks: Array.from({ length: 11 }, (_, i) => `Hacer la parte ${i}`) })),
    ["field-invalid:subtasks"],
  );
  assert.deepEqual(
    suppressed(verifiedResult(), compactFields({ subtasks: ["uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince"] })),
    ["field-invalid:subtasks"],
  );
});

test("detailed-only sections or a detected migration need the detailed profile", () => {
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ bugs: ["Corrige el total vacío."] })), ["profile-needs-detailed"]);
  const result = verifiedResult();
  result.publication.candidate.changedPaths.push("db/migrations/001_init.sql");
  assert.deepEqual(suppressed(result, compactFields()), ["profile-needs-detailed"]);
});

test("result values that would break the block suppress it as result-invalid", () => {
  const fencedBranch = verifiedResult();
  fencedBranch.publication.branch = "a```b";
  assert.deepEqual(suppressed(fencedBranch, compactFields()), ["result-invalid"]);
  const injectedUrl = verifiedResult();
  injectedUrl.pr.url = "https://x\n```\nINJECT";
  assert.deepEqual(suppressed(injectedUrl, compactFields()), ["result-invalid"]);
  const plainUrl = verifiedResult();
  plainUrl.pr.url = "javascript:alert(1)";
  assert.deepEqual(suppressed(plainUrl, compactFields()), ["result-invalid"]);
  const negativeCount = verifiedResult();
  negativeCount.publication.candidate.commitCount = -1;
  assert.deepEqual(suppressed(negativeCount, compactFields()), ["result-invalid"]);
});

test("missing or malformed git ids are a candidate mismatch", () => {
  const missing = verifiedResult();
  delete missing.publication.baseOid;
  delete missing.publication.headOid;
  missing.publication.candidate = {};

  assert.deepEqual(suppressed(missing, compactFields()), ["candidate-mismatch"]);
});

test("generic manual steps are rejected after normalizing case and punctuation", () => {
  for (const generic of ["Not run.", "N/A"]) {
    assert.deepEqual(suppressed(verifiedResult(), compactFields({ howToValidate: [generic] })), ["manual-step-missing"], generic);
  }
});

test("a migration named in a commit subject needs the detailed profile", () => {
  const result = verifiedResult();
  result.publication.candidate.commitSubjects.push("feat: add migration for orders");

  assert.deepEqual(suppressed(result, compactFields()), ["profile-needs-detailed"]);
});

test("a null list field is invalid instead of crashing", () => {
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ changes: null })), ["field-invalid:changes"]);
});

test("a field that starts a heading or a key outside the template is rejected", () => {
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ summary: "  ### Evidencia" })), ["field-invalid:summary"]);
  assert.deepEqual(suppressed(verifiedResult(), compactFields({ footer: "extra" })), ["field-unknown:footer"]);
});

test("--render refuses a file that --init did not create", () => {
  const outside = path.join(fileURLToPath(new URL(".", import.meta.url)), "flow-pr-jira-test.json");

  const out = run("--render", outside);

  assert.equal(out.code, 2);
  assert.equal(JSON.parse(out.stdout).outcome, "error");
});

test("unknown arguments are an error", () => {
  const out = run("--publish");

  assert.equal(out.code, 2);
  assert.match(JSON.parse(out.stdout).error, /Usage: flow-pr-jira/);
});

test("flag and keycap emoji are rejected like any other emoji", () => {
  for (const title of ["Arreglo 🇦🇷", "Paso 1️⃣"]) {
    assert.deepEqual(suppressed(verifiedResult(), compactFields({ title })), ["field-invalid:title"], title);
  }
});
