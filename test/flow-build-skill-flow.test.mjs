import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// FS59: /flow-build asks everything once at the start and drafts the phases that only need the collected answers in
// parallel. Phases 3-7 all edited ai-instructions.md, so each parallel drafter owns only its own docs and one writer
// composes ai-instructions.md afterwards; the person reviews every document together once, at the end.
const skill = () =>
  readFileSync(fileURLToPath(new URL("../skills/flow-build/SKILL.md", import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const section = (text, heading) => {
  const start = text.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `section ${heading}`);
  const end = text.indexOf("\n## ", start + 1);
  return text.slice(start, end < 0 ? undefined : end);
};

test("flow-build no longer waits for a confirmation between phases", () => {
  const text = skill();

  assert.doesNotMatch(text, /Wait for user confirmation before moving to the next phase/);
  assert.match(section(text, "Stage 3 — Interview (LLM)"), /Never draft a document during the interview/);
});

test("flow-build asks the questions of every phase and the later choices in one interview before drafting", () => {
  const interview = section(skill(), "Stage 3 — Interview (LLM)");

  for (const later of ["AI tool", "framework", "Phases 9-10", "tier"]) assert.match(interview, new RegExp(later), later);
  assert.match(interview, /Is this correct\?/);
});

test("flow-build drafts phases 3-7 in parallel, each owning its docs, and composes ai-instructions.md once", () => {
  const drafting = section(skill(), "Stage 4 — Draft (LLM)");

  assert.match(drafting, /Phases 1 and 2 are drafted first, in order/);
  assert.match(drafting, /in parallel/);
  assert.match(drafting, /owns only its own documents/);
  assert.match(drafting, /single writer composes `ai-instructions\.md`/);
  assert.match(drafting, /Phase 8 runs after/);
});

test("flow-build leaves one final review of every document and never commits or publishes", () => {
  const review = section(skill(), "Stage 5 — Final review (LLM)");

  assert.match(review, /all the generated documents together, once/);
  assert.match(review, /Never commit, push or publish/);
});
