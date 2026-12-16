---
name: flow-review
description: "Deterministic review prefilter and verdict ledger: classifies the changed files, lists candidate lines tagged with checklist IDs, infers the risk from the knowledge packs and stores one verdict per item bound to the tree in .git/flow/. Trigger: /flow-review command."
trigger: /flow-review command
---

# flow-review

Use the runtime resource `../../scripts/flow-review.mjs`, resolved relative to this `SKILL.md` as `$SCRIPT`.

## What the script does and what you do

The script never judges code. It decides **what** must be looked at and records **what was decided**; you judge each item against its checklist block (3 design and architecture, 4 error handling, 6 security, 7 data and concurrency; the project's `docs/CHECKLIST-BUENAS-PRACTICAS.md` when it exists) and record the verdict. The script guarantees that nobody skips looking; it does not guarantee the quality of the judgment.

- **Light review** (normal risk, the default): one verdict per candidate line. Zero candidates means no LLM work: report the result and stop.
- **Full review** (high risk): also one verdict per pair of changed file × checklist block (`r1`, `r2`…), for every code file and every file that raised the risk (a migration, a CI workflow), code or not. An `accepted` the agent gave before the risk became high is dropped and judged again.
- The risk is inferred by the script from the high-risk signals declared in the packs (auth, migrations, contracts, delivery). The person may raise it with `--risk high`. Lowering it is the person's decision, with their motive, in the `/flow-pr` intent (`riskException`); you never lower it and never ask the script to.

## Commands

```bash
node "$SCRIPT" --prepare                       # the working tree against HEAD
node "$SCRIPT" --prepare --since main          # the branch against its base, before a PR
node "$SCRIPT" --prepare --risk high           # only when the person asks for it
node "$SCRIPT" --verdict ok --id c1 --reason "raw is validated by the caller"
node "$SCRIPT" --verdict fixed --id c2
node "$SCRIPT" --verdict ok --id c4 --by reviewer   # only the independent flow-review agent
node "$SCRIPT" --verdict accepted --id c3 --reason "<the motive>"
node "$SCRIPT" --verdict accepted --id r1 --reason "<the person's motive>" --by person
node "$SCRIPT" --verdicts '[{"id":"c1","verdict":"ok","reason":"validated"},{"id":"r1","verdict":"fixed"}]'   # every verdict in one call
node "$SCRIPT" --evidence                      # same scope modifiers as --prepare
```

Scope modifiers, as in `/flow-check`: `--since <ref>`, `--all`, `--scope <path>`. Everything runs from the repository root.

## Flow

1. Run `--prepare` (with `--since <base>` before a PR).
2. Judge ONLY the listed `candidates` (light) and, in a full review, each `pairs` item: the whole file against that checklist block.
3. Record each verdict with `--verdict <ok|fixed|accepted> --id <id>`:
   - `ok`: looked at, nothing to change (a short `--reason` helps);
   - `fixed`: you changed that code and it is still flagged; a candidate that disappears after a fix needs no verdict;
   - `accepted`: the problem stays on purpose, always with `--reason <motive>`. In a high-risk review `accepted` is the person's decision: ask them, and record it with `--by person` only after they gave the motive. Never invent it.
   - `--by` signs the verdict: `agent` (the default), `person`, or `reviewer` for the independent `flow-review` agent (`hosts/pi/agents/flow-review.md`), which judges without the implementer's conversation and records only `ok` or `fixed`; the script refuses `accepted` from `--by reviewer` at any risk. `--by reviewer` is a declaration, not proof of who ran the script. `/flow-pr` shows the count per signature in `## Revisión`.
   - Several verdicts go in ONE call: `--verdicts '<json>'`, a JSON array of `{id, verdict, reason}` with the same rules per entry; `--by` signs the whole batch. It is all or nothing: one invalid entry (an unknown id, a repeated id, `accepted` without `reason`, a field other than those three) refuses the batch, names its position (`verdict 2 (c2): …`) and stores none of it. With a `'` in a reason, pass the array through a quoted heredoc: `--verdicts "$(cat <<'EOF' … EOF)"`.
4. After any edit, run `--prepare` again: verdicts of unchanged candidates carry over (even if the line moved); pairs of changed files start over.
5. The review is done when the status is `COMPLETE`.

`/flow-pr` requires it: before sealing the request it runs `--prepare --since <base OID>` itself (stored verdicts of unchanged items carry over, so a review made on the working tree before the commit still counts) and blocks with `review-missing` while an item has no verdict. Review with `--since <base>` before `/flow-pr` so the items match.

## Status

- `PENDING`: items without a verdict (`review.pending` counts them).
- `COMPLETE`: every item has a verdict, or there was nothing to review (a documentation-only diff spends no tokens).
- `UNCOVERED`: no pack with a `review` section covers the project: the review is «no cubierto» and blocks nothing. Files of an unknown language in a covered project are listed in `coverage.uncovered`. Today `node` and `dotnet` (C#: raw SQL interpolation, `AllowAnonymous`, empty catch, `BinaryFormatter`, secrets in `appsettings*.json`) have one. Data files are not scanned, except those a pattern asks for by `paths` (the `dotnet` secrets patterns read `appsettings*.json`); only those patterns judge them.
- `ERROR` (exit 1): invalid input or a refused verdict, or any refused entry of a `--verdicts` batch; the stored review is left untouched.

`--evidence` reads `.git/flow/review-evidence.json` and changes nothing: `FRESH` when `head`, `tree` and the scope asked for match; `STALE` with `reasons` (`head changed`, `tree changed`, `scope changed`), which asks for another `--prepare`; `MISSING` when there is none. Verdicts are refused on a stale review.

## Output

Every mode prints `flow-review/v1` with `status`, `review` (`level`, `risk` with `level`, `requested` and `signals`, `coverage`, `files` by class, `blocks`, `candidates` with `id`, `pattern`, `checklist`, `file`, `line`, `text` and `verdict`, `pairs`, `pending`), `evidence` and `recommendations`. `--prepare` also prints `criteria`, never stored: the acceptance criteria the `/flow-pr` criteria gate will ask evidence for, read from the commits since the `--since` base with the task ID of the branch name (`status` `COVERED`, `UNCOVERED` or `ERROR`, `reason`, `task`, `ficha` and the `criteria` IDs; `UNCOVERED` with `no-base` without `--since`). The `/flow-pr` and `/flow-ship` prompts launch the `flow-review` agent only when `review.pending` is above 0 or `criteria.criteria` lists IDs; a task ID only in the future PR title is not seen, and the criteria gate still blocks.

## Presenting results

Report concisely: the status, the risk and why, the items you judged with their verdict, and what is left for the person (high-risk `accepted` motives). Never claim an item was reviewed without recording its verdict.
