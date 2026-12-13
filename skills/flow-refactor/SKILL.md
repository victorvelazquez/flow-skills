---
name: flow-refactor
description: "Deterministic, read-only code-smell detection on changed lines and neutral Flow Debt drafts. Trigger: /flow-refactor command."
trigger: /flow-refactor command
license: Apache-2.0
metadata:
  author: Victor Velazquez
  version: "3.1"
---

# flow-refactor

`flow-refactor` is a bounded source inspection. It produces deterministic JSON findings and output-only neutral drafts. It never edits a file or starts another workflow.

## Safety boundary

- Read source files only. Do not write, format, test, lint, build, install, apply, or auto-fix.
- Do not invoke an external review, delivery, approval, debt lifecycle, or agent handoff.
- Do not synthesize approval or report a finding as accepted, resolved, or applied.
- Treat every draft as advisory output. A separate, explicitly requested workflow may evaluate it later.

## Run the runtime

Resolve `$SCRIPT` from `../../scripts/flow-refactor.mjs`, relative to this `SKILL.md`.

| Invocation | Script call |
| --- | --- |
| `/flow-refactor` | `node "$SCRIPT" --scope` |
| `/flow-refactor --since` | `node "$SCRIPT" --since` |
| `/flow-refactor --since <branch>` | `node "$SCRIPT" --since <branch>` |
| `/flow-refactor --module <path>` | `node "$SCRIPT" --module <path>` |
| `/flow-refactor --scope <path>` | `node "$SCRIPT" --scope <path>` |

Pass arguments as data; never interpolate them into shell syntax. The runtime resolves scope locally and emits JSON only.

## Supported deterministic rules

The rules read lines, indentation, and literal patterns; there is no syntax analysis. A finding is emitted only when its literal source evidence is present on a line the change added:

| Rule | Severity | Evidence |
| --- | --- | --- |
| `debugger-statement` | error | A `debugger` statement line in a JavaScript-family file |
| `empty-catch` | error | A `catch` with an empty body in a C-like language (JavaScript family, C#, Java, Kotlin, Swift, PHP, Dart, Scala, C++) |
| `debug-output` | warning | `console.log(...)`, `console.debug(...)`, or C# `Console.Write(...)` and `Console.WriteLine(...)` |
| `commented-code` | warning | A line comment that reads as code |
| `magic-number` | warning | A number other than 0, 1, 2, 10, 100, or 1000 outside a named constant or a C# attribute line (`[Range(18, 120)]`) |
| `long-function` | warning | A function longer than 50 lines, measured by indentation |
| `deep-nesting` | warning | A control statement nested more than 4 levels inside a function |
| `large-file` | warning | A file that grew past 300 lines |
| `duplicate-block` | warning | 6 or more significant lines repeated in the same file |
| `todo-without-task` | warning | `TODO` or `FIXME` without a task reference (`#123`, an id such as `ABC-12` or `FS22b`, or a URL) |

Each finding carries `rule`, `path`, `line`, `severity` (`error` or `warning`), and `summary`. Findings are sorted by path, line, and rule. The runtime reads only portable working-directory-relative paths so every generated draft has a valid Flow Debt `scope`.

- **Changed lines.** The base is the revision the scope was measured against: `HEAD` for working-tree changes, the merge base for `--since`, and `HEAD~1` for the last-commit fallback. An explicit `--scope <path>` or `--module <path>` and the directory scan have no base, so every line counts as added; a file absent from the base is new as a whole.
- **Tests and generated files.** Test paths (`test/`, `tests/`, `__tests__/`, `spec/`, `*.test.*`, `*.spec.*`, `*_test.go`, C# `*Tests.cs`, `*Test.cs` and folders ending in `Tests/`) get only the error rules. Generated paths (`node_modules`, `dist`, `build`, `coverage`, `bin`, `obj`, minified and designer files), binary files, and unknown extensions are skipped.
- **Limits.** `.flow/refactor.json` may override the limits: `{ "schema": "flow-refactor-config/v1", "limits": { "functionLines": 50, "nesting": 4, "fileLines": 300, "duplicateLines": 6 } }`. Every limit is optional and a positive integer; no other key is accepted.
- **`/flow-commit`.** `/flow-commit --prepare` runs the same rules on the prepared files against `HEAD`: error findings block the commit and warnings are reported with their drafts.

## JSON output

The runtime returns exactly one `flow-refactor-report/v1` object with:

- `mode: "read-only"`;
- resolved, sorted `scope`;
- `status: "findings"` plus sorted `findings` and one draft per finding, or `status: "clean"`, `findings: []`, `drafts: []`, and `message: "No supported smells detected."`;
- `status: "error"`, `code: "refactor-config-invalid"`, a `message` naming the problem, `findings: []`, and `drafts: []` when `.flow/refactor.json` is invalid; the runtime exits with code 1;
- normalized `flow-debt-draft/v1` drafts whose producer is `flow-refactor`.

Emit exactly one neutral `flow-debt-draft/v1` document per finding; error findings produce `severity: "high"` drafts and warnings `severity: "medium"`. `flow-refactor` does not invoke flow-debt, persist the document, or mutate storage. A draft is not previewed, approved, executed, delivered, or auto-applied. Report the JSON faithfully; do not add claims that the scope is approved or ready for delivery.
