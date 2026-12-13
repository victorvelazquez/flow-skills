# ADR 0002 — Risky migrations and contract changes are detected by line patterns and gate the pull request

- Status: accepted
- Date: 2026-12-11
- Roadmap row: FS30a, FS30b

## Context

A migration that drops, renames or retypes a column, adds a `NOT NULL` column without a default, or deletes or updates rows without `WHERE` can lose data that no rollback brings back. A contract change (a field of a shared Zod schema, a controller route, a package export or an OpenAPI operation removed or changed) breaks the consumers that still rely on it. Until now `/flow-check` only classified migration files and `/flow-pr` only warned on a breaking change without `## Migración`. Detection must be deterministic (no model, no Gentle Shell, no RDD) and must never claim safety for a project or file it does not know (FS36).

## Decision

- A pack pattern may name a file `class` (`manifests`, `lockfiles`, `migrations`, `contracts` or `generated`): it then scans only the files in that class of the same pack. Two optional fields refine it: `lines` (`added`, the default, or `removed`) picks the side of the diff, and `paths` (globs) narrows the files within the class. The examples of such a pattern name their `file`. Every pack declares `files.contracts`.
- `packs/node.json` flags, as `warning` findings with checklist `7.1`, added SQL lines in its `migrations` files that `DROP` a table, column, schema, view or type, `RENAME`, change a column type (PostgreSQL `ALTER COLUMN ... TYPE`, MySQL `MODIFY`/`CHANGE`, SQL Server `ALTER COLUMN <name> <type>`), add a `NOT NULL` column or `SET NOT NULL` without `DEFAULT`, or `DELETE`/`UPDATE` without `WHERE` on the same line. SQL comment lines are ignored. `DROP INDEX` and `DROP CONSTRAINT` lose no data and are not flagged.
- `packs/dotnet.json` (FS37a) declares as `migrations` the EF Core files `**/Migrations/*.cs` and `**/Migrations/**/*.cs` (one subfolder per `DbContext`), with `*.Designer.cs` and `*ModelSnapshot.cs` as `generated`, and flags with the same pattern ids and checklist `7.1` the added lines that call `DropTable`, `DropColumn` (`migration-drop`), `RenameTable`, `RenameColumn` (`migration-rename`) or `AlterColumn` (`migration-type-change`). C# comment lines are ignored. Its `detect` uses a wildcard in the file name (`*.sln`, `*.slnx`, `*.csproj`), which `detect.anyFile` accepts only in the last path segment.
- `packs/dotnet.json` (FS37d) declares as `contracts` the exported Swagger: `openapi*`/`swagger*` `.json`, `.yaml` or `.yml` files at any depth, the names `playbook/api-contract.md` §14 asks a project to export with `dotnet swagger tofile` or `Microsoft.Extensions.ApiDescription.Server`. It flags any non-blank removed or changed line with the same `contract-openapi` id and checklist `14.2` as Node. A Swagger that is only served at runtime, or exported with the default `<Project>.json` name, is not seen. In a repo both packs detect, a line both flag is listed once by `/flow-pr`.
- `packs/node.json` declares as `contracts` `packages/schemas/**`, `*.schema.*`, `*.schemas.*`, `*.controller.*`, `packages/*/index.*`, `packages/*/src/index.*`, `package.json` and `openapi*`/`swagger*` `.json`, `.yaml` or `.yml` files, and flags as `warning` findings their removed or changed lines (a changed line is a removed one plus an added one): a Zod field (`contract-schema-field`), a controller route decorator (`contract-route`), an `export` of a package entry or of `packages/schemas/**` (`contract-export`), the `"exports"` map of a `package.json` (`contract-package-exports`), all with checklist `15.4`, and any non-blank line of an OpenAPI or Swagger file (`contract-openapi`, checklist `14.2`). Added lines never signal: adding a field, route or export does not break consumers. The line of these findings is in the base version.
- `/flow-check` only reports the findings of both sides; its status does not change.
- `/flow-pr` runs, on the branch diff, the `migrations`-class patterns on added lines and the `contracts`-class patterns on removed lines, and blocks with `migration-rollback-missing` when one fires and the intent body has no `## Migración y rollback` heading. A moved file counts only what really changes; a deleted contract file removes all its lines. The sealed `approval.rules.rollback` keeps its shape. Without a detection nothing is required; a project where no pack declares either class is reported as not covered, never as safe.

## Alternatives

- A SQL parser: exact, but one per dialect and a dependency; lines are enough to ask a human to explain the rollback.
- A TypeScript or OpenAPI parser, or diffing schemas semantically: exact, but a dependency per format; a removed line is enough to ask who consumes it.
- Blocking in `/flow-check`: it would stop local work on a migration or contract change that is intended; the pull request is where the explanation belongs.
- Detecting every file under any `migrations/` folder by name: the pack already declares which files are migrations and contracts, and other ecosystems (FS37) bring their own.

## Consequences

- A `WHERE` on another line is a false positive: the person explains it in the section, which costs a paragraph, never lost data.
- A risky statement split across lines without the keywords on one line, a `/* ... */` comment (flagged as if it were code), `TRUNCATE`, or SQL that git can only read as binary are not handled: the check reduces risk, it does not certify safety.
- Contracts are line-based too: reordering or reformatting a field or route signals (a false positive that costs a paragraph), while a field split across lines or a Zod schema outside the declared paths is not seen. OpenAPI flags any removed line, descriptions included.
- `/flow-check` does not see deleted files (its scope lists only existing files) and an untracked file removes nothing; `/flow-pr` sees both. `package.json` is classified as a contract (for its exports map) in the `/flow-check` scope classes.
- .NET migrations (FS37a) reuse the same `class` field and the same gate; Swagger (FS37d) reuses `lines` and `paths`.
- In EF Core one call spans several lines: whether an `AlterColumn` makes a column non-nullable without a default lives in its `nullable:` and `defaultValue:` lines, so every `AlterColumn` is flagged. The `Down()` of a migration that creates a table calls `DropTable` and is flagged too: both are false positives that cost a paragraph.
