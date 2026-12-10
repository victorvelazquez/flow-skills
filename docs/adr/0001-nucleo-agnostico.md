# ADR 0001 — Agnostic check core, declared checks and knowledge packs

- Status: accepted
- Date: 2026-12-09
- Roadmap row: FS18

## Context

`/flow-audit` ran lint, typecheck, test, format, coverage and security commands that it guessed from the project (`scripts/lib/detect-tooling.mjs` and `buildToolchain`). FS15 measured four gaps:

- the scope was decorative: `--scope` and `--since` listed files, but the linter still ran `npx eslint .`;
- `--auto` and `--run-all` exited 0 even when a check failed;
- the recommendation was a fixed sentence, and `--checks-only` could answer PASS from a local cache without the evidence behind it;
- every new ecosystem meant more `if` branches inside the tool, and `.NET` (FS36, FS37) would add many more.

Commands that other projects run must not depend on what one tool guesses about one language.

## Decision

The command becomes `/flow-check` (and `/flow-audit-fix` becomes `/flow-check-fix`), built in three levels.

1. **Core** (`scripts/flow-check.mjs`): knows no language. It takes the scope from git (the working tree against `HEAD`, `--since <ref>` from the merge base, `--all`, narrowed by `--scope <path>`), runs commands, scans added lines and prints one schema, `flow-check/v1`, in every mode. Any failed or unstartable check, error-severity finding or invalid input exits 1. Recommendations are built from each result and finding; when there is nothing to do there are none.
2. **Declared checks** (`.flow/checks.json`, `flow-check-config/v1`): the project owns its commands. A command with `{files}` receives the scoped files filtered by its `extensions`; one without it runs on the whole project and says so with `scopeApplied: false`. Detection only proposes (`--detect`); the person confirms before `--init` writes the file. Without the file nothing runs and the status is `UNCONFIGURED`, never PASS.
3. **Knowledge packs** (`packs/<id>.json`, `flow-check-pack/v1`): data per ecosystem: how to recognise it, manifests, lockfiles, migrations, generated files, proposed commands with their conditions and variables, and line patterns tagged with a checklist ID, each with an example it must detect and one it must ignore. A single engine (`scripts/lib/flow-check-packs.mjs`) reads every pack; a test proves each example and that neither the core nor the engine names a language or tool. The first pack is `packs/node.json`.

Ecosystems without a pack keep a transitional proposal from the old detection (`scripts/lib/flow-check-legacy.mjs`). It only proposes; it never decides what runs.

The pass cache (`--checks-only`, `flow-audit-cache.mjs`, `flow-audit-output.mjs`) is removed. Evidence bound to the tree arrives with FS19 (FS19a: `.git/flow/check-evidence.json` and `--evidence`).

## Alternatives

- **Keep guessing and fix the bugs.** It fixes the exit codes but keeps the scope decorative and the per-language branches, and every new ecosystem changes the gate code.
- **One plugin module per language.** It is still code per language, and much harder to review than data with built-in examples.
- **Keep `/flow-audit` as an alias.** It keeps two names for one contract; the row asked for every reference to move.

## Consequences

- A project runs nothing until it confirms its checks once; after that, the result is what the project declared, not what the tool guessed.
- Adding an ecosystem means adding a pack and its examples, not touching the core (FS37 adds `.NET`).
- Commands, scripts and the pass cache change: anyone calling `/flow-audit`, `--checks-only` or reading `flow-audit-advisory-evidence/v1` must move to `/flow-check` and `flow-check/v1`. Nothing else in this repository read them.
- `scripts/lib/flow-check-legacy.mjs` shrinks as packs arrive, and is deleted when it has nothing left to propose.
