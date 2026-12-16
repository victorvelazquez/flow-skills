import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// The independent reviewer gives the verdicts /flow-pr asks for. Whoever
// implemented never judges their own work, and accepting a problem or lowering
// the risk stays the person's decision.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const AGENT = () => readFileSync(path.join(root, "hosts", "pi", "agents", "flow-review.md"), "utf8");
const frontmatter = () => AGENT().match(/^---\n([\s\S]*?)\n---\n/)[1];

test("the flow-review agent can read and run commands but has no edit tool", () => {
  const head = frontmatter();
  assert.match(head, /^name: flow-review$/m);
  assert.match(head, /^description: .+$/m);
  assert.match(head, /^tools:\n {2}- read\n {2}- bash$/m);
  assert.doesNotMatch(head, /- (edit|write)\b/);
});

test("the agent judges with a clean context and signs only ok or fixed with --by reviewer", () => {
  const body = AGENT();
  assert.match(body, /without the conversation of whoever implemented/);
  assert.match(body, /--by reviewer/);
  assert.match(body, /Record only `ok` or `fixed`/);
});

test("the agent never records accepted nor a riskException: it stops and asks the person", () => {
  const body = AGENT();
  assert.match(body, /Never record `accepted`/);
  assert.match(body, /never write or propose a `riskException`/);
  assert.match(body, /stop and ask the person/);
});

test("the agent never edits code and reports each problem with file:line", () => {
  const body = AGENT();
  assert.match(body, /Never edit, create or delete repository files/);
  assert.match(body, /`file:line`/);
  assert.match(body, /Never commit, push, create or switch branches/);
});

test("the agent returns criteriaEvidence only from observed evidence, in its report", () => {
  const body = AGENT();
  assert.match(body, /`criteriaEvidence`/);
  assert.match(body, /a test file present in `HEAD`/);
  assert.match(body, /a manual step you ran and saw pass/);
  assert.match(body, /never invented/);
  assert.match(body, /in your report/);
});

test("the agent states that --by reviewer is a declaration, not proof of who ran it", () => {
  assert.match(AGENT(), /`--by reviewer` is a declaration, not proof/);
});

test("criteriaEvidence of kind test carries only the bare test file path in ref (FS72)", () => {
  const body = AGENT();
  assert.match(body, /`ref` is only the repository-relative path of the test file/);
  assert.match(body, /never a test name or a description/);
});
