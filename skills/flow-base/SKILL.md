---
name: flow-base
description: "Volver a la rama base, actualizada y limpia, para empezar un ciclo nuevo; también listar, elegir o borrar ramas existentes."
license: MIT
metadata:
  author: gentleman-programming
  version: "2.0"
---

## Activation Contract

Use this workflow to return to the base branch (updated and clean) or to select, update, or delete an existing branch. Resolve the packaged `../../scripts/flow-base.mjs` runtime relative to this skill; it is the only branch-policy and mutation authority.

## Hard Rules

- Never run mutating Git commands directly or reimplement runtime resolution, inventory, update, or deletion policy.
- Treat input as data. Accept one token (or the reserved word `list`) matching `^[A-Za-z0-9][A-Za-z0-9._/-]*$`; never interpolate unvalidated input as shell syntax.
- Never delete without a separate explicit confirmation, including when deletion was requested initially.
- Never delete `main`, `master`, `develop`, `development`, `dev`, `staging`, `production`, the current branch, a remote-only branch, or any entry with `protected: true`.
- Never force-delete without explicit approval for that specific branch. Do not bulk-approve force deletion.
- Never discard changes, stash, reset, force checkout, merge non-fast-forward, or report success after a runtime failure. The only stash allowed is the runtime's own `--stash` mode, and only when the user passed `--stash` explicitly; never add it on your own after a dirty-worktree failure.
- The only files the runtime writes are the repository's `AGENTS.md`, only through `--agents-blocks --apply --block <names>` after the person confirmed those exact block names, and the missing release-please files, only through `--release-setup --apply` after the person confirmed them. Never edit `AGENTS.md` blocks or the release files yourself, never pass a block the runtime did not list in `offer`, and never apply on your own.
- This runtime selects existing local or remote branch identities. Remote-only checkout may materialize a local tracking ref, but it never creates a new branch identity from the current source, so it records no base provenance; Flow Commit owns that boundary.

## Decision Gates

| Input or result | Action |
| --- | --- |
| No input | Run the runtime with `--default`. It infers the first existing branch in the order `dev`, `develop`, `development`, `main`, `master` (local or remote) and switches with the same safe direct route. If the result has `mode: "auto-list"` (no candidate exists), present `display` and `instructions` verbatim, then request a selection through the host. |
| `--stash` alone, or `--stash` plus one valid branch token | Run the runtime with `--stash` (and that token). It stashes local changes including untracked files, switches, fast-forwards, then restores them. It only proceeds when the current branch's cycle is finished (no commits of its own, already merged into the target, its remote branch deleted, or a merged PR whose final commit equals the local `HEAD`); otherwise it refuses with `stashRefused` and changes nothing. Never bypass a refusal. Treat `--stash` as a reserved flag, never as a branch name. Report `stashed`/`stashRestored`. On `nextAction: "stash-conflict"` report that the switch happened, the changes remain in the stash (`stashRef`) and the conflicted files need manual resolution; do not drop, reset or retry. |
| Single token `list` | Run the runtime with `--auto-list`; present `display` and `instructions` verbatim, then request a selection through the host. |
| One valid branch token | Run the runtime with that single argument and present its structured result. |
| Number selected from bare listing | Map the number only through the current listing's displayed `branches` entry with matching `index` to its exact `name`. `allBranches` may validate name membership, not translate displayed numbers. Reject missing, stale, or ambiguous choices; validate the name as data, then invoke `--exact-branch <name>` once. The runtime fetches fresh inventory and rejects an absent exact identity without alias or prefix fallback. Never treat a number as a branch name. |
| Legacy interactive checkout | If already in `--checkout --branch <name>` compatibility mode, on `ask-pull` collect approval, then run the same command with `--pull`. Do not enter this mode for explicit selection. |
| Numeric delete request (`2 eliminar`, ranges or comma-separated numbers) | Map every number through the same displayed `branches` entry by `index` to its exact `name`. Reject missing, stale, duplicated or forbidden entries (protected, current, remote-only or forbidden names); `allBranches` may validate name membership, not translate displayed numbers. Present the exact candidate names and stop for separate confirmation explicitly naming those exact names before any `--delete --branch <name>`. |
| `ask-force-delete` | Stop and collect approval only for the named unmerged branch; run `--force` only after that approval. |
| `--default` (or `--stash` without a branch) ended with `success: true` and `nextAction: "done"` | Cycle start: run the runtime with `--agents-blocks` (read-only). It compares each block of the repository's `AGENTS.md` with its template in `templates/agents/`, for the profile `base` (never add `--profile` yourself: other profiles are requested by whoever calls the runtime, and `templates/agents/profiles.json` declares them), plus any catalog block already installed: `missing`, `outdated`, `current`, `modified` (same version, hand-edited text), `newer` or `malformed` (duplicated, unclosed, inverted or wrapping another marker). On `nextAction: "done"` add nothing. On `ask-agents-blocks` list each name of `offer` with its status and versions (`local` → `template`) and ask the person once, through the host, whether to apply them; the answer must name the exact blocks. Only then run `--agents-blocks --apply --block <a,b>` with those names. Report `modified`, `newer` and `malformed` blocks without offering them. After applying, tell the person `AGENTS.md` changed and is delivered like any change, with `/flow-commit` and `/flow-pr`, before starting a unit. A failure of this step never undoes or reports as failed the branch switch that already succeeded. |
| The `--agents-blocks` step ended (nothing offered, applied or declined) | Run the runtime with `--release-setup` (read-only). It reports whether the repository has the release-please setup of `templates/release/` (`release-please-config.json`, `.release-please-manifest.json` and a workflow that runs `release-please-action`) and its `releaseType` (`node` with a root `package.json`, else `simple`, whose version lives in the manifest and the tags). It also reports `releasePermission`, read with `gh` and never changed: GitHub ships the repository setting «Allow GitHub Actions to create and approve pull requests» off, and without it or a `RELEASE_PLEASE_TOKEN` secret the first release-please run fails to open its PR. On `missing` tell the person, whatever `nextAction` says, that the setting is off and show its `fixCommand` and `fixStep`; on `uncovered` (no `gh`, no network or no admin access) say the permission could not be checked; on `ok` add nothing. It never blocks. On `nextAction: "done"` add nothing else. On `ask-release-setup` list each path of `offer` and the `releaseType`, and ask the person once, through the host, whether to create them: release-please will then open a release PR with the version and `CHANGELOG.md` from the conventional commits, and merging it stays the person's decision. Only on an explicit yes run `--release-setup --apply`; it creates only the missing files and never overwrites one. After applying, tell the person the new files are delivered like any change, with `/flow-commit` and `/flow-pr`, and that the optional `RELEASE_PLEASE_TOKEN` secret lets CI run on the release PR. A failure of this step never undoes or reports as failed the branch switch that already succeeded. |
| A successful result carries `playbookSync` | The fast-forward brought merged changes and the runtime classified them. On `status: "SUGGEST"` tell the person, as a suggestion only, to run `/flow-playbook-sync`, naming the files of each non-empty list of `signals` (`dependencies`, `infrastructure`, `patterns`); never run it yourself and never block the cycle on it. On `NO_SIGNAL` say nothing. Name `uncovered` categories as not covered (no pack knows the project). On `ERROR` report its `error` as a limitation; the branch switch still succeeded. |
| Dirty-worktree error (`dirty: true`) | Present the runtime error including its `--stash` tip and stop. Do not run `--stash` unless the user asks for it. |
| Any other error | Present the runtime error and stop without alternate mutation. |

## Execution Steps

1. Load this skill before invoking the runtime.
2. For a manual branch token, pass exactly one validated argument through the one-token direct route. For a number resolved by `index` from the current displayed `branches` listing, validate its exact name and pass it with `--exact-branch <name>`; never route numbered names through direct aliases. Do not ask again to pull: explicit selection authorizes this safe checkout/update only. The runtime re-resolves and stale-checks the branch and owns fetch, resolution, clean-worktree checks, checkout/tracking, and fast-forward-only update. Never infer deletion authorization from invocation or number selection; deletion requires separate explicit confirmation.
3. For interactive mode, follow `nextAction`; never infer success.
4. Execute confirmed deletions sequentially with `--delete --branch <name>` and preserve per-branch force confirmation.

## Output Contract

Return the runtime status, resolved branch when present, update strategy/result, the `AGENTS.md` blocks offered or applied, the release-please files offered or created, the `/flow-playbook-sync` suggestion when `playbookSync.status` is `SUGGEST`, the pending-screens count when the result carries `pendingScreens` (for example «Quedan 3 pantallas pendientes de revisión en `docs/PANTALLAS-PENDIENTES.md`»; advisory, it never blocks the cycle), and required next action. For bare listing, preserve runtime-formatted output verbatim.
