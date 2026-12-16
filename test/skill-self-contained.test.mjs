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

test("flow-pr SKILL.md hands the Jira block to its renderer and keeps the drafting guidance and the relay shape", () => {
  const s = read("skills", "flow-pr", "SKILL.md");
  for (const part of [
    "`node ../../scripts/flow-pr-jira.mjs --init`",
    "`--render <path>`",
    "“Cómo validar: write concrete steps a QA or reviewer can follow, not generic instructions”",
    "````text\n<verified publication status>\n\nJIRA COMMENT\n```markdown",
    // Diagnostics rules of the old render gate that still bind error relays.
    "`substep`",
    "unexpected-error",
    "best-effort",
  ]) assert.ok(s.includes(part), part);
  // The render gate and the templates live in scripts/flow-pr-jira.mjs and its tests; the skill no longer repeats them.
  for (const part of [
    "`phase` is exactly `verify`, proving completed verification semantics.",
    "### Cambios técnicos\n- <reviewer-facing change>",
    "#### Compact",
  ]) assert.ok(!s.includes(part), part);
});

test("the Pi flow-pr agent renders the Jira block with the script and relays it byte for byte", () => {
  const s = read("hosts", "pi", "agents", "flow-pr.md");
  assert.match(s, /scripts\/flow-pr-jira\.mjs --init/);
  assert.match(s, /--render/);
  assert.match(s, /byte-for-byte lossless relay payload/);
  assert.match(s, /Never call Jira\./);
});

test("flow-avance SKILL.md carries the full reporting rules: counting and the confirmed continuation selector", () => {
  const s = read("skills", "flow-avance", "SKILL.md");
  for (const part of [
    "Prefer `Pendientes definidas: N, incluida 1 en curso`",
    '"question": "¿Avanzamos con el próximo paso? <paso concreto>",',
    "`User selected: 1. Sí (value: start_next_step)`",
  ]) assert.ok(s.includes(part), part);
});
