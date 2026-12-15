import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

// The judgment of flow-next is the text the agent reads (its script is tested in flow-next-script.test.mjs), so the tests pin that text and
// the wiring that makes `/flow-next` exist (skill, prompt, package.json, README).
const root = (...p) => fileURLToPath(new URL(`../${p.join("/")}`, import.meta.url));
const read = (...p) => readFileSync(root(...p), "utf8").replace(/\r\n/g, "\n");
const SKILL = () => read("skills", "flow-next", "SKILL.md");
const PROMPT = () => read("hosts", "pi", "prompts", "flow-next.md");
const pkg = () => JSON.parse(read("package.json"));

// The text from a heading (or label) to the next one, so a rule is checked where it lives, not anywhere in the file.
const between = (s, from, to) => {
  const start = s.indexOf(from);
  assert.ok(start >= 0, from);
  const end = s.indexOf(to, start + from.length);
  return s.slice(start, end < 0 ? undefined : end);
};
const BLOCKING = () => between(SKILL(), "Blocking conditions (stop and ask):", "Not blocking:");
const NOT_BLOCKING = () => between(SKILL(), "Not blocking:", "\n## ");

test("flow-next is wired: skill file, Pi prompt, package.json lists and README row", () => {
  assert.ok(existsSync(root("skills", "flow-next", "SKILL.md")));
  assert.ok(existsSync(root("hosts", "pi", "prompts", "flow-next.md")));
  const p = pkg();
  assert.ok(p.pi.skills.includes("skills/flow-next"));
  assert.ok(p.pi.prompts.includes("hosts/pi/prompts/flow-next.md"));
  assert.ok(p.files.includes("skills/flow-next/**"));
  const readme = read("README.md");
  assert.match(readme, /\| `flow-next` \|/);
  assert.match(readme, /`flow-learn`, `flow-next` and `flow-pr`|`flow-learn`, `flow-next`, `flow-pr`/);
});

test("C6: the README describes the new behavior: no question when nothing blocks, reinforced verification, irreversible effects ask, recommendations and explicit start_task", () => {
  const readme = between(read("README.md"), "## flow-next", "\n## ");
  assert.match(readme, /starts without asking when no blocking condition holds/);
  assert.match(readme, /irreversible effect outside the working tree/);
  assert.match(readme, /reinforced verification/);
  assert.match(readme, /stays `En curso`/);
  assert.match(readme, /Task, Result, Decisions, Cautions, Detail/);
  assert.match(readme, /recommendation/);
  assert.match(readme, /explicit `start_task`/);
  assert.doesNotMatch(readme, /only when EVERY condition holds/);
});

test("the skill frontmatter names it and the prompt runs it in the principal conversation (no subagent)", () => {
  assert.match(SKILL(), /^---\nname: flow-next\n/);
  assert.match(SKILL(), /Trigger: \/flow-next/);
  assert.doesNotMatch(PROMPT(), /subagent_run/);
  assert.match(PROMPT(), /flow-next/);
  assert.match(PROMPT(), /\$ARGUMENTS/);
});

test("the gate is the ciclo gate: base branch, clean tree, empty index, no stash, local base equal to remote; otherwise nothing is written", () => {
  const s = SKILL();
  for (const part of ["base branch", "clean", "index", "stash", "git fetch", "/flow-base"]) assert.ok(s.includes(part), part);
  assert.match(s, /write nothing/i);
});

test("the selection follows the roadmap rule: first Pendiente row whose table dependencies are Completada; an ID forces; ? only informs", () => {
  const s = SKILL();
  assert.match(s, /first `Pendiente` row/);
  assert.match(s, /dependencies that are rows of the table/i);
  assert.match(s, /`\/flow-next <ID>`/);
  assert.match(s, /`\/flow-next \?`/);
  assert.match(s, /`En curso`/);
});

test("the readiness conditions split into blocking conditions that stop and ask and a high-risk item that does not block", () => {
  const blocking = BLOCKING();
  for (const c of ["`Entrega`", "`Resultado visible`", "does not exist", "open product or design decision", "400", "`AGENTS.md`", "`--confirm`"]) assert.ok(blocking.includes(c), c);
  const notBlocking = NOT_BLOCKING();
  for (const risk of ["data", "security", "contracts", "concurrency", "delivery or environment", "no test would catch"]) assert.ok(notBlocking.includes(risk), risk);
  assert.match(notBlocking, /starts alone under reinforced verification/);
});

test("C1: a task with no blocking condition starts without any question, with or without criteria in its ficha", () => {
  const s = SKILL();
  assert.match(s, /\| No blocking condition, the row is not migrated and `--confirm` is absent \| Start the task without asking/);
  assert.match(between(s, "## Acceptance criteria", "\n## "), /derive `C1`, `C2`\.\.\. .*without asking/);
  assert.doesNotMatch(s, /only when every condition holds/i);
});

test("C2: a high-risk task without a blocking condition starts alone under reinforced verification and fails closed without an independent verdict", () => {
  const reinforced = between(SKILL(), "## Reinforced verification", "\n## ");
  assert.match(reinforced, /which high-risk item it has and why/);
  assert.match(reinforced, /read-only independent verification/);
  assert.match(reinforced, /security, data, contracts or concurrency, a test that reproduces the abuse or the regression/);
  assert.match(reinforced, /final report gives the verdict/);
  assert.match(reinforced, /Fail closed: without a passing independent verdict on the final tree \(the verifier is unavailable, the verdict is negative, a correction was not verified again, or the reproducing test is missing\) the row does NOT become `Completada`: it stays `En curso`/);
  assert.match(reinforced, /the state is `blocked`, never `ready-to-commit`/);
});

test("reinforced verification also binds a high-risk task started with start_task, and steps 3 and 5 keep the fail-closed exit", () => {
  const s = SKILL();
  assert.match(between(s, "## Reinforced verification", "\n## "), /whether it starts alone or after `start_task`/);
  assert.match(s, /so the row ends `Completada` \(unless reinforced verification fails closed\)/);
  assert.match(s, /`blocked` with what is missing when reinforced verification fails closed/);
});

test("C3: an irreversible effect outside the working tree always stops and asks; it is never a high-risk item that starts alone", () => {
  const blocking = BLOCKING();
  assert.match(blocking, /irreversible effect outside the working tree/);
  for (const effect of ["migration", "stored data", "real database", "publishing", "deploying", "remote configuration", "installing on the machine"]) assert.ok(blocking.includes(effect), effect);
  assert.match(blocking, /^6\. Running the task has an irreversible effect outside the working tree: running a migration/m);
  assert.match(blocking, /or any other effect outside the working tree that cannot be undone\.$/m);
  assert.doesNotMatch(NOT_BLOCKING(), /irreversible/);
  assert.match(SKILL(), /Fail closed: without a passing independent verdict/);
  assert.match(SKILL(), /\| A blocking condition holds, or `--confirm` is present \| Show the summary and ask/);
});

test("a blocking condition discovered while implementing stops the work, shows the summary and continues only on an explicit start_task", () => {
  assert.match(SKILL(), /If a blocking condition appears while implementing \(an open decision, an irreversible effect, the size grows past the limit\), stop, show the summary and ask as in step 4; continue only on an explicit `start_task`\. Never decide it for the person/);
});

test("C4: the summary has the fixed order Task, Result, Decisions, Cautions, Detail, for someone who forgot the task, and every decision carries a recommendation", () => {
  const summary = between(SKILL(), "## Summary", "\n## ");
  const order = ["1. **Task**", "2. **Result**", "3. **Decisions**", "4. **Cautions**", "5. **Detail**"].map((label) => summary.indexOf(label));
  assert.ok(order.every((at) => at >= 0), String(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.match(summary, /has forgotten the task/);
  assert.match(summary, /ONLY the blocking conditions, numbered/);
  assert.match(summary, /the recommended option with its reason in one line, and the alternative with its cost/);
  assert.match(summary, /Never a decision without a recommendation: if you cannot recommend, say which data is missing/);
  assert.match(summary, /mitigation already planned/);
  assert.match(summary, /five at most/);
});

test("C7: a task that starts alone shows a short start brief (Task, Result, Cautions, Criteria) and never waits for an answer", () => {
  const s = SKILL();
  const summary = between(s, "## Summary", "\n## ");
  assert.match(summary, /\*\*Start brief\.\*\* A task that starts alone shows the same items without Decisions and without Detail, about six lines in all: \*\*Task\*\*, \*\*Result\*\*, \*\*Cautions\*\*/);
  assert.match(summary, /a high-risk item goes here, with why and that the task runs under reinforced verification/);
  assert.match(summary, /and \*\*Criteria\*\* \(the `C#` or `S#`\)/);
  assert.match(summary, /It is not a question: never wait for an answer, and keep working in the same turn\./);
  assert.match(summary, /Never drop a caution to keep it short\./);
  assert.match(summary, /A blocking condition found while implementing still stops the work \(see step 3\)\./);
  assert.match(s, /^3\. If no blocking condition holds and the row is not migrated: show the start brief \(see Summary\) and continue without waiting for an answer\. Set its `Estado` to `En curso`/m);
  assert.match(s, /\| Start the task without asking \(see Execution Steps\): show the start brief and continue, under reinforced verification when it has a high-risk item\. \|/);
  assert.match(between(s, "## Output Contract", "\n## "), /A task that starts alone shows the start brief; a task that asks shows the summary/);
  assert.match(between(read("README.md"), "## flow-next", "\n## "), /it first shows a short brief \(Task, Result, Cautions, Criteria\) and keeps working without waiting for an answer/);
});

test("C5: one question per open decision with the recommended option first, and only an explicit start_task starts", () => {
  const questions = between(SKILL(), "## Questions", "\n## ");
  assert.match(questions, /one question per open decision, with the recommended option first and marked as recommended/);
  assert.match(questions, /`ask_user_question`/);
  assert.match(questions, /`start_task`, `adjust_task` and `cancel`/);
  assert.match(questions, /up to three decisions plus the start question/);
  assert.match(questions, /one `ask_user_choice` with `start_task` \(start with every recommendation\)/);
  assert.match(questions, /Start only on an explicit `start_task`; a cancellation, a missing selector, an error or an unknown answer starts nothing/);
  assert.match(questions, /hand-written answer to a decision counts as `adjust_task`/);
  assert.match(questions, /needs-input/);
});

test("the old criteria selectors are gone", () => {
  assert.doesNotMatch(SKILL(), /accept_criteria|adjust_criteria|skip_criteria/);
});

test("each answered decision is saved in the ficha with its date, so it is never asked again", () => {
  assert.match(between(SKILL(), "## Questions", "\n## "), /save each answered decision in its ficha, one line per decision with the date/i);
});

test("? reports, changing nothing, whether the row would start alone, start under reinforced verification or ask, and which decisions", () => {
  assert.match(SKILL(), /\| `\?` \| Report the row that would be taken, its dependencies, and whether it would start alone, start under reinforced verification or ask, and which decisions\. Change nothing\. \|/);
});

test("a row whose Notas START with «Migrada; sin verificar» is verified, never implemented, and never marked Completada without the person's OK", () => {
  const s = SKILL();
  assert.match(s, /START with «Migrada; sin verificar»/);
  for (const proof of ["merged pull requests", "commits", "passing tests", "receipts"]) assert.ok(s.includes(proof), proof);
  assert.match(s, /never mark it `Completada` without the person's OK/i);
  assert.match(s, /anywhere else in `Notas` do not count/i);
  assert.match(s, /If it is missing, it becomes a normal task: show the summary .*wait for `start_task`, whatever the readiness conditions say/);
});

test("it never creates or switches branches, never commits, pushes or opens PRs, and never chains the next task", () => {
  const s = SKILL();
  assert.match(s, /never create or switch branches/i);
  assert.match(s, /\/flow-commit/);
  assert.match(s, /\/flow-pr/);
  assert.match(s, /never chain/i);
  assert.match(s, /one task per invocation/i);
  assert.match(s, /`Siguiente: ...`/);
});

test("a design task asks about the ADR as one more decision with its recommendation, never decided for the person, and writes it from the template in the same diff", () => {
  const s = SKILL();
  assert.match(s, /design task/i);
  assert.match(s, /whether the decision needs an ADR is one more decision of the summary, with its recommendation; never decide it for the person/);
  assert.match(s, /docs\/adr\/0000-plantilla\.md/);
  assert.match(s, /same diff/i);
});

test("a task without criteria gets C1, C2... derived from its row without asking, saved in its ficha under ## Criterios and reported", () => {
  const s = between(SKILL(), "## Acceptance criteria", "\n## ");
  assert.match(s, /`C1`, `C2`/);
  for (const field of ["`Entrega`", "`Resultado visible`", "`Notas`"]) assert.ok(s.includes(field), field);
  assert.match(s, /`## Criterios`/);
  assert.match(s, /odd\/tasks\/<ID>\.md/);
  assert.match(s, /Never add requirements the row does not state/);
  assert.match(s, /in the start brief \(or in the Detail of the summary\) and in the final report with their evidence, saying the person can adjust them before `\/flow-pr`/);
});

test("## Specs with S# count as criteria; criteria are never added to a Completada row, never retroactively", () => {
  const s = SKILL();
  assert.match(s, /`## Specs` with `S#` count as criteria/);
  assert.match(s, /never .*`Completada` row/i);
  assert.match(s, /`criteriaEvidence`/);
  assert.match(s, /`criteria-unverified`/);
});

test("a UI task ([ui] at the start of Notas or Tipo: interfaz in its ficha) is not taken with more than 10 pending screens; other tasks are not affected", () => {
  const s = SKILL();
  assert.match(s, /`Notas` START with `\[ui\]`/);
  assert.match(s, /`Tipo: interfaz`/);
  assert.match(s, /`\.flow\/ui\.json`/);
  assert.match(s, /`pendingScreens`/);
  assert.match(s, /`docs\/PANTALLAS-PENDIENTES\.md`/);
  assert.match(s, /`- \[ \] `/);
  assert.match(s, /more than 10 pending screens/i);
  assert.match(s, /\| More than 10 pending screens and the row is a UI task \|/);
  assert.match(s, /removes the reviewed ones from the file/i);
  assert.match(s, /tasks that are not UI tasks are not affected/i);
});

test("a migrated row never starts alone, whatever the blocking conditions say", () => {
  const s = SKILL();
  assert.match(s, /takes the verification path, whatever these conditions say/);
  assert.match(s, /show the summary of step 4 and wait for `start_task`, whatever the readiness conditions say/);
});

test("an open design choice is never settled by the agent to avoid asking", () => {
  assert.match(BLOCKING(), /or the row leaves a choice the person has not made that changes what they see or what others consume \(an implementation detail is not one; a security, permission or data-handling policy is\)\. Never pick one yourself: ask\./);
});

test("C6: the prompt describes the new behavior: it asks only for a decision and starts only on an explicit start", () => {
  assert.match(PROMPT(), /^description: .*nothing needs a decision.*recommended decisions.*explicit start/m);
});

test("C6: the README says reinforced verification binds start_task too, keeps the row En curso without a verdict, and closes the irreversible list", () => {
  const readme = between(read("README.md"), "## flow-next", "\n## ");
  assert.match(readme, /or anything else that cannot be undone/);
  assert.match(readme, /whether it started alone or after your `start_task`, and without a passing independent verdict its row stays `En curso`/);
});

test("the task stays in the principal conversation, but the harness's read-only verification and exploration are not suppressed; no agent is named", () => {
  for (const t of [SKILL(), PROMPT()]) {
    assert.doesNotMatch(t, /Do not delegate|No delegation/);
    assert.match(t, /independent verification/i);
    assert.match(t, /read-only/);
    assert.match(t, /never commit, push/i);
    assert.doesNotMatch(t, /gentle-ai-/);
  }
});

// FS47: a task keeps its context from the moment it is created, so `/flow-next` does not ask it again.
const TEMPLATE = () => read("templates", "agents", "panel-tareas.md");
const CREATE = () => between(TEMPLATE(), "**Crear.**", "**Tomar.**");

test("FS47 C1: the panel:tareas block asks every new task's ficha for Qué es, Decisiones and Cuidados, recording only what the person said", () => {
  assert.match(TEMPLATE(), /^<!-- panel:tareas v1\.\d+ -->\n/);
  const create = CREATE();
  for (const section of ["## Qué es", "## Decisiones", "## Cuidados"]) assert.ok(create.includes(`\`${section}\``), section);
  assert.match(create, /palabras simples/);
  assert.match(create, /con su fecha/);
  assert.match(create, /seguridad, validaciones, datos/);
  assert.match(create, /nunca inventes/i);
  assert.doesNotMatch(create, /Si necesita más detalle/);
});

test("FS47 C2: flow-next uses the ficha's context: recorded decisions are not open nor asked again, Qué es and Cuidados feed the summary, answers go under ## Decisiones", () => {
  const s = SKILL();
  const readiness = between(s, "## Readiness conditions", "Blocking conditions (stop and ask):");
  assert.match(readiness, /`## Qué es`/);
  assert.match(readiness, /`## Decisiones`/);
  assert.match(readiness, /`## Cuidados`/);
  assert.match(readiness, /never ask(ed)? (it |them )?again/i);
  assert.match(BLOCKING(), /recorded in the ficha's `## Decisiones` is not open/);
  assert.match(between(s, "## Questions", "## Execution Steps"), /under `## Decisiones`/);
  assert.match(between(s, "## Acceptance criteria", "## Summary"), /`## Qué es`, `## Decisiones` and `## Cuidados`/);
});

test("FS47: the README says flow-next reuses the ficha's recorded context", () => {
  const readme = between(read("README.md"), "## flow-next", "\n## ");
  assert.match(readme, /`## Qué es`, `## Decisiones` and `## Cuidados`/);
  assert.match(readme, /never asks a recorded decision again/);
});

test("FS47 C2: Qué es and Cuidados feed the brief, a ficha without them falls back to the row, and a created ficha records only the person's words", () => {
  const readiness = between(SKILL(), "## Readiness conditions", "Blocking conditions (stop and ask):");
  assert.match(readiness, /`## Qué es` feeds the Task and Result/);
  assert.match(readiness, /every caution of `## Cuidados` goes to its Cautions with its mitigation/);
  assert.match(readiness, /without these sections falls back to the row/);
  assert.match(between(SKILL(), "## Acceptance criteria", "## Summary"), /written only from the row and the person's answers/);
});

test("FS47 C1: the block forbids inventing both decisions and cautions", () => {
  assert.match(CREATE(), /nunca inventes decisiones ni cuidados/);
});

test("FS47: a recorded decision only settles condition 3, never an irreversible effect, size or --confirm", () => {
  const readiness = between(SKILL(), "## Readiness conditions", "Blocking conditions (stop and ask):");
  assert.match(readiness, /A recorded decision only settles blocking condition 3; it never clears conditions 1, 2, 4, 5, 6 or `--confirm`\./);
});

// FS64: a task is created «ready»: the open decisions are asked when it is created, the ficha keeps the agent's plan apart
// from the person's decisions, and `/flow-commit` enforces it. A recorded decision is reopened only on concrete evidence.
const TAKE = () => between(TEMPLATE(), "**Tomar.**", "**Cerrar.**");

test("FS64 C1: the panel:tareas block (v1.5) asks the open decisions together with a recommendation and adds ## Plan propuesto and ## Abierto", () => {
  assert.match(TEMPLATE(), /^<!-- panel:tareas v1\.5 -->\n/);
  const create = CREATE();
  assert.match(create, /decisiones abiertas[^.]*todas juntas, cada una con tu recomendación/);
  assert.match(create, /`## Plan propuesto` \([^)]*propuesta tuya: nunca se lee como algo que la persona eligió\)/);
  assert.match(create, /`## Abierto` \([^)]*cada punto con su recomendación y el dato que falta, o «nada»\)/);
  assert.match(create, /`\/flow-commit` no deja commitear una fila `Pendiente` nueva o modificada/);
});

test("FS64 C5: a recorded decision is reopened only on concrete evidence, with one yes/no question, never changed by the agent", () => {
  assert.match(TAKE(), /evidencia concreta de que ya no corresponde/);
  assert.match(TAKE(), /una sola pregunta de sí o no/);
  assert.match(TAKE(), /sin borrar la anterior/);
  const readiness = between(SKILL(), "## Readiness conditions", "Blocking conditions (stop and ask):");
  assert.match(readiness, /reopened only on concrete evidence that it no longer applies/);
  assert.match(readiness, /one yes\/no question with the evidence and your recommendation/);
  assert.match(readiness, /Never change it yourself nor reopen it by opinion/);
  assert.match(readiness, /without deleting the old one/);
});

test("FS64 C5: flow-next reads ## Plan propuesto as the agent's proposal and each ## Abierto item as an open decision with its recommendation", () => {
  const readiness = between(SKILL(), "## Readiness conditions", "Blocking conditions (stop and ask):");
  assert.match(readiness, /`## Plan propuesto` is the agent's proposal[^.]*never a decision of the person/);
  assert.match(readiness, /Each item of `## Abierto` is an open decision with its recommendation already written: it is blocking condition 3/);
  assert.match(between(SKILL(), "## Acceptance criteria", "## Summary"), /plus `## Plan propuesto`[^.]* and `## Abierto`/);
  assert.match(between(read("README.md"), "## flow-next", "\n## "), /`## Plan propuesto` and `## Abierto`/);
});

test("FS64 C6: flow-commit, flow-ship and the README document the task-ficha-incomplete gate", () => {
  assert.match(read("skills", "flow-commit", "SKILL.md"), /for `task-ficha-incomplete` the `docs\/ROADMAP\.md:<line> <ID> \(<problem>\)` entries/);
  assert.match(read("skills", "flow-ship", "SKILL.md"), /\| `task-ficha-incomplete` \| `\/flow-commit` \|/);
  assert.match(read("README.md"), /`task-ficha-incomplete`/);
  assert.ok(pkg().files.includes("scripts/lib/task-ficha-gate.mjs"));
});
