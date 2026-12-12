# ADR 0005 — Exceptions with expiry for `/flow-check` findings

- Status: accepted
- Date: 2026-12-12
- Roadmap row: FS33a

## Context

`/flow-check` reports pack and budget findings on every run, and an `error` finding fails it. A finding that the team has reviewed and decided to live with keeps reappearing, so people either stop reading the findings or remove the rule. Practice 15.3 asks for one registry of every "ignore with a reason" that expires, so an accepted risk is reviewed again instead of being forgotten.

The other flow gates already have one-shot exceptions sealed in their intents (`smellIgnores` in `/flow-commit`; `regressionException`, `sizeException` and `riskException` in `/flow-pr`). They belong to one commit or one pull request and end there.

## Decision

- The registry is `.flow/exceptions.json`, versioned with the project, schema `flow-check-exceptions/v1`: `{"schema": "flow-check-exceptions/v1", "exceptions": [{"rule", "file", "line", "reason", "by", "createdAt", "expiresAt"}]}`. `rule` is the pack pattern id of the finding (the checklist id for a budget finding, which has no pattern); `line` is a number, or `null` for a budget finding; dates are `YYYY-MM-DD`; `reason` is one line of at most 500 characters.
- `/flow-check --except <file>[:<line>] --rule <id> --reason <text> [--days <n>]` appends an entry: `by` is `git config user.email` (refused when unset), `createdAt` is today (UTC) and `expiresAt` is today plus `--days`, 30 by default, at most 365. The agent runs it only after the person confirms the reason. Editing the file by hand is also valid when every field is present.
- An exception silences the finding with the same `rule`, `file` and `line` while today (UTC) is on or before `expiresAt`. A silenced finding leaves `findings` (so it neither fails the run nor appears in the recommendations) and is listed in `evidence.exceptions.silenced` with its reason. After `expiresAt` the finding comes back and the entry is listed in `evidence.exceptions.expired` with a recommendation to fix it or renew it.
- The stored evidence records the earliest `expiresAt` it relied on; `--evidence` turns `STALE` with `exception expired` once that date has passed. A change to `.flow/exceptions.json` already changes the tree fingerprint.
- A malformed registry is an `ERROR` naming the entry and the field, never a silent pass.
- The one-shot intent exceptions stay where they are; this registry does not absorb them. `secret-detected` of `/flow-commit` cannot be ignored: it is not a `/flow-check` finding.

## Alternatives

- Store the registry in `.git/flow/`: rejected, an exception is a decision that must travel in the pull request and apply on every machine.
- Key by rule and file only, without the line: fewer renewals when code moves, but one entry would silence every future instance of the rule in that file.
- Absorb the intent exceptions now: it changes the contracts of `/flow-commit` and `/flow-pr` without anyone asking; a later row can do it.
- Exceptions without a maximum: a far expiry date would turn the registry back into a permanent ignore list.

## Consequences

- Accepted findings stop reappearing until their date, and come back on their own.
- An edit that moves a silenced line brings its finding back; the person renews the entry with the new line.
- `/flow-check` gains one write (`--except`) besides `--init`; both change only `.flow/`.
- Reversing it means deleting `.flow/exceptions.json`: every finding is reported again.
