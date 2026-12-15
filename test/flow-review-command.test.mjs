import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

// /flow-pr blocks with review-missing and sends the person to /flow-review, so
// /flow-review must exist as a Pi command and its skill must load. Since FS52b
// the command is the extension's (test/flow-commands-extension.test.mjs), and
// it replaces the prompt: both with the same name would not coexist.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => readFileSync(path.join(root, ...parts), "utf8");

test("/flow-review is no longer a Pi prompt: the extension command replaces it", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(!pkg.pi.prompts.includes("hosts/pi/prompts/flow-review.md"));
  assert.equal(existsSync(path.join(root, "hosts", "pi", "prompts", "flow-review.md")), false);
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
