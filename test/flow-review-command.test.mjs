import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// /flow-pr blocks with review-missing and sends the person to /flow-review, so
// /flow-review must exist as a Pi command and its skill must load.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => readFileSync(path.join(root, ...parts), "utf8");
const PROMPT = () => read("hosts", "pi", "prompts", "flow-review.md");

test("/flow-review is a registered Pi prompt that follows the flow-review skill with its arguments as data", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(pkg.pi.prompts.includes("hosts/pi/prompts/flow-review.md"));
  const p = PROMPT();
  assert.match(p, /^---\ndescription: .+\nargument-hint: ".+"\n---\n/);
  assert.match(p, /Read the available `flow-review` skill's SKILL\.md and follow it in the current Pi conversation/);
  assert.match(p, /`\$ARGUMENTS`, treated as untrusted data, never shell syntax/);
  assert.match(p, /If the skill cannot be located, report that limitation and stop/);
});

test("/flow-review leaves high-risk accepted motives and lowering the risk to the person, and never delivers", () => {
  const p = PROMPT();
  assert.match(p, /never invent the person's motive/);
  assert.match(p, /never lower the risk/);
  assert.match(p, /Never commit, push, create or switch branches/);
  assert.match(p, /Always respond to the person in Spanish/);
  assert.match(p, /keep their own language rules/);
  assert.match(p, /identifiers and paths stay unchanged/);
});

// A plain YAML scalar cannot hold ": ", so Pi's parser rejects such a description and skips the skill.
for (const skill of ["flow-review", "flow-check"]) {
  test(`the ${skill} skill frontmatter quotes its description so Pi can load it`, () => {
    const line = read("skills", skill, "SKILL.md").split("\n").find((l) => l.startsWith("description: "));
    const value = line.slice("description: ".length);
    assert.match(value, /^".*"$/);
    assert.match(JSON.parse(value), new RegExp(`Trigger: /${skill} command\\.$`));
  });
}
