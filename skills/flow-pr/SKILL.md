---
name: flow-pr
description: "Prepare and execute one manually authorized verified task-branch pull request."
license: Apache-2.0
metadata:
  author: gentleman-programming
  version: "5.0"
---

## Activation Contract

Use this workflow for one Git/GitHub task-branch publication. Resolve the packaged `../../scripts/flow-pr.mjs` runtime relative to this skill. Expose only prepare and execute; the runtime owns all authority snapshots and mechanics.

## Hard Rules

- Never run direct `git push`, `gh`, commit, merge, retarget, force, rebase, or rewrite commands.
- Never display, reconstruct, encode, or write the internal snapshot or request.
- Read the complete runtime-created `flow-pr/intent-v2` template at its exact OS-temp `intentPath` and change only semantic `title`, `body`, and `draft` scalar values (value-only replacement), plus `commitStatus` from `false` to `true` only when the user explicitly asked to publish the local checks as a commit status, `risk` from `null` to `"high"` only when the person asked to raise the review risk, and `riskException` from `null` to the person's own motive, verbatim and single-line, only when the person asked to lower an inferred high risk; never invent, paraphrase or fill that motive, and never set both. Change `sizeException` from `null` to the motive the person chose in the exception choice (their own words, or the drafted motive they accepted, which starts with `Propuesto por el agente y aceptado por la persona: `), verbatim and single-line (at most 500 characters), only when `/flow-pr` blocked with `size-exceeded` and the parent passed that choice; never invent, paraphrase or fill it. Likewise change `regressionException` from `null` to the chosen motive (same limits) only after a `regression-test-missing` block, and `dependencyReasons` from `null` to `[{"name": "<dependency>", "reason": "<the chosen reason>"}]`, one entry per new dependency with the chosen reason (same limits), only after a `dependency-unjustified` block; never invent, paraphrase or fill them. Change `uiReviewed` from `false` to `true` only after a `ui-review-pending` block and only when the person says they looked at the screenshots and findings; change `uiPilot` from `null` to `"auto-nowait"` only when the person asked to publish without waiting for that review; never set either on your own. Change `criteriaEvidence` from `null` to `[{"id": "C1", "kind": "test", "ref": "<test file>"}, {"id": "C2", "kind": "manual", "ref": "<the manual step and its result>"}]`, one entry per acceptance criterion (`C#` or `S#`) of the task's ficha, single-line refs of at most 500 characters, only with evidence that was actually observed (the test that ran, or the step the person or you performed), or copied from the `flow-review` agent's report that the parent passed as data when each entry has that shape and an id among the criteria the prefilter listed (drop any other entry, never complete a missing one); never invent it. Keep each existing key, order, colon, trailing comma, and every other JSON delimiter untouched; never replace an entire line with text missing its comma. JSON-escape body newlines, quotes, and backslashes as string contents rather than inserting literal newlines. Read back the edited intent and check JSON syntax before `--prepare --handle`; if invalid, stop without finalizing and use a fresh invocation rather than publishing. Do not print the payload during validation. The host adapter must preserve the runtime-owned `schema`, `labels`, `updateExisting`, `deliveryMode`, and `push` fields exactly; it never replaces the whole document, edits the repository or another path, or uses shell interpolation, substitution, pipes, redirection, encoding, or generic shell writes.
- Finalization (`--prepare --handle`) runs the local checks gate before sealing the request: it reads `/flow-check --evidence --since <base OID>` and reuses fresh passing (or unconfigured) evidence, except with `commitStatus: true`, which always runs the checks again so a status published to GitHub never rests on the local, unauthenticated evidence file alone; missing, stale, corrupt or failing evidence is renewed with `/flow-check --auto` on the same scope, never rejected. A failing check, or a run that changes the working tree, returns `blocked` (exit 2) with blocker `checks-failed` and recovery `fix-checks`; nothing is pushed or published. Without `.flow/checks.json`, or when no configured check applies to the branch, the checks are «no cubierto»: nothing blocks and nothing reports PASS. The runtime appends one `## Chequeos locales` section between `<!-- flow-pr:local-checks -->` markers to the PR body (replacing a previous one) and reports it under `approval.localChecks`; never write or edit that section. With `commitStatus: true` and passing checks, execute publishes the commit status `flow/local-checks` on the pushed commit after the PR is verified, also for `noop`; uncovered checks never become a status. If GitHub does not confirm the status, the result is `partial` with `error.code` `commit-status-failed` and the PR stays published; publishing it needs write access to the target repository (often missing for a fork), and a fresh `/flow-pr` publishes it once that access exists. Blocker messages are static and never carry check output.
- Finalization first runs the size gate on `<base OID>..HEAD`: it counts the handwritten lines (added + deleted), without lockfiles, generated files (also .NET `*.Designer.cs`, `*ModelSnapshot.cs`, `bin/`, `obj/`) or tests; `.flow/size.json` (`{"schema": "flow-size-config/v1", "exclude": [globs]}`) adds patterns of the project, and an invalid one returns `blocked` (exit 2) with blocker `size-config-invalid` and recovery `fix-size-config`. Binary files are «no cubierto», never counted. Past 450 lines `approval.size.status` is `WARN`: report it to the person. Past 600 it returns `blocked` (exit 2) with blocker `size-exceeded` and recovery `split-or-except`, and nothing else runs, nothing is pushed or published; the exception choice below offers the person a drafted motive for `sizeException`, or splitting the branch. With that motive the status is `EXCEPTION`: the runtime appends one `## Tamaño` section between `<!-- flow-pr:size -->` markers and adds the `size-exception` label; only the runtime sets that label, so the intent never adds it. Before `gh pr create` or `gh pr edit` adds a label, execute lists the target repository's labels (ignoring case, and skipping labels the PR already carries) and creates each missing one with a fixed color and description (`size-exception`: `D93F0B`, others `EDEDED`); a label that already exists is never a failure. When one cannot be created, the PR is not created or edited (labels created before it stay in the repository), the result is `partial` when this run pushed, otherwise `failure`, with `error.code` `label-missing`, `error.diagnostics.label` naming the label and a message with the `gh label create` command, and recovery `create-label`: relay that command to the person, who creates the label and runs `/flow-pr` again. Always report `approval.size`; never write or edit that section.
- Right after the size gate, finalization runs the diff rules on the branch's own changes (from the merge base of `<base OID>` and HEAD), reading only git and the packs. When the intent title or any branch commit is a Conventional `fix` and no test file (`*.test.*`, `*.spec.*`, `__tests__/`, `test/`, `tests/`, `e2e/`) was added or modified (a test only moved does not count), it returns `blocked` (exit 2) with blocker `regression-test-missing` and recovery `add-regression-test`, unless the person's `regressionException` lets it through; in a project no pack covers (for example .NET) such a fix is `UNCOVERED`, because its tests can not be recognized, and never blocks. A new dependency (a name absent at the base from the sections the pack declares, for Node `dependencies`, `devDependencies` and `optionalDependencies` of every `package.json`; for .NET the `Include` of every `PackageReference`, `PackageVersion` and `GlobalPackageReference` of each `*.csproj` and `Directory.Packages.props`, read as XML) without its entry in `dependencyReasons` returns `blocked` (exit 2) with blocker `dependency-unjustified` and recovery `justify-dependencies`; nothing is pushed or published. Its license is read offline from `node_modules/<name>/package.json` (next to the manifest, then at the root), for .NET from the `<license type="expression">` of `<id>/<version>/<id>.nuspec` in the NuGet cache (`NUGET_PACKAGES`, then `~/.nuget/packages`; a `licenseUrl` or a license file is not an identifier), or reported as «licencia no cubierta»; the license never blocks. Changed dependencies without a change to the manifest's own lockfile (next to it, or at the root) are only a warning; a .NET `packages.lock.json` is expected only where the base already had one, next to the manifest or below it, so a project without lockfiles gets no warning. An unreadable manifest is «no cubierto». A project no pack covers is `UNCOVERED` for dependencies, never a pass. A risky migration or contract change (an added line that a `migrations`-class pattern, or a removed or changed line that a `contracts`-class pattern, of a detected pack flags, the same rules `/flow-check` reports; a deleted contract file removes all its lines, a moved file only what really changes) whose intent body has no `## Migración y rollback` heading returns `blocked` (exit 2) with blocker `migration-rollback-missing` and recovery `explain-migration-rollback`, naming each `file:line (pattern)`; nothing is pushed or published. Ask the person how the change is applied and rolled back (for a contract, how its consumers keep working) and write their answer in that section, never an invented one. `approval.rules.rollback` reports `NO_RISK`, `DOCUMENTED` (with its `findings`) or `UNCOVERED` when no detected pack declares migration or contract patterns, never a pass. `approval.rules` reports both rules; the runtime appends one section between `<!-- flow-pr:rules -->` markers with `## Regresión` (an exception), `## Dependencias` (new dependencies, lockfile warnings) and `## Reglas no cubiertas` (the regression, dependency and rollback rules that are `UNCOVERED`, as «no cubierto»), escaping free text, and drops forged markers of the intent body. Three more rules only warn, never block and write no body section: `approval.rules.docs.status` is `WARN` when the title or a branch commit is a Conventional `feat` or `fix`, the branch changes code (any file that is not docs, a test, a lockfile or generated) and adds, modifies or moves no doc (`*.md`, `docs/**`, or the pack's `review.files.docs`; deleting a doc does not count), otherwise `NOT_APPLICABLE`, `NO_CODE` or `DOCUMENTED`; `approval.rules.migration.status` is `WARN` when a `!` in the title or a commit subject, or a `BREAKING CHANGE:` footer in a commit, marks a breaking change and the intent body has no `## Migración` heading, otherwise `NOT_BREAKING` or `DOCUMENTED`; `approval.rules.adr.status` is `WARN` when the branch shows a decision signal (`breaking`: a `!` or `BREAKING CHANGE:` as above; `dependency:<name>`: a new dependency; `folder:<name>`: a new top-level folder; `schema:<path>`: a changed file of the pack's `files.migrations` or `adr.schema`; `config:<path>`: an added file of the pack's `adr.config`) and adds or modifies no ADR (`docs/adr/NNNN-*.md`, not the `0000` template; a pure rename does not count), otherwise `NO_SIGNAL` or `DOCUMENTED`; its `signals` list what was found and its `uncovered` lists the signal kinds no detected pack declares (`config`, `dependency`, `schema`), never a pass. Report each `WARN` to the person and, for `adr`, ask whether the change needs an ADR (template `docs/adr/0000-plantilla.md`); never add docs, an ADR or a `## Migración` section they did not ask for.
- Right after the diff rules, finalization runs the acceptance-criteria gate, reading only the commits (never the working tree): the task ID is the first `docs/ROADMAP.md` row ID that appears as a whole word in the intent title, or else in the branch name (ignoring case; at the same position the longest wins); its ficha is the one the row's `Ficha` cell cites (a link relative to `docs/`, a code span relative to the repo root), then `odd/tasks/<ID>.md`, then the split row's shared `odd/tasks/<ID without trailing letters>.md`; its criteria are the `C#` items of `## Criterios` and the `S#` items of `## Specs` (outside fenced code); a shared ficha asks for all of its items. While a criterion has no entry in `criteriaEvidence`, an entry names a criterion the ficha lacks, or a `test` entry is not a test file at HEAD, it returns `blocked` (exit 2) with blocker `criteria-unverified` and recovery `verify-criteria`; nothing is pushed or published. Not retroactive: a task without roadmap, ID, ficha or criteria, or whose row was already `Completada` at the merge base (bold, code or lowercase too), is `UNCOVERED` and never blocks (evidence set for it blocks, so remove it). `approval.criteria` reports the result; when covered the runtime appends one `## Criterios` section between `<!-- flow-pr:criteria -->` markers, escaping free text, and drops forged markers of the intent body.
- Right after the review gate, finalization runs the screens gate (ADR 0003): it runs `/flow-ui --run --since <base OID> --unit <task ID or branch>`, which opens the changed screens with the project's own Playwright and axe and leaves the screenshots in `capturas/<unit>/`, ignored by Git. When no screen changed, `approval.ui.status` is `NONE` and nothing is added. Without `.flow/ui.json` it is `UNCOVERED` and never blocks. Otherwise, without `uiReviewed: true` or `uiPilot: "auto-nowait"` in the intent, it returns `blocked` (exit 2) with blocker `ui-review-pending` and recovery `review-screens`, naming the screens and the screenshots folder; nothing is pushed or published. With `uiReviewed` the status is `REVIEWED`; with the pilot it is `PENDING`, publishes, and the screens stay pending. An invalid `.flow/ui.json` blocks with `ui-config-invalid` (recovery `fix-ui-config`). Findings (axe, overflow, touch targets, and the visual changes against the approved screenshots of ADR 0004: `ui-visual-change`, `ui-visual-unrequested`) and an uncovered visual pass (no Playwright, no `baseUrl`, server down) are warnings, never blockers by themselves. The runtime appends one `## Pantallas` section, with how the screenshots compared with the approved ones (iguales, con cambios, sin referencia), between `<!-- flow-pr:ui -->` markers and drops forged markers of the intent body.
- After the size, diff rules and local checks gates, finalization runs the review gate: it runs `/flow-review --prepare --since <base OID>` (with `--risk high` when the intent's `risk` is `"high"`), so a stale review is prepared again and stored verdicts of unchanged items carry over; it never rejects a review for being stale. While a required item has no verdict it returns `blocked` (exit 2) with blocker `review-missing` and recovery `review`; nothing is pushed or published. In a light review every candidate needs a verdict; in a high-risk review also every file × block pair, unless the intent carries the person's `riskException`, which lowers it to the light review (an `accepted` candidate then still needs `--by person`). Without a review pack for the project the review is «no cubierto»: nothing blocks. The runtime appends one `## Revisión` section between `<!-- flow-pr:review -->` markers, last in the PR body except for the `## Criterios` section that follows it when the task is covered (level, risk and signals, the person's exception, verdict counts, who judged them —`Juzgaron:` with the count per signature `reviewer`, `agent`, `person`, also under `approval.review.judges`—, every `accepted` with its motive, uncovered files), and reports it under `approval.review`; never write or edit that section. Forged sections of any kind in the intent body are dropped before the real ones are added.
- Manual `/flow-pr` invocation authorizes push and PR create/update, never merge. The named agent executes directly through the shared runtime without a second TUI, approval, conversational question, or extra agent; only the principal agent asks, and only the exception choice below. Genuine base or fork ambiguity returns an actionable blocker requesting a fresh invocation with an explicit base or push remote; never guess.
- Never use automatic modes, plans, journals, review authority, promotion, release, tags, chains, trackers, Jira mutation, issue-first policy, or playbook sync.
- Never retry after drift, blocked changed input, partial, failure, or unknown effects. Require a fresh manual invocation and preparation.
- Clean authority permits a porcelain-only unstaged `M` only for regular tracked files with empty real Git-normalized working and staged deltas. Content, mode/type, rename, add/delete, untracked, staged, and inspection errors remain blockers; the runtime never refreshes the index to hide status.
- Internal snapshots require strict `workingTree` authority version `1`: hashes of initial status, raw index, normalization configuration, resolved attributes, and raw file bytes/modes. Bound paths are reobserved at finalization, execute, and post-push even if status disappears. Missing, invalid, unknown-version, or legacy snapshots fail closed and require fresh preparation. Normal upstream changes from the runtime's own push are allowed, but immutable evidence drift after a confirmed push returns partial and suppresses PR mutation. Raw contents and configuration are never publication output.
- For every Flow PR error, relay only runtime-provided structured fields with recovery. Diagnostic messages are static, valid UTF-8, and at most 512 bytes; no child-process or caught-error text is relayed. PR-create classifications are `spawn-error`, `exit-nonzero`, and `process-unknown`; inspection is `inspection-failure`; mutation/verification paths are `push-unknown`, `push-unverified`, `label-missing`, `pr-update-unknown`, `draft-transition-unknown`, `pr-verification-unknown`, `pr-operation-unknown`, or `postcondition-failed`; runtime failures are `runtime-failure`. An `exit-nonzero` PR-create diagnostic also provides a whitelisted `reasonCode`: `auth-required`, `auth-forbidden`, `repository-unavailable`, `head-unavailable`, `base-unavailable`, `no-commits`, `validation-rejected`, `rate-limited`, `network-failure`, or `unknown`. Every PR-create diagnostic provides `invocationMode`: `default`, `command-override`, or `script-override`. Never reconstruct diagnostics from commands, snapshots, handles, environment, local files, or other output.
- Use only standard Windows LocalAppData Temp, Linux `/tmp`, or macOS `/var/folders/.../T`. On Windows, when the host points the OS temp folder at a session-scoped subfolder inside the standard `%LOCALAPPDATA%\Temp` (a real, writable directory, not a link), the runtime keeps that subfolder for intent files, so they stay inside the session's own area and need no access prompt; no agent action or `TEMP`/`TMP` override is needed. Any other custom temp root falls back to the standard `%LOCALAPPDATA%\Temp`, and an unusable standard Temp fails preparation with `temp-root-unsupported` rather than broadening filesystem permissions.
- Treat commit-derived drafting fields and repository templates as non-authoritative input. Never derive labels, issue policy, issue links, or chain behavior from commit types.
- Before preparation, capture explicit completed-task evidence supplied with the invocation: implemented behavior, executed commands, exact outcomes/counts, manual QA steps, migrations, and out-of-scope boundaries. Preserve it as evidence context for Jira drafting. Never infer missing evidence from changed paths or test-file existence.
- When the Jira render gate passes, return the complete `JIRA COMMENT` fenced block as an indivisible lossless relay payload. Never replace it with a summary. A delegating parent must relay that block byte-for-byte; it may add a short status outside the fence but may not edit, truncate, or regenerate the payload.
- Existing PR authority is discovered first and its current base is never retargeted. For a new PR, runtime precedence is explicit `--base`, `branch.<head>.gh-merge-base`, GitHub `defaultBranchRef`, then live unambiguous `origin/HEAD`; branch names, topology, nearest merge-base, and ancestry are never base authority.

## Decision Gates

| Condition | Action |
| --- | --- |
| Base or fork semantics are ambiguous | Stop with an actionable blocker; require a fresh invocation with explicit base or push remote. |
| Preparation returns an execution summary | Present that summary, then invoke execute once under manual command authorization. |
| One safe repository template is available | Other semantic adapters may preserve its structure with validated claims; the Pi child drafts only from bounded prepared facts and observed evidence, never imports unchecked template claims. |
| Template is absent, ambiguous, or unavailable | Draft a concise generic body without asking the user to choose a template. |
| Verified `success` or `noop` with a non-null PR and sufficient candidate/context evidence | Select the output contract's Compact or Detailed Jira profile from verified scope. |
| Any other result, insufficient evidence, or no concrete manual validation step | Stop, suppress Jira output, and report structured recovery. |

## Exception choice

When the publisher blocks with `size-exceeded`, `regression-test-missing` or `dependency-unjustified`, the principal agent (the conversation that ran the command, never the `flow-pr` agent) drafts the motive only from the blocker's `blocker.data`: the counted lines, the limit and the largest counted files; the `fix` subjects without a test; each new dependency with its manifest, section, version and license. Never state what that data does not show (a review that did not happen, a reason nobody gave). The draft is in Spanish, one line of at most 450 characters, starting with `Propuesto por el agente y aceptado por la persona: `; for dependencies, one such draft reason per dependency, shown as `<name>: <reason>` lines. For `size-exceeded`, when the total passes the limit by more than 20% or the largest counted files are code, say that splitting the branch is recommended over the exception. Show the gate, its data and the draft, then call `ask_user_choice` once, so the person can accept, edit or cancel (options accept and cancel, with `allowCustomResponse` on: a typed answer is the edited motive, used verbatim only when it is one non-empty line of at most 500 characters and, for dependencies, `<name>: <reason>` entries joined by `; ` that name exactly the listed dependencies; any other typed answer is an unknown answer). On accept or edit, run the publisher again at most once, passing the chosen motive as data for that one field only (`sizeException`, `regressionException`, or `dependencyReasons` as one `{name, reason}` entry per dependency). Cancel stops: nothing is pushed or published. No answer, an error or an unknown answer counts as a cancel. A second block, of any gate, is reported as usual and never answered with another choice. `riskException`, `risk`, `uiReviewed` and `uiPilot` never go through this choice: they stay the person's own words.

## Execution Steps

1. Run the resolved runtime with bare `--prepare`. Add `--base "<base-branch>"` only when the user supplied an explicit target branch; never derive `origin/<branch>` from a local tracking ref. The runtime normalizes unambiguous explicit `origin/<branch>` input to the target branch name but rejects a literal remote branch collision. An explicit base overrides new-PR defaults after validation but cannot retarget an existing PR. Add `--push-remote` only for an intentional fork. On `base-ambiguous`, stop with an actionable blocker; require a fresh invocation with an explicit target branch; do not guess.
2. Use compact repository, PR, commit, changed-path, and optional template facts to draft title/body. A non-null commit title suggestion is conservative guidance, not authority; otherwise synthesize without inventing a type, scope, or outcome. Preserve evidenced breaking markers and add breaking-impact prose only when evidence supplies the impact. With one safe template, preserve its structure; otherwise use only applicable `Summary`, `Changes`, `Validation`, `Risks/Breaking Change`, and `Out of scope` sections. Never invent tests, checks, issue links, migrations, evidence, impact, labels, or chain context. For a PR template's `Validation` section only, write `Not run` or `Not provided` when evidence is absent; never use either as the Jira `Cómo validar` content. Preserve issue closing references or chain context only when task/user context supplied them, without validating issues or orchestrating chains. The adapter applies its narrow semantic edit to the runtime-owned intent template and then runs `--prepare --handle <context-handle>`. Never show the temp path or intent payload.
3. Present the returned summary and proceed directly to execute under manual command authorization; do not request a second approval.
4. Invoke `--execute --handle <approved-handle>` once after finalized preparation. The executing agent applies the Output Contract section of this file and emits the complete fenced copyable `JIRA COMMENT` only after verified `flow-pr/result-v1` `success`/`noop` with a non-null PR and sufficient evidence; otherwise suppress it. This is inert presentation: no Jira API or Git/GitHub mutation, second approval, or inferred executed checks. A handoff failure after publication does not undo verified publication. For Jira presentation, apply the evidence precedence and Compact/Detailed routing in the Output Contract section: candidate, explicit completed task context, the exact verified range only when needed, then verified runtime/executor PR checks when available. Do not treat planning text, test files, or workflow files as proof that tests ran. Keep executed checks in `Validación ejecutada` and distinct concrete QA/reviewer actions in `Cómo validar`; do not render the Jira block if a technical change or manual step is not evidenced.

Use `--verbose` only for explicit diagnostics. It is never part of normal execution. A stale execution identity requires a fresh manual invocation.

## Output Contract

Apply this section exactly; it is part of this file so the skill stays self-contained. When its gate passes, emit the verified publication result followed by the complete fenced `JIRA COMMENT` block. Mark it with the literal heading `JIRA COMMENT` and treat the heading plus fence as one lossless relay payload. Return it byte-for-byte, without paraphrase, omission, or regeneration. Delegating parents must preserve this payload in their final response. The runtime result schema remains `flow-pr/result-v1` and a verified execute claim is required before presentation.

This contract is presentation-only. It never authorizes Jira access or changes the deterministic PR publication workflow.

### Render Gate

Render the Jira block only when the executor result satisfies every condition:

- `schema` is exactly `flow-pr/result-v1`.
- `status` is exactly `success` or `noop`.
- `phase` is exactly `verify`, proving completed verification semantics.
- `pr` is a non-null verified object and `result.pr.url` is a non-empty URL.
- `result.publication.candidate` is present, its `baseOid` and `headOid` exactly match `result.publication`, and the allowed evidence sources establish at least one technical change plus a concrete manual validation step.

For `blocked`, `drift`, `partial`, `failure`, any unknown status, an incomplete phase, or a missing PR, suppress the entire Jira block and report only the structured publication status, runtime-provided `error.diagnostics` when present, and recovery instruction. Every diagnostic message is static, valid UTF-8, at most 512 bytes, and never contains child-process or caught-error text. Classifications are: PR create `spawn-error`, `exit-nonzero`, `process-unknown`; inspection `inspection-failure`; mutation/verification `push-unknown`, `push-unverified`, `label-missing`, `pr-update-unknown`, `draft-transition-unknown`, `pr-verification-unknown`, `pr-operation-unknown`, `postcondition-failed`; runtime `runtime-failure`. Every `exit-nonzero` PR-create diagnostic includes exactly one `reasonCode`: `auth-required`, `auth-forbidden`, `repository-unavailable`, `head-unavailable`, `base-unavailable`, `no-commits`, `validation-rejected`, `rate-limited`, `network-failure`, or `unknown`. Other PR-create failure classifications never include `reasonCode`. Every PR-create diagnostic includes exactly one `invocationMode`: `default`, `command-override`, or `script-override`. For an uncoded or unknown-code finalize failure only, `runtime-failure` diagnostics may additionally contain `substep` (`context-read`, `intent-read`, `repository-reinspection`, `local-checks`, `request-validation`, or `persistence-summary`) and `reasonCode: unexpected-error`. Both are fixed allowlisted values, not derived from exception text or arbitrary exception codes. Known contract-coded errors retain their codes without these optional fields. Cleanup after finalize failure is best-effort; temporary artifacts may remain and require manual inspection. Never reconstruct diagnostics from commands, snapshots, handles, environment, local files, or other output.

### Evidence Handoff

When this workflow is delegated, the caller must include any already-known completed-task evidence in the invocation context. Use a compact, explicit block containing only facts the caller actually observed:

```text
Completed task evidence:
- Implemented: <verified completed behavior>
- Automated validation: <exact command/check and outcome>
- Manual validation: <concrete QA action, when known>
- Migrations: <executed/detected/not detected, when known>
- Out of scope: <explicit boundary, when known>
```

Omit unknown rows. This block is evidence input, not Jira prose. Never accept plans, expected checks, test-file existence, or workflow configuration as proof of execution. If the caller omits known evidence, the workflow must remain conservative; it cannot recover facts from an isolated parent conversation.

### Evidence Rules

- Render verified or evidenced values only. The PR row MUST use `result.pr.url` directly.
- Derive branch and target values from `result.publication`.
- Consult evidence in this order: (1) `result.publication.candidate`; (2) explicit completed task context supplied in the invocation or conversation; (3) narrowly scoped read-only Git inspection of `result.publication.baseOid..result.publication.headOid`; (4) verified PR checks returned by the runtime or executor, when available. Do not inspect another ref, range, working tree, or remote state.
- The candidate contains only the verified `baseOid`, `headOid`, `commitCount`, `commitSubjects`, `changedPaths`, and `truncated` facts for the publication range. Do not assume fields beyond that schema.
- Completed task context is evidence only when it explicitly identifies completed work or a completed check. Planning text, proposed acceptance criteria, and test-file existence do not prove implementation or execution.
- Read-only Git inspection may establish commits and changed paths only. It cannot establish test execution, CI success, business behavior, migration success, or manual validation.
- Verified PR checks may establish their exact check names, outcomes, and counts only when those facts are returned by the runtime or executor. Never infer them from a PR, a workflow file, or a test file.
- Use `No detectado` when evidence cannot establish a value. Never guess.
- Require at least one evidenced technical change from completed task context, `candidate.commitSubjects`, or `candidate.changedPaths`. Require at least one concrete, actionable manual validation step derived from that evidence. If either cannot be derived, suppress the entire Jira block and return structured recovery. Do not invent either value.
- Resolve subtasks from already-available completed SDD task context first, meaningful commits second, and changed architectural layers last. Do not make Engram mandatory.
- Limit subtasks to 10. Write each as a verb plus what, with at most 14 words.
- Every subtask must be derived from the same evidenced task, commit, or path source, and must include the applicable derivation note.
- Add `_Subtareas derivadas de commits (sin SDD tasks detectadas)_` when commits provide the fallback source.
- Add `_Subtareas derivadas de archivos cambiados (sin commits significativos)_` when changed files provide the fallback source.
- Include `### Bugs resueltos` only for evidenced, non-trivial fixes.

### Delegated Relay Contract

When the render gate passes, emit this exact outer shape:

````text
<verified publication status>

JIRA COMMENT
```markdown
<canonical Compact or Detailed template>
```
````

The `JIRA COMMENT` heading and fenced Markdown block form one indivisible relay payload. A parent or wrapper must reproduce them byte-for-byte in its final response. It may add a concise status before the heading, but must not summarize, reformat, truncate, translate, or reconstruct the Jira payload. This relay requirement does not authorize Jira mutation.

### Presentation Profiles

Select the profile from verified evidence, not from the desired narrative:

| Profile | Use when evidence shows | Presentation |
| --- | --- | --- |
| Compact | Documentation-only, trivial, or one mechanical change with no evidenced cross-layer, schema/data-model, migration, feature, or meaningful-fix scope | Use the compact template. Keep the summary and bullets concise. |
| Detailed | A feature, migration, schema/data-model change, cross-layer change, or meaningful fix | Use the detailed template. Include only supported sections and multiple concrete bullets when evidence warrants them. |

When evidence cannot classify the change safely, use Compact and do not imply a broader scope. A change may still require Detailed when its verified paths, commits, or completed task context establish any Detailed trigger.

### Evidence-Derived Fields

- Derive `Migraciones` as `Detectado` only when verified changed paths or commit facts identify a migration. Otherwise use `No detectado`; do not infer it from an absent schema field.
- Derive `Impacto` only from evidenced affected layers or concrete changes, for example API, persistence, frontend, or cross-layer. Otherwise use `No detectado`.
- State business rules, invariants, functional scope, deployment steps, compatibility risks, and out-of-scope items only when the available evidence establishes them.

Read-only Git inspection may use only the verified range to count commits, read meaningful commit subjects, and list changed paths. It MUST NOT mutate Git, GitHub, or Jira.

### Validation Rules

- `### Validación ejecutada` reports only checks actually executed. List exact commands, check names, outcomes, or counts only when each fact is evidenced.
- Before writing `No se ejecutaron validaciones automatizadas`, check every allowed evidence source in the Evidence Rules. Use that exact text only when none proves an automated validation ran.
- `### Cómo validar` ALWAYS contains concrete manual steps a QA or reviewer can follow, derived from the evidenced change. The historical rule is explicit: “Cómo validar: write concrete steps a QA or reviewer can follow, not generic instructions”.
- `### Cómo validar` is not a restatement of executed checks. `Not run`, `Not provided`, `No se ejecutaron validaciones automatizadas`, or equivalent text is prohibited as its sole content.

### Canonical Templates

Use the selected template as the presentation shell. Replace placeholders with evidenced values. Omit every optional section rather than filling it with generic prose. Preserve headings, list indentation, and fenced Markdown so the complete block remains directly copyable into Jira. Never use pipe-based Markdown tables inside the Jira payload: Jira's visual editor may split, truncate, or flatten their cells during paste. Render evidence as a flat labeled list instead.

#### Compact

```markdown
### <FEATURE|FIX|REFACTOR|CHORE|DOCS>: <human-readable title>

<what changed and why>

### Cambios técnicos
- <reviewer-facing change>

### Validación ejecutada
- <executed check or No se ejecutaron validaciones automatizadas>

### Cómo validar
- <concrete validation step>

### Evidencia
- **Rama:** `<branch>`
- **Destino:** `<target or both manual-release targets>`
- **PR:** <URL>
- **Commits:** <candidate.commitCount>
- **Migraciones:** <Detectado or No detectado>
- **Impacto:** <evidenced layers/changes or No detectado>

### Subtareas
- <verb + what, max 14 words>
```

#### Detailed

```markdown
### <FEATURE|FIX|REFACTOR|CHORE|DOCS>: <human-readable title>

<what changed and why>

### Alcance funcional
- <evidenced user-facing behavior or outcome>

### Cambios técnicos
- <evidenced implementation change>
- <additional evidenced implementation change, when applicable>

### Reglas de negocio
- <evidenced rule or invariant>

### Migración y despliegue
- <evidenced migration, rollout, or deployment requirement>

### Bugs resueltos
- <evidenced bug and its resolved behavior>

### Validación ejecutada
- <evidenced command, check name, result, or count>

### Cómo validar
- <concrete reviewer or QA action derived from the change>
- <additional concrete action, when applicable>

### Riesgos / compatibilidad
- <evidenced risk, compatibility constraint, or breaking consideration>

### Evidencia
- **Rama:** `<branch>`
- **Destino:** `<target or both manual-release targets>`
- **PR:** <URL>
- **Commits:** <candidate.commitCount>
- **Migraciones:** <Detectado or No detectado>
- **Impacto:** <evidenced layers/changes or No detectado>

### Subtareas
- <verb + what, max 14 words>

### Fuera de alcance
- <evidenced excluded work>
```

In the Detailed template, `Alcance funcional`, `Reglas de negocio`, `Migración y despliegue`, `Bugs resueltos`, `Riesgos / compatibilidad`, and `Fuera de alcance` are optional and appear only with evidence. `Cambios técnicos`, `Validación ejecutada`, `Cómo validar`, `Evidencia`, and `Subtareas` are required once the render gate passes. Use `No se ejecutaron validaciones automatizadas` under `Validación ejecutada` only under its specific validation rule.

### Final Response

Return only a concise publication status followed by the label `JIRA COMMENT` and the complete Jira block in a fenced `markdown` block. Do not repeat a separate PR description. Keep the block emoji-free.

The Jira block is inert copy-paste text. Never call Jira, invoke Jira APIs or CLIs, create or edit Jira comments, or make Jira a publication dependency. Mark the complete fenced block as a lossless relay payload. Any parent-facing summary MUST return it byte-for-byte without paraphrasing, truncating, reformatting, or summarizing it.
