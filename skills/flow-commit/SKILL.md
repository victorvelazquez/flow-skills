---
name: flow-commit
description: "Prepare semantic commit units and execute one sealed, verified Git transaction."
license: Apache-2.0
metadata:
  author: gentleman-programming
  version: "7.0"
---

# Flow Commit

## Activation Contract

Use this workflow to commit current local changes through Flow. Resolve the packaged `../../scripts/flow-commit.mjs` runtime relative to this skill; it is the Git execution source of truth.

## Hard Rules

- Keep one specialized workflow session. It reads necessary diffs, chooses ordered semantic units, and never delegates or sends full diff/request context through another agent.
- Each unit owns exact disjoint prepared ordinals and uses `type(scope): outcome`, or `type(scope)!: outcome` for a breaking compatibility change. Add an optional exact-preserved body only when useful; it may include a `BREAKING CHANGE: ...` footer.
- Never use direct Git mutation, push, PR, audit, build, install, sync, generic file writes, shell encoding/substitution/redirection, automatic retries, hook skipping, or global rollback.
- `--unstage` is a reserved runtime option, never a commit instruction. Pass `--prepare --unstage` only when the user's arguments are exactly `--unstage`; never add it on your own after an `index-not-empty` failure. Present that error with its `hint` and stop.
- Raw payloads, snapshots, fingerprints, sealed requests, handles, and temp paths are internal. User output is compact prose.
- Manual `/flow-commit` invocation authorizes local commit execution. Do not request a second approval or conversational confirmation.
- Permit only one bounded structured author correction after `invalid-payload`, `invalid-intent`, `coverage-mismatch`, `invalid-branch`, or `protected-branch`. Otherwise stop once on noop, blocker, drift, partial, failure, or unknown effects; a retry requires fresh user action and preparation.

## Decision Gates

| Prepared branch state | Required author field and runtime action |
| --- | --- |
| `protected` is `true` | Supply `branchName: "<type>/<task>"`; runtime derives create. Derive a concise lowercase kebab-case task name from the dominant unit and ensure the complete name passes `git check-ref-format --branch`. |
| `protected` is `false` | Omit `branchName`; runtime derives keep. |

Never keep a protected branch. Branch creation belongs only to sealed execution. Successful creation transactionally records `branch.<new>.gh-merge-base=<source>` and verifies it; creation rollback removes both branch and stale provenance.

## Workflow

1. Run `../../scripts/flow-commit.mjs --prepare` through the resolved runtime. It returns compact ordered effective Git changes and an opaque prepare handle, never a writable path. Regular-file status-only modifications with no Git-normalized delta receive no authorable ordinal; their observed raw bytes and mode remain drift-bound. A staged index still blocks preparation, with `index-not-empty` and `error.hint: "/flow-commit --unstage"`. With the user's explicit `--unstage`, run `--prepare --unstage`: the runtime saves the staged paths, runs a mixed `git reset` (index only, never the working tree), re-reads the state, continues the normal preparation and reports `unstaged: [paths]` (a staged rename lists both its old and new path). It still refuses during a merge, rebase, cherry-pick, revert or bisect, with unresolved conflicts, or while another execution holds the repository lock. Report `unstaged` to the user. Preparation also blocks with `secret-detected` when the changes add a known secret (PEM private key, AWS access key ID, GitHub, OpenAI, Anthropic or Slack token, or a literal `*SECRET*`/`*TOKEN*`/`*PASSWORD*`/`*API_KEY*` assignment in a `.env*` file other than `.example`, `.sample`, `.template` or `.dist`). The message lists `path:line (rule)` and never the value; a secret already present in `HEAD` is not reported again, and binary files and deletions are not scanned. Present the locations with the `hint` and stop: there is no bypass, so the user removes the value or stops tracking the file. When `.gitignore` does not cover `.env`, `ready` and `noop` carry `warnings: [{ code: "env-not-ignored", message }]`; report it to the user without blocking. After the secret gate, preparation runs the `/flow-refactor` rules on the lines the prepared files add against `HEAD`. A `debugger` statement or an empty `catch` blocks with `code-smell-blocked`; the message lists `path:line (rule)`. Present the locations with the `hint` and stop: there is no bypass. An invalid `.flow/refactor.json` blocks with `refactor-config-invalid`. Every other smell is a warning: `ready` and `noop` carry, after any `env-not-ignored`, `{ code: "code-smell", message: "<path>:<line> (<rule>): <summary>", rule, path, line, draft }` with a `flow-debt-draft/v1` `draft`. Report each as `path:line (rule)` with its summary and the title of its debt `draft`. The workflow agent runs without questions and cannot call `/flow-debt`, so it never offers choices or asks: the person decides after the commit whether to fix it, send its `draft` to the debt inventory (`/flow-debt` `create-preview` and `prepare-create`), or leave it. Warnings never block: the commit goes ahead with them reported. Last comes one `{ code: "smells-not-covered", message }` warning when prepared text files have a type the rules do not know (not generated, not a known code extension): the message counts them, lists up to 20 and says «no cubierto»; report it without blocking and offer no choices. When the repository has a remote base (`origin/HEAD`, `origin/main` or `origin/master`), `ready` and `noop` carry `branchTotal: { base, added, deleted, total, excluded, uncovered }`: the handwritten lines of the branch since its merge base, pending changes included, without lockfiles, generated files or tests (the same exclusion as the `/flow-pr` size gate, `.flow/size.json` included); `excluded` is a file count and `uncovered` lists binary files. It is informative: report it, and that `/flow-pr` warns past 450 and blocks past 600. `noop` ends the workflow when no effective changes remain.
2. Read only necessary `git diff`, `git log`, `git show`, and `git status` information in this same workflow session.
3. Define strict `flow-commit/author-intent-v1` semantics. Units reference only zero-based prepared ordinals, in unit order, with every ordinal covered exactly once and no duplicates. Supply `branchName` only when prepare reports `protected: true`. Only when the user's `/flow-commit` arguments already ask to ignore a reported `code-smell` warning with a reason (never ask for one), add it to the optional `smellIgnores: [{ path, line, rule, reason }]`: each entry matches exactly one `code-smell` warning of this prepare (`path`, `line` and `rule` as reported; a `code-smell-truncated` remainder cannot be ignored), at most once, and `reason` is the user's one-line reason of at most 500 characters (no line breaks or control characters). Without ignores, omit the field: an empty list is `invalid-intent`. Anything else is `invalid-intent`. The ignore is sealed with the intent and reported, never persisted: a later prepare warns again.
4. Construct transport through the read-only runtime helper: `--encode-author-intent --handle <prepare-handle> [--branch-name <name>] --unit <comma-ordinals> --title <title> [--body <body>] ... [--ignore-smell <path>:<line>:<rule> --reason <reason>] ...`; each `--ignore-smell` is followed directly by its `--reason`. Pass text as individual argument values without shell control syntax; omit an optional body rather than weakening safety. The helper validates semantics and emits one canonical unpadded Base64URL token. The token is limited to 6000 characters; there is no chunking. Never encode mentally.
5. Run `--author-intent --handle <prepare-handle> --payload-b64url <token>`. The runtime strictly rejects padding, invalid alphabet, non-canonical re-encoding/JSON, malformed UTF-8/JSON/schema, extras, duplicate or out-of-range ordinals, missing coverage, and oversize payloads. One recoverable invalid attempt is non-consuming; correct structured fields and repeat encoder plus author at most once. Successful authoring is exclusive and exact replay is idempotent.
6. Run `--seal --handle <authored-handle>` once. Present repository basename, current branch/HEAD abbreviation, runtime-derived branch action, ordered titles, exact paths, body presence/byte counts, totals, and any `ignoredSmells`. Keep opaque handles internal. Seal remains authoritative for repository/content drift, branch conditions, collision, expiry, and authored intent.
7. Invoke `--execute --handle <sealed-handle>` once after sealing, under manual command authorization. Report compact verified results; success lists commit OID/title and counts without bodies or repeated path arrays. Partial/failure includes actionable remaining paths and recovery. Seal and execute failures require fresh user action, not retries.

## Safety Contract

Preparation binds the exact strict v3 prepared-envelope bytes into the opaque prepare handle digest, then internally binds canonical repository/common-dir identity, branch, HEAD, empty index, operation state, path statuses, bytes, executable mode, deletions, untracked content, and symlink targets. Author and seal return phase-specific digest-bound handles. Execute validates prepared, authored, and sealed digests before trusting authority, then reinspects repository authority and atomically claims the handle and repository-scoped lock before mutation.

The encoder is deterministic and read-only; authoring is runtime-owned and grants only authored authority. Prepared tamper, expiry, unsafe files or ownership, invalid handles, branch collisions, and unknown failures remain fail-closed. Obsolete v2 handles and CLI routes return actionable prepare-again failures; live v2 stores are not migrated and may expire.

Commits retain normal hooks, exact staging, write-tree, parent/tree/path/message postconditions, CAS rollback for a rejected runtime commit, partial completed commits, and leftovers. Hook identity is never claimed; only observable hook effects and postconditions are reported. Abandoned claims/locks and consumed handles fail closed and require fresh preparation.

## Output Contract

- Before execute: repository basename, current branch/HEAD abbreviation, current/create branch action, ordered titles, exact paths, body presence/bytes, and file/commit totals.
- Preparation: the `branchTotal` when present, any `warnings` from prepare, for `secret-detected` the `path:line (rule)` locations without values, for `code-smell-blocked` the `path:line (rule)` locations, for `task-ficha-incomplete` the `docs/ROADMAP.md:<line> <ID> (<problem>)` entries (a `Pendiente` row the commit adds or modifies whose ficha is missing, lacks one of `## Qué es`, `## Decisiones`, `## Cuidados`, `## Plan propuesto` and `## Abierto`, or has an open item without a recommendation; the person or the agent completes the ficha, never by inventing decisions), and each `code-smell` warning as `path:line (rule)` with its debt draft title, decided by the person after the commit (at most 50 are listed; a `code-smell-truncated` warning counts the rest and points to `/flow-refactor`).
- Success: status, branch effect, OID/title per commit, counts, observed leftovers (including any remaining non-authorable status-only paths).
- When the intent carried `smellIgnores`, seal and every execute result after the claim carry `ignoredSmells: [{ path, line, rule, reason }]`: report each as `path:line (rule)` with its reason.
- Every result distinguishes verified `completed` commits, active `stoppedAt` unit or null, later `notAttempted` units, exact intended `outstandingPaths`, and broader observed `leftovers`.
- Partial/failure: report those concepts, observed effects, and fresh-prepare recovery without implying that an unattempted unit failed.
- Never repeat bodies or expose payload/request/snapshot/fingerprint internals.
