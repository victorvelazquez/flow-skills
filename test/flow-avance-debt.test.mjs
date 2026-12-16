import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS22c pins the text that makes the report show the /flow-debt inventory; since FS56 scripts/flow-avance.mjs reads it.
const root = (...p) => fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url));
const SKILL_PATH = root("skills", "flow-avance", "SKILL.md");
const SKILL = () => readFileSync(SKILL_PATH, "utf8").replace(/\r\n/g, "\n");
const LABEL = "**🧾 DEUDA TÉCNICA**";
const COMMAND = "node ../../scripts/flow-avance.mjs";

test("flow-avance reads the debt inventory through its read-only runtime, resolved from its SKILL.md, which calls flow-debt list", () => {
  const s = SKILL();
  assert.ok(s.includes(COMMAND), "the command is named exactly");
  assert.ok(existsSync(resolve(dirname(SKILL_PATH), "../../scripts/flow-avance.mjs")), "the relative path resolves to the runtime");
  assert.match(s, /`flow-debt.mjs list --status all`/);
  assert.match(s, /only command the report phase may run/);
  assert.match(s, /never `\.flow\/debt\/backlog\.json` directly/);
});

test("flow-avance shows pending, promoted and done debt under its own label in both the contract and the presentation", () => {
  const s = SKILL();
  const contract = s.slice(s.indexOf("## Output Contract"), s.indexOf("## Reporting Rules"));
  const presentation = s.slice(s.indexOf("### Presentation"), s.indexOf("### Confirmed continuation"));
  assert.ok(contract.includes(LABEL));
  const item = "- **🧾 DEUDA TÉCNICA:**";
  assert.ok(presentation.includes(item));
  assert.ok(presentation.indexOf(item) > presentation.indexOf("- **📋 RUTA PENDIENTE · EN ORDEN:**"));
  assert.ok(presentation.indexOf(item) < presentation.indexOf("- **🔎 POR CONFIRMAR**"));
  assert.match(s, /`pending`, `promoted` and `done`/);
  assert.match(s, /`roadmapId`/);
  assert.match(s, /`archived` items are not shown/);
});

test("flow-avance keeps debt out of the delivery-task count and degrades without blocking", () => {
  const s = SKILL();
  assert.match(s, /Debt items are not delivery tasks/);
  assert.match(s, /never add them to \*\*📊 BALANCE DE TAREAS\*\*/);
  assert.match(s, /`availability: "absent"`/);
  assert.match(s, /\*\*🔎 EVIDENCIA Y LÍMITES\*\*/);
  assert.match(s, /without retrying/);
});

test("flow-avance renders the debt group in its example", () => {
  const s = SKILL();
  const example = s.slice(s.indexOf("#### Rendering example"));
  assert.ok(example.includes(LABEL));
  assert.match(example, /Pendiente: \d+ · Promovida: \d+ · Hecha: \d+/);
});
