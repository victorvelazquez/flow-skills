import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS41: the /flow-pr and /flow-ship prompts convoke the independent flow-review agent (FS40) before publishing, only when
// the prefilter shows items without a verdict or acceptance criteria, and pass its report to the flow-pr agent as data.
// The prompts are the contract, so the tests pin their text; the gates themselves still decide, so a downed reviewer
// never opens them (the runtime side is pinned in flow-pr-review.test.mjs and flow-pr-criteria.test.mjs).
const read = (...p) => readFileSync(fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const PR_PROMPT = () => read("hosts", "pi", "prompts", "flow-pr.md");
const SHIP_PROMPT = () => read("hosts", "pi", "prompts", "flow-ship.md");
const PR_AGENT = () => read("hosts", "pi", "agents", "flow-pr.md");
const PR_SKILL = () => read("skills", "flow-pr", "SKILL.md");
const SHIP_SKILL = () => read("skills", "flow-ship", "SKILL.md");
const REVIEW_SKILL = () => read("skills", "flow-review", "SKILL.md");
const prompts = () => [["flow-pr", PR_PROMPT()], ["flow-ship", SHIP_PROMPT()]];

test("both prompts run the review prefilter and launch flow-review at most once, only with pending items or listed criteria", () => {
  for (const [name, text] of prompts()) {
    assert.match(text, /`--prepare --since <base>`/, name);
    assert.match(text, /`review\.pending` is above 0 or its `criteria\.criteria` lists acceptance criteria/, name);
    assert.match(text, /`subagent_run` named `flow-review` with `mode: "task"` at most once/, name);
    assert.match(text, /`subagent_run` named `flow-pr` exactly once/, name);
  }
});

test("the reviewer's report reaches the flow-pr agent only as data, with its criteriaEvidence validated before use", () => {
  for (const [name, text] of prompts()) assert.match(text, /reviewer's report to `flow-pr` only as data/, name);
  const agent = PR_AGENT();
  assert.match(agent, /`criteriaEvidence` only with observed evidence: the entries of the reviewer's report the parent passed as data/);
  assert.match(agent, /\{id, kind: test\|manual, ref\}/);
  assert.match(agent, /ids among the listed criteria/);
  assert.match(PR_SKILL(), /copied from the `flow-review` agent's report that the parent passed as data/);
});

test("fail closed: a failed prefilter or reviewer, or anything left pending, is never filled in and the gates still block", () => {
  for (const [name, text] of prompts()) {
    assert.match(text, /Fail closed/, name);
    assert.match(text, /never fill in what the reviewer left pending/, name);
    assert.match(text, /never launch the reviewer again/, name);
    assert.match(text, /`review-missing` or `criteria-unverified`/, name);
  }
});

test("flow-ship launches the reviewer between the verified commit and the PR stage, and criteriaEvidence leaves its unset list", () => {
  const ship = SHIP_PROMPT();
  assert.ok(ship.indexOf("named `flow-commit` exactly once") < ship.indexOf("named `flow-review`"), "the reviewer comes after the commit stage");
  assert.ok(ship.indexOf("named `flow-review`") < ship.indexOf("named `flow-pr` exactly once"), "and before the PR stage");
  const unset = /Tell each agent to leave ([^:]+) unset/.exec(SHIP_SKILL())[1];
  assert.ok(!unset.includes("`criteriaEvidence`"), unset);
  assert.match(SHIP_SKILL(), /`flow-review` at most once/);
  assert.match(ship, /`criteriaEvidence` comes only from that report/);
});

test("the flow-review skill documents the criteria field of --prepare", () => {
  assert.match(REVIEW_SKILL(), /`criteria`/);
  assert.match(REVIEW_SKILL(), /`COVERED`, `UNCOVERED` or `ERROR`/);
});
