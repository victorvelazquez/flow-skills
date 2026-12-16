import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS63: when /flow-docs-sync has 3 or more docs to update, each one is written by its own subagent in parallel; with
// 1 or 2 the main agent keeps updating them itself. The cache is refreshed once, only after every doc is done.
const skill = () =>
  readFileSync(fileURLToPath(new URL("../skills/flow-docs-sync/SKILL.md", import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const section = (text, heading) => {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `section ${heading}`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end < 0 ? undefined : end);
};

test("flow-docs-sync writes 3 or more docs in parallel, one subagent per doc that owns only its doc", () => {
  const updates = section(skill(), "Parallel updates");

  assert.match(updates, /3 or more/);
  assert.match(updates, /one subagent per document, in parallel/);
  assert.match(updates, /owns only its own document/);
});

test("flow-docs-sync keeps updating 1 or 2 docs in the main agent", () => {
  const updates = section(skill(), "Parallel updates");

  assert.match(updates, /With 1 or 2 documents, the main agent updates them itself/);
});

test("flow-docs-sync refreshes the cache once, only after every doc is finished", () => {
  const text = skill();

  assert.match(section(text, "Parallel updates"), /Run `--update-cache` once, only after every writer finished/);
  assert.match(section(text, "Restrictions"), /NEVER run `--update-cache` while a document is unfinished or a writer failed/);
});
