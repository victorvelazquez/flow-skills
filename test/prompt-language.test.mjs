import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

// A new Pi session only sees the expanded prompt, which is written in English, so the reply language must be set inside it.
const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "hosts", "pi", "prompts");
const read = (f) => readFileSync(path.join(dir, f), "utf8");

for (const f of ["flow-next.md", "flow-ship.md", "flow-base.md", "flow-commit.md", "flow-pr.md", "flow-playbook-sync.md"]) {
  test(`${f} tells the agent to answer the person in Spanish and keep artifacts and identifiers unchanged`, () => {
    const p = read(f);
    assert.match(p, /Always respond to the person in Spanish/);
    assert.match(p, /keep their own language rules/);
    assert.match(p, /identifiers and paths stay unchanged/);
  });
}
