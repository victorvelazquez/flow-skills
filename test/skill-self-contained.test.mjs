import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// Gentle Shell 5.x only exempts each indexed skill's own SKILL.md from its outside-worktree prompt. A skill that a subagent
// or the autopilot runs from another repository must therefore be self-contained: no reference file beside SKILL.md, and no
// host file pointing at one, or the read stops on an access prompt nobody can answer.
const root = (...p) => fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url));
const read = (...p) => readFileSync(root(...p), "utf8").replace(/\r\n/g, "\n");
const SELF_CONTAINED = ["flow-pr", "flow-avance"];

test("flow-pr and flow-avance ship only SKILL.md and never point at a references/ file", () => {
  for (const skill of SELF_CONTAINED) {
    assert.deepEqual(readdirSync(root("skills", skill)), ["SKILL.md"], skill);
    assert.doesNotMatch(read("skills", skill, "SKILL.md"), /references\//, skill);
  }
});

test("the Pi agents and the flow-pr, flow-avance and flow-ship prompts never point at a references/ file", () => {
  const files = [
    ...readdirSync(root("hosts", "pi", "agents")).map((f) => ["hosts", "pi", "agents", f]),
    ...["flow-pr.md", "flow-avance.md", "flow-ship.md"].map((f) => ["hosts", "pi", "prompts", f]),
  ];
  for (const f of files) assert.doesNotMatch(read(...f), /references\//, f.join("/"));
});

test("flow-pr SKILL.md carries the full output contract: render gate, relay shape and Jira templates", () => {
  const s = read("skills", "flow-pr", "SKILL.md");
  for (const part of [
    "`phase` is exactly `verify`, proving completed verification semantics.",
    "````text\n<verified publication status>\n\nJIRA COMMENT\n```markdown",
    "### Cambios técnicos\n- <reviewer-facing change>",
    "_Subtareas derivadas de commits (sin SDD tasks detectadas)_",
  ]) assert.ok(s.includes(part), part);
});

test("flow-avance SKILL.md carries the full reporting rules: counting and the confirmed continuation selector", () => {
  const s = read("skills", "flow-avance", "SKILL.md");
  for (const part of [
    "Prefer `Pendientes definidas: N, incluida 1 en curso`",
    '"question": "¿Avanzamos con el próximo paso? <paso concreto>",',
    "`User selected: 1. Sí (value: start_next_step)`",
  ]) assert.ok(s.includes(part), part);
});
