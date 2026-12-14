import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS66: when /flow-pr blocks on an exception gate (size, regression test, dependency reasons), the principal agent drafts the
// motive only from the script's `blocker.data` and the person chooses, through the host's question tool, to accept it, edit
// it or cancel. Without that choice no exception is filled, and cancel publishes nothing. Screens and risk stay the person's
// own words, as before. The contract is the text the agents read, so these tests pin it (the runtime side is pinned in
// flow-pr-size.test.mjs and flow-pr-diff-rules.test.mjs).
const root = (...p) => fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url));
const read = (...p) => readFileSync(root(...p), "utf8").replace(/\r\n/g, "\n");
const PR_PROMPT = () => read("hosts", "pi", "prompts", "flow-pr.md");
const SHIP_PROMPT = () => read("hosts", "pi", "prompts", "flow-ship.md");
const PR_AGENT = () => read("hosts", "pi", "agents", "flow-pr.md");
const PR_SKILL = () => read("skills", "flow-pr", "SKILL.md");
const SHIP_SKILL = () => read("skills", "flow-ship", "SKILL.md");
const principals = () => [
  ["flow-pr prompt", PR_PROMPT()],
  ["flow-ship prompt", SHIP_PROMPT()],
  ["flow-pr skill", PR_SKILL()],
  ["flow-ship skill", SHIP_SKILL()],
];

test("an exception gate is answered with a motive drafted only from blocker.data, never from an unobserved claim", () => {
  for (const [name, text] of principals()) {
    for (const gate of ["size-exceeded", "regression-test-missing", "dependency-unjustified"])
      assert.ok(text.includes(`\`${gate}\``), `${name}: ${gate}`);
    assert.match(text, /only from (its|the blocker's) `blocker\.data`/, name);
  }
});

test("the person chooses with ask_user_choice: accept, edit or cancel; cancel publishes nothing", () => {
  for (const [name, text] of principals()) {
    assert.match(text, /`ask_user_choice`/, name);
    assert.match(text, /accept, edit or cancel/, name);
    assert.match(text, /cancel(ling)? (stops|ends)[^.]*nothing (is )?(pushed or )?published/i, name);
  }
});

test("without the person's choice no exception is filled: no answer, an error or an unknown answer stops like a cancel", () => {
  for (const [name, text] of principals())
    assert.match(text, /no answer, an error or an unknown answer (is|counts as) a cancel/i, name);
});

test("the publisher runs again at most once, carrying the chosen motive verbatim and marked as proposed by the agent", () => {
  for (const [name, text] of principals()) assert.match(text, /again at most once/, name);
  for (const [name, text] of [["flow-pr skill", PR_SKILL()], ["flow-pr agent", PR_AGENT()]]) {
    assert.match(text, /Propuesto por el agente y aceptado por la persona: /, name);
    for (const field of ["sizeException", "regressionException", "dependencyReasons"])
      assert.ok(text.includes(`\`${field}\``), `${name}: ${field}`);
  }
});

test("risk and screens stay the person's own: the chain never fills riskException, risk, uiReviewed or uiPilot", () => {
  const ship = SHIP_SKILL();
  const rule = ship.split("\n").find((line) => line.includes("never skip a gate") || line.includes("Never skip a gate"));
  assert.ok(rule, "the never-skip rule");
  for (const field of ["riskException", "risk", "uiReviewed", "uiPilot", "smellIgnores"])
    assert.ok(rule.includes(`\`${field}\``), field);
  assert.match(rule, /only through `\/flow-commit` or `\/flow-pr` itself/);
  assert.doesNotMatch(rule, /`sizeException`, `regressionException`, `dependencyReasons`, `riskException`/);
});
