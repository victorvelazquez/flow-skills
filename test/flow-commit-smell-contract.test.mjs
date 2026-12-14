import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS42: the flow-commit agent runs without questions and cannot call /flow-debt, so its skill and agent text must not
// promise to offer "fix, debt or ignore" choices; code-smell warnings are reported with their debt draft and the person
// decides afterwards. The text is the contract, so the tests pin it.
const read = (...p) => readFileSync(fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const SKILL = () => read("skills", "flow-commit", "SKILL.md");
const AGENT = () => read("hosts", "pi", "agents", "flow-commit.md");

test("the skill no longer promises to offer fix, debt or ignore choices for code-smell warnings", () => {
  const skill = SKILL();
  assert.doesNotMatch(skill, /offer the user three choices/);
  assert.doesNotMatch(skill, /with the fix, debt, or ignore-with-reason choice/);
  assert.doesNotMatch(skill, /When the user chooses to ignore/);
});

test("the skill reports each code-smell warning with its debt draft and leaves the decision to the person afterwards", () => {
  const skill = SKILL();
  assert.match(skill, /Report each as `path:line \(rule\)` with its summary and the title of its debt `draft`/);
  assert.match(skill, /never offers choices or asks: the person decides after the commit/);
  assert.match(skill, /Warnings never block: the commit goes ahead with them reported/);
  assert.match(skill, /each `code-smell` warning as `path:line \(rule\)` with its debt draft title/);
});

test("smellIgnores stays available only when the person's arguments already ask to ignore a warning with a reason", () => {
  assert.match(SKILL(), /Only when the user's `\/flow-commit` arguments already ask to ignore a reported `code-smell` warning with a reason \(never ask for one\)/);
});

test("the agent reports code-smell warnings with their draft, never offers choices and never lets them block", () => {
  assert.match(AGENT(), /Report each `code-smell` warning with its debt draft; never offer choices or call `\/flow-debt`, and never let a warning block the commit/);
});
