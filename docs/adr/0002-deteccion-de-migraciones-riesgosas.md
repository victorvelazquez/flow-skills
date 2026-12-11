# ADR 0002 — Risky migrations are detected by line patterns and gate the pull request

- Status: accepted
- Date: 2026-12-11
- Roadmap row: FS30a

## Context

A migration that drops, renames or retypes a column, adds a `NOT NULL` column without a default, or deletes or updates rows without `WHERE` can lose data that no rollback brings back. Until now `/flow-check` only classified migration files and `/flow-pr` only warned on a breaking change without `## Migración`. Detection must be deterministic (no model, no Gentle Shell, no RDD) and must never claim safety for a project or file it does not know (FS36).

## Decision

- A pack pattern may name a file `class` (`manifests`, `lockfiles`, `migrations` or `generated`): it then scans only the added lines of files in that class of the same pack. The examples of such a pattern name their `file`.
- `packs/node.json` flags, as `warning` findings with checklist `7.1`, added SQL lines in its `migrations` files that `DROP` a table, column, schema, view or type, `RENAME`, change a column type (PostgreSQL `ALTER COLUMN ... TYPE`, MySQL `MODIFY`/`CHANGE`, SQL Server `ALTER COLUMN <name> <type>`), add a `NOT NULL` column or `SET NOT NULL` without `DEFAULT`, or `DELETE`/`UPDATE` without `WHERE` on the same line. SQL comment lines are ignored. `DROP INDEX` and `DROP CONSTRAINT` lose no data and are not flagged.
- `/flow-check` only reports the findings; its status does not change.
- `/flow-pr` runs the same `migrations`-class patterns on the branch diff and blocks with `migration-rollback-missing` when one fires (a moved migration counts only the lines it really adds) and the intent body has no `## Migración y rollback` heading. Without a detection nothing is required; a project no pack covers is reported as not covered, never as safe.

## Alternatives

- A SQL parser: exact, but one per dialect and a dependency; lines are enough to ask a human to explain the rollback.
- Blocking in `/flow-check`: it would stop local work on a migration that is intended; the pull request is where the explanation belongs.
- Detecting every file under any `migrations/` folder by name: the pack already declares which files are migrations, and other ecosystems (FS37) bring their own.

## Consequences

- A `WHERE` on another line is a false positive: the person explains it in the section, which costs a paragraph, never lost data.
- A risky statement split across lines without the keywords on one line, a `/* ... */` comment (flagged as if it were code), `TRUNCATE`, or SQL that git can only read as binary are not handled: the check reduces risk, it does not certify safety.
- Contract changes (FS30b) and .NET migrations (FS37) reuse the same `class` field and the same gate.
