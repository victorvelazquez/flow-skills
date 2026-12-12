---
name: flow-check
description: "Read-only check engine: runs the checks the project declares in .flow/checks.json on the git scope and reports evidence with one schema; a full run stores its evidence bound to the tree in .git/flow/. Trigger: /flow-check command."
trigger: /flow-check command
---

# flow-check

Use the runtime resource `../../scripts/flow-check.mjs`, resolved relative to this `SKILL.md` as `$SCRIPT`.

## Safety boundary

`flow-check` is read-only. It never edits code and never runs fixes; to change files the person separately invokes `/flow-check-fix`, which previews its fix commands and requires explicit host-native approval.

The only writes are `--init`, which creates `.flow/checks.json`, and `--except`, which appends to `.flow/exceptions.json`. Run `--init` ONLY after showing the person the `--detect` proposal and getting their confirmation, and `--except` ONLY after the person confirms the finding, the reason and the days. Ask; never confirm on their behalf.

## Three levels

1. **Core**: scope from git and the diff, running commands, one output schema. It knows no language.
2. **Declared checks**: the project lists its checks in `.flow/checks.json`:

   ```json
   {"schema": "flow-check-config/v1", "checks": [{"id": "lint", "command": "npx eslint {files}", "extensions": [".js", ".mjs"]}]}
   ```

   `{files}` in a command receives the scoped files, filtered by `extensions` when present. A command without `{files}` runs on the whole project and reports `scopeApplied: false`.

   Optional performance budgets (checklist 12.1) go in the same file: `"budgets": [{"id": "web-js", "files": "apps/web/dist/**/*.js", "maxGzipKb": 250}]`. A full run sums the gzip size of the files that match `files` (1 KB = 1024 bytes); it never runs the build, so build the frontend first. Over `maxGzipKb` it adds a `warning` finding with checklist `12.1`, the glob as `file` and `line: null`, which never fails the run; with no matching file the budget is `not-covered` with a recommendation, never a pass. A malformed budget is an `ERROR`.
3. **Knowledge packs**: `packs/<id>.json` describe file classes and line patterns tagged with checklist IDs; one engine reads them all. A pattern with a `class` (`manifests`, `lockfiles`, `migrations`, `contracts` or `generated`) scans only the files of that class of its own pack, optionally narrowed by `paths` globs, on the added lines or, with `lines: "removed"`, on the removed ones, and its examples name their `file`: the Node pack flags, as `warning` findings with checklist `7.1`, added lines of its migrations that `DROP` a table, column, schema, view or type, `RENAME`, change a column type, add a `NOT NULL` column without `DEFAULT`, or `DELETE`/`UPDATE` without `WHERE` on the same line, and removed or changed lines of its contracts (a shared Zod schema field, a controller route, a package export or `"exports"` entry, any line of an OpenAPI/Swagger file), whose line is in the base version; added contract lines never signal (ADR 0002). The same SQL outside the migrations is never flagged, and deleted or untracked files are not seen as contract removals. `/flow-pr` requires a `## Migración y rollback` section for both. Projects without a pack get a transitional proposal from the old toolchain detection, never a gate.

## Commands

```bash
node "$SCRIPT" --auto                          # also --run-all
node "$SCRIPT" --auto --since main
node "$SCRIPT" --auto --scope src/features/users
node "$SCRIPT" --auto --all
node "$SCRIPT" --run lint
node "$SCRIPT" --evidence                      # same scope modifiers as --auto
node "$SCRIPT" --scope
node "$SCRIPT" --detect
node "$SCRIPT" --init                          # only after the person confirms --detect
node "$SCRIPT" --except a.js:2 --rule debugger-statement --reason "<the person's reason>" [--days 30]
node "$SCRIPT" --report --file <results.json>
```

Scope: by default the working tree against `HEAD` (changed and untracked files, deleted files excluded); `--since <ref>` diffs from the merge base with `<ref>`; `--all` takes every file; `--scope <path>` narrows any of them.

Everything runs from the repository root, whatever the current directory: `.flow/checks.json`, the packs and the commands see the whole project, and `--scope` and `--file` stay relative to where it was called. File names are passed to `{files}` literally (single-quoted on POSIX); on Windows a name with `%` or `"` is refused with an `error`, because `cmd.exe` would expand it.

`--fix` and `--checks-only` are rejected: the pass cache was removed in favour of evidence bound to the tree.

## Exceptions with expiry

A finding the person decided to live with goes in `.flow/exceptions.json`, versioned with the project (ADR 0005):

```json
{"schema": "flow-check-exceptions/v1", "exceptions": [{"rule": "debugger-statement", "file": "a.js", "line": 2, "reason": "kept for the demo", "by": "person@example.com", "createdAt": "2026-12-12", "expiresAt": "2027-01-11"}]}
```

`rule` is the finding's `pattern` (its `checklist` for a budget finding, whose `line` is `null`). `--except <file>[:<line>] --rule <id> --reason <text> [--days <n>]` appends one entry: `by` is `git config user.email` (refused when unset), `createdAt` today in UTC, `expiresAt` today plus `--days` (30 by default, 1 to 365); `reason` is one line of at most 500 characters. Without `:<line>` the entry has `line: null`.

A full run silences every finding with the same `rule`, `file` and `line` while today (UTC) is on or before `expiresAt`: it leaves `findings`, so it neither fails the run nor appears in the recommendations, and is listed in `evidence.exceptions.silenced` with its `exception`. After that day the finding comes back and the entry is listed in `evidence.exceptions.expired`, with a recommendation to fix it or renew it. A malformed registry is an `ERROR` naming the entry and the field. `secret-detected` of `/flow-commit` is not a `/flow-check` finding and cannot be ignored here.

## Evidence bound to the tree

A full run (`--auto`, `--run-all`) stores `flow-check-evidence/v1` in `.git/flow/check-evidence.json` (per worktree, never in the working tree): `at`, `mode`, `status`, `head`, `tree` (a fingerprint of every tracked or untracked, not ignored file), `scope` (`mode`, `base`, `since`, `path`), the changed `files`, `configured`, `checks` with their `keyLines`, `findings` and `exceptionsExpireAt` (the earliest expiry of the exceptions the run relied on, or `null`). Each full run replaces it, failing or not; `--run <id>` is partial and stores nothing. The run's output gives the path in `evidence.stored`.

`--evidence` reads it and changes nothing: `FRESH` when `head`, `tree` and the scope asked for (with the same `--since`, `--all` or `--scope`) all match, or when HEAD only commits the tree the run checked: the stored `head` is an ancestor of HEAD, `tree` matches, the working tree is clean, no file changed its mode or was added as other than a plain `100644` file and no submodule pointer moved since the stored `head` (the fingerprint hashes bytes, not modes) and the scope names the same files (the same scope, or a working-tree run read with `--since` whose merge base is the stored `head`); `evidence.head` is then the commit the evidence describes (`null` unless `FRESH`); `STALE` with `reasons` (`head changed`, `tree changed`, `scope changed`, `exception expired` once today is after `exceptionsExpireAt`); `MISSING` when there is none; `ERROR` (exit 1) when the file is not valid evidence. `evidence.stored` carries the stored run, whose own `status` may be `FAIL`: `--evidence` reports freshness, not a pass.

## Output

Every mode prints `flow-check/v1` with:

- `status`: `PASS`, `FAIL`, `SKIP`, `UNCONFIGURED`, `INFO` or `ERROR`, and `FRESH`, `STALE` or `MISSING` for `--evidence`;
- `evidence`: `configured`, `packs`, `scope` (with `classes`), `checks` (`id`, `command`, `scopeApplied`, `files`, `status`, `exitCode`, `duration`, `keyLines`) `findings` (`file`, `line`, `checklist`, `severity`, `message`), `budgets` (`id`, `files`, `gzipBytes`, `maxGzipKb`, `status`: `within`, `over` or `not-covered`; empty without budgets or on `--run <id>`) and `exceptions` (`silenced` and `expired`, see above);
- `recommendations`: built from the evidence; empty when there is nothing to do.

Exit code 1 on `FAIL` or `ERROR` (a failed or unstartable check, an error-severity finding, invalid input); 0 otherwise. `UNCONFIGURED` and `SKIP` are never `PASS`.

## Presenting results

Report concisely to the person:

1. the status and the evidence behind it;
2. real failures;
3. findings;
4. recommendations, labelled as advisory.

Do not dump raw logs unless asked, and never claim a check ran when it was skipped or the project is unconfigured.
