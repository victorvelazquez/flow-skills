---
name: flow-build
description: Universal documentation builder — guides through 11 phases to generate 15-17 docs for backend, frontend, mobile, and fullstack projects
trigger: /flow-build command
---

# flow-build

Trigger: user runs `/flow-build`

Runtime resource: `../../scripts/flow-build.mjs`, resolved relative to this `SKILL.md` by the active host adapter. Store the resolved path as `$SCRIPT`.

Phase resources: `phases/`, resolved relative to this `SKILL.md`. Store the resolved directory as `$PHASES`.

> **Note**: The `phases/` directory contains static phase template files. Playbook variants
> (`phase-N-playbook.md`) are used when `STANDARDS = playbook` and are packaged with this skill.

---

## Stage 1 — Detect Project (Script)

```
node "$SCRIPT" --context
```

Parse JSON: `{ projectType, framework, language, cacheExists, isExistingProject, existingDocs, suggestedScope, orm, ormSchemaFile, testRunner, linter, formatter, packageManager, hasDocker, hasCIConfig, aiConfigFiles, directoryStructure, auditData, cacheFile }`.

Store `PROJECT_TYPE` = `projectType`.

Also detect if a playbook exists in the project:

- Check for `playbook/` directory or `.agent/playbook/` in the project root
- Check for `backend-stack.md`, `frontend-stack.md`, `api-contract.md` in any `playbook/` folder
- Store `PLAYBOOK_DETECTED` = `true` / `false`

---

## Stage 2 — Confirm & Configure (LLM)

Build the configuration report dynamically based on what was detected. **Only ask what the system cannot infer.**

### Header (always show)

```
FLOW-BUILD CONFIGURATION:

Existing docs: [existingDocs.found]/[existingDocs.total]
[If existingDocs.found > 0 → list them with a one-line description each]
```

### Project Type block

**If `projectType != unknown`** — show as confirmation:

```
Project Type: [framework] / [language] ✅ (detectado)
¿Es correcto? (S/N)
```

**If `projectType == unknown`** — ask:

```
Project Type: no detectado — ¿cuál es?
  A) Backend (API)
  B) Frontend
  C) Fullstack (monorepo backend + frontend)
```

### Scope block (always ask)

```
Scope:
  A) MVP / Basic
  B) Production-Ready
  C) Enterprise
```

### Standards block

**Always show both options.** If `playbookDetected == true`, mark B as recommended:

```
Standards:
  A) Standalone — definís todo desde cero
  B) ⭐ Playbook — el equipo ya tiene estándares definidos [✅ detectado]
     → Phases 3-6 se acortan ~70%
     → Phase 7 se omite (cubierta por el playbook)
```

If `playbookDetected == false`, mark A as recommended:

```
Standards:
  A) ⭐ Standalone — definís todo desde cero
  B) Playbook — el equipo ya tiene estándares definidos
     → Phases 3-6 se acortan ~70%
     → Phase 7 se omite (cubierta por el playbook)
```

### Phase 0 block

**If `isExistingProject == true`**:

```
Phase 0 (análisis del proyecto existente): ¿Correr? (S/N)
```

**If `isExistingProject == false`**:

```
Phase 0: NO aplica — proyecto nuevo
```

### Closing line (always show)

```
→ Respondé: [lista solo los campos que el usuario debe responder]
```

Wait for user confirmation. Store `SCOPE` and `STANDARDS` (`standalone` or `playbook`).

---

## Stage 3 — Interview (LLM)

Ask everything once, here, so the drafting runs without stopping. **Which phase file to read depends on `STANDARDS`** (table below).

1. If Phase 0 applies, run it first: its audit pre-fills Phase 1, and its own questions are part of this interview.
2. Read the phase file of each phase that will run (1 to 7, by the table) and ask its questions, phase by phase, in one interview. Use earlier answers to shape later questions (Phase 2 lists entities by the system type from Phase 1; Phases 4-6 adapt to the stack from Phase 3). Skip what the context or the playbook already answers.
3. Also ask now the choices later phases would stop for: the AI tool the project uses (Phase 8.7), whether to initialize the framework (Phase 8.2.1), whether to run the optional Phases 9-10 (and, for Phase 10, its scope), and in Playbook mode the infrastructure tier Phase 6 reads.
4. Skip each phase file's own gates ("Is this correct?", "ready/continue"): the person reviews once, in Stage 5.

Never draft a document during the interview. Store every answer by phase and question number (`3.6`, `8.7`).

---

## Stage 4 — Draft (LLM)

Phases 1 and 2 are drafted first, in order, because every later phase reads them. Then phases 3, 4, 5, 6 and 7 (by the table) are drafted in parallel, one subagent per phase when the host has subagents, otherwise one after another without asking. They only need the collected answers and the Phase 1-2 documents, never each other's output.

- Each parallel drafter owns only its own documents (`architecture.md`, `specs/security.md`, `docs/code-standards.md`, `docs/testing.md`, the Phase 7 files) and never edits another's. It returns, as text, the section its phase adds to `ai-instructions.md`.
- After they finish, a single writer composes `ai-instructions.md` from those sections, in phase order, because phases 3-5 all write that file and parallel edits would overwrite each other.
- Phase 8 runs after, on the finished documents, and then the chosen Phases 9 and 10, in order.
- Show progress per phase: `Phase N/10 drafted ✅`.

---

## Stage 5 — Final review (LLM)

Show the person all the generated documents together, once: the list of files, and per file one line on what it holds and which answers it rests on. Apply the corrections they ask for and show only the changed files again. Never commit, push or publish: the documents stay in the working tree for the person to deliver.

---

## Phases

### Phase execution order

| Phase | Standalone (`STANDARDS=standalone`) | Playbook (`STANDARDS=playbook`) | When |
| ----- | ----------------------------------- | -------------------------------- | ---- |
| 0     | phase-0.md                          | phase-0.md                       | If `isExistingProject: true` AND user said Y |
| 1     | phase-1.md                          | phase-1.md                       | Always |
| 2     | phase-2.md                          | phase-2.md                       | Always — BACKEND section if `backend/fullstack`, FRONTEND section if `frontend/mobile` |
| 3     | phase-3.md                          | phase-3-playbook.md              | Always |
| 4     | phase-4.md                          | phase-4-playbook.md              | Always |
| 5     | phase-5.md                          | phase-5-playbook.md              | Always |
| 6     | phase-6.md                          | phase-6-playbook.md              | Always |
| 7     | phase-7.md                          | **SKIP**                         | Standalone: always. Playbook: omit (covered by playbook) |
| 8     | phase-8.md                          | phase-8-playbook.md              | Always (generates final docs) |
| 9     | phase-9.md                          | phase-9.md                       | Optional — use correct category set for PROJECT_TYPE |
| 10    | phase-10.md                         | phase-10.md                      | Optional — use correct acceptance criteria focus for PROJECT_TYPE |

### For each phase

1. Read the correct phase file from `$PHASES` based on `STANDARDS`
2. Follow its instructions, except its confirmation gates (Stage 3 step 4)
3. Apply conditional blocks based on `PROJECT_TYPE`
4. Generate the documents specified in the phase output section

---

## Restrictions

- Never skip generating documents at the end of each phase
- Never regenerate README.md before Phase 8 step 8.5
- Phases 9-10 are optional: skip if project already has substantial code (detected in Phase 0)
- Always re-read the Phase 1-2 documents before the parallel drafting, and every document before composing `ai-instructions.md` and before Phase 8
- In Playbook mode: Phase 7 is always skipped — do not ask, do not execute
- In Playbook mode: reference playbook documents instead of duplicating their content in generated docs
