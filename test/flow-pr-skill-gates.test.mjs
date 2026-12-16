import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS53b: the runtime already blocks each /flow-pr gate with its own code (pinned in flow-pr-*.test.mjs), so the skill keeps
// one line per gate, naming its code, its recovery and what only the agent can do; the drafting guidance stays untouched.
const root = (...p) => fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url));
const read = (...p) => readFileSync(root(...p), "utf8").replace(/\r\n/g, "\n");
const skill = () => read("skills", "flow-pr", "SKILL.md");
const section = (text, heading) => {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `section ${heading}`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end < 0 ? undefined : end);
};
const gateLines = () => section(skill(), "Runtime gates").split("\n").filter((line) => line.startsWith("- "));

const GATES = {
  "Local checks": ["checks-failed", "fix-checks", "commit-status-failed"],
  Size: ["size-exceeded", "split-or-except", "size-config-invalid", "fix-size-config", "label-missing", "create-label"],
  "Diff rules": [
    "regression-test-missing",
    "add-regression-test",
    "dependency-unjustified",
    "justify-dependencies",
    "migration-rollback-missing",
    "explain-migration-rollback",
  ],
  "Acceptance criteria": ["criteria-unverified", "verify-criteria"],
  Review: ["review-missing"],
  Screens: ["ui-review-pending", "review-screens", "ui-config-invalid", "fix-ui-config"],
};

test("the Runtime gates section keeps one line per gate, each naming its blocker codes and recoveries", () => {
  const lines = gateLines();
  assert.equal(lines.length, Object.keys(GATES).length, "one line per gate");
  for (const [gate, codes] of Object.entries(GATES)) {
    const line = lines.find((l) => l.startsWith(`- ${gate}`));
    assert.ok(line, `${gate} line`);
    for (const code of codes) assert.ok(line.includes(`\`${code}\``), `${gate}: ${code}`);
  }
});

test("each gate code lives in its own line: Hard Rules no longer repeat the gate mechanics", () => {
  const rules = section(skill(), "Hard Rules");
  for (const marker of ["`checks-failed`", "`size-config-invalid`", "`migration-rollback-missing`", "`ui-config-invalid`", "`--risk high`"])
    assert.ok(!rules.includes(marker), `Hard Rules repeat ${marker}`);
});

test("the gate lines keep what only the agent does: ask the person, never invent, never write the runtime sections", () => {
  const text = section(skill(), "Runtime gates");
  assert.match(text, /never write or edit the body sections the runtime appends/);
  assert.match(text, /ask the person how it is applied and rolled back \([^)]*\) and write their answer, never an invented one/);
  assert.match(text, /for `adr`, ask whether the change needs an ADR/);
  assert.match(text, /relay its `gh label create` command to the person, who creates the label and runs `\/flow-pr` again/);
  assert.match(text, /\(for a contract, how its consumers keep working\)/);
  assert.match(text, /`criteriaEvidence` set for an `UNCOVERED` task blocks, so remove it/);
  assert.match(text, /needs write access to the target repository/);
  assert.match(text, /with the pilot the status is `PENDING`/);
});

test("the gate lines follow the order finalize() runs them: size, rules, criteria, checks, review, screens", () => {
  const order = gateLines().map((line) => line.slice(2).split(":")[0].replace(/ \(.*\)$/, ""));
  assert.deepEqual(order, ["Size", "Diff rules", "Acceptance criteria", "Local checks", "Review", "Screens"]);
});

test("the Pi copies only name the gates: no gate mechanics are repeated outside the skill", () => {
  for (const file of [["hosts", "pi", "agents", "flow-pr.md"], ["hosts", "pi", "prompts", "flow-pr.md"]]) {
    const text = read(...file);
    for (const mechanic of ["<!-- flow-pr:", "/flow-check --auto", "--risk high", ".flow/size.json"])
      assert.ok(!text.includes(mechanic), `${file.join("/")}: ${mechanic}`);
  }
});

test("the drafting guidance is not trimmed: title and body drafting, Jira fields and evidence rules stay", () => {
  const s = skill();
  assert.match(s, /Use compact repository, PR, commit, changed-path, and optional template facts to draft title\/body/);
  assert.match(s, /Never invent tests, checks, issue links, migrations, evidence, impact, labels, or chain context/);
  for (const heading of ["### Fields", "### Evidence Rules", "## Exception choice"]) assert.ok(s.includes(`\n${heading}\n`), heading);
});
