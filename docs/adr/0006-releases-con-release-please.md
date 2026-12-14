# ADR 0006 — Releases and changelog with release-please

- Status: accepted
- Date: 2026-12-12
- Roadmap row: FS35

## Context

Every project delivers with `/flow-commit`, which already enforces Conventional Commit titles, but none
of them turns those commits into a version and a `CHANGELOG.md` the same way. `repo-panel` uses
release-please; other repositories have nothing, or an inactive setup. The person wants one mechanism
for every repository, offered by `/flow-base` to a project that lacks it, and delivery (merging a
release) stays the person's decision.

## Decision

- Every repository uses release-please through GitHub Actions, from the shared files in
  `templates/release/`: `release-please-config.json`, `.release-please-manifest.json` and
  `.github/workflows/release-please.yml`.
- The release type is `node` when the repository has a root `package.json`, and `simple`
  otherwise: its version lives in the manifest and the tags, and release-please updates a
  `version.txt` only when the repository already has one. Updating versions inside `.csproj` files is left to FS37.
- The configuration is the one of `repo-panel` without `prerelease: true`: `bump-minor-pre-major`,
  `include-v-in-tag`, no component in the tag. A repository that wants prereleases edits its copy.
- The manifest starts at the version `package.json` declares, or `0.0.0`.
- The workflow runs only on the default branch, pins the action by SHA, asks only for
  `contents: write` and `pull-requests: write`, and uses the optional `RELEASE_PLEASE_TOKEN` secret so
  CI runs on the release PR.
- `/flow-base --release-setup` reports the missing files read-only; `--release-setup --apply` creates
  them only after the person confirms, and never overwrites an existing file. A workflow under another
  name that already runs `release-please-action` counts as present.
- release-please needs the repository setting «Allow GitHub Actions to create and approve pull requests»
  (off by default) or a `RELEASE_PLEASE_TOKEN` secret to open its PR. `--release-setup` reads both with
  `gh` and reports `releasePermission` (`ok`, `missing` with the command and the Settings step to enable
  it, or `uncovered` without `gh` or network); it never changes the setting and never blocks (FS44).

## Alternatives

- A version and changelog generator inside `flow-*`: deterministic and host-independent, but it
  reimplements what release-please already does (semver from commits, changelog, tags) and adds code to
  maintain. All the projects live on GitHub, so the dependency on Actions costs nothing today.
- Cutting the release from `/flow-pr`: mixes publishing a task with publishing a version, and would need
  push rights for tags from the local machine.
- Copying `repo-panel` as is: its `prerelease: true` would mark every release as a prerelease, which
  should not be the default.

## Consequences

- Every repository gets the same release flow: a release PR that release-please keeps up to date, and a
  tag and GitHub release when the person merges it.
- Releases depend on GitHub Actions and on the commits keeping the Conventional Commit format.
- `/flow-base` writes a second kind of file besides `AGENTS.md`, always behind the person's confirmation.
- Reverting the decision means deleting the three files from each repository and the
  `--release-setup` mode; existing tags and changelogs stay valid.
