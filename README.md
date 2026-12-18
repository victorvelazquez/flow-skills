# flow-skills

Flow Skills is a collection of portable `flow-*` AI workflows for **Pi** (and Gentle Shell, which is built on Pi). Each skill is a `SKILL.md` that drives a deterministic Node runtime under `scripts/`, except `flow-learn`, which is instructions plus a small vault guard.

## Layout

The skills locate their runtimes with paths relative to their own `SKILL.md` (for example `../../scripts/flow-commit.mjs`), so these folders must stay siblings:

```
skills/          one folder per skill (SKILL.md + references/phases)
scripts/         flow-*.mjs runtimes, with shared code in scripts/lib/
core/            debt contract and backlog modules used by flow-debt and flow-refactor
playbook/        shared engineering playbook used by flow-playbook-sync and flow-playbook-compare
hosts/pi/        prompts (the /flow-* slash commands), the direct-command extension and agent definitions
package.json     Pi package manifest (declares skills, prompts and the extension)
```

## Install in Pi

Pi reads the package in place; nothing is copied. Register this folder as a package source in the Pi settings file (Gentle Shell: `~/.gentle-shell/agent/settings.json`):

```json
{
  "source": "<absolute path to this folder>",
  "prompts": [
    "hosts/pi/prompts/flow-avance.md",
    "hosts/pi/prompts/flow-commit.md",
    "hosts/pi/prompts/flow-learn.md",
    "hosts/pi/prompts/flow-next.md",
    "hosts/pi/prompts/flow-playbook-sync.md",
    "hosts/pi/prompts/flow-pr.md"
  ],
  "skills": [
    "skills/flow-avance",
    "skills/flow-base",
    "skills/flow-commit",
    "skills/flow-learn",
    "skills/flow-next",
    "skills/flow-playbook-sync",
    "skills/flow-pr"
  ]
}
```

The `prompts` and `skills` lists are filters: only what you list is loaded. Omit them to load everything `package.json` declares. A skill gets a `/flow-*` slash command only if it has a prompt in `hosts/pi/prompts/`; today that is `flow-avance`, `flow-commit`, `flow-learn`, `flow-next`, `flow-pr`, `flow-ship` and `flow-playbook-sync`. `/flow-pr` sends you to `/flow-review` when it blocks with `review-missing`, so keep the extension loaded and list `flow-review` among the skills, and `/flow-base` suggests `/flow-playbook-sync`, so list them together when you filter.

`/flow-adopt`, `/flow-base`, `/flow-check`, `/flow-debt` and `/flow-review` are not prompts: the extension `hosts/pi/extensions/flow-commands.js` runs their script directly, without a model turn, and shows its JSON result in the conversation (where the agent can read it later). `/flow-check` runs `--auto` by default and passes its modifiers through; `--init` first shows the `--detect` proposal and `--except` shows the exception, and each writes only after you confirm the dialog. `/flow-adopt` accepts only `[--check] [--profile panel,sala,piloto]`: `--check` runs the read-only check, and otherwise it shows the adoption plan, warns about obsolete instruction files and repeated `AGENTS.md` sections, asks for each `AGENTS.md` block, for the `pre-commit` hook, (with `--profile panel`) for the padrón and for migrating the OpenSpec changes to `docs/ROADMAP.md`, applies only what you confirm and runs the check again. `/flow-debt` runs only `list` (`list --status pending|done|promoted|all`); any other operation is refused and goes through the `flow-debt` skill. `/flow-review` accepts only `--since <ref>`, `--all`, `--scope <path>` and `--risk high`, runs `--prepare` with them, and only when items are left without a verdict hands the judgment to the agent with a user message that follows the `flow-review` skill (as a follow-up if the agent is busy); with nothing pending no model turn starts. `/flow-base` accepts only `[<branch> | list] [--stash]` and runs `--default` without arguments; a listing, an ambiguous branch or a missing base candidate asks which branch with a dialog and switches with `--exact-branch`, and the listing's `Delete branches…` option deletes local branches that are not protected nor current, each after its own confirmation, and force-deletes an unmerged one only after a second confirmation for that branch. After returning to the base branch (`--default` or `--stash` alone) it offers each `AGENTS.md` block and the missing release-please files, applying only what you confirm, and tells you about a `/flow-playbook-sync` suggestion, pending screens and a missing Actions permission. Without a UI (print or JSON mode) nothing that asks runs. A settings filter without an `extensions` property loads it; `"extensions": []` turns it off.

### Agents (manual step)

`/flow-commit` and `/flow-pr` run through named agents, which Pi does not install from the package. Copy them into the local Pi agent directory (Gentle Shell: `~/.gentle-shell/agent/agents/`; plain Pi: `$PI_CODING_AGENT_DIR/agents/` or `~/.pi/agent/agents/`):

```bash
cp hosts/pi/agents/flow-commit.md hosts/pi/agents/flow-pr.md <pi-agent-dir>/agents/
```

Model routing (`model:` and `thinking:` lines) is local configuration added to the installed copies; it is not part of the repository definitions.

### Playbook location

`flow-playbook-sync` finds the playbook through `FLOW_PLAYBOOK_PATH`, then `--playbook-path`, then by walking up from the working directory looking for `Tools/flow-skills/playbook/`. On another machine, keep that folder layout or set `FLOW_PLAYBOOK_PATH`.

## Skills

| Skill | Description |
| --- | --- |
| `flow-check` | Read-only check engine: runs the checks declared in `.flow/checks.json` on the git scope and reports evidence with advisory recommendations; silences findings covered by an unexpired exception of `.flow/exceptions.json` (`--except` adds one, 30 days by default) and brings them back once it expires; full runs store evidence bound to the tree in `.git/flow/` (`--evidence` says if it is fresh); flags risky SQL in the pack's migrations and removed or changed contract lines (Zod fields, routes, exports, OpenAPI) as warnings; warns when a built bundle exceeds its gzip budget in the optional `budgets` of `.flow/checks.json` |
| `flow-check-fix` | Separately invoked, host-approved configured check fixes |
| `flow-review` | Deterministic review prefilter: classifies the changed files, lists candidate lines with checklist IDs, infers the risk from the packs and records one verdict (`ok`, `fixed`, `accepted` with motive) per item, signed `agent`, `person` or `reviewer`, bound to the tree in `.git/flow/review-evidence.json`; «no cubierto» without a review pack. The independent `flow-review` agent (`hosts/pi/agents/flow-review.md`, no `edit` tool) judges without the implementer's conversation, signs only `ok` or `fixed` with `--by reviewer` (the script refuses its `accepted`), reports problems as `file:line` and returns `criteriaEvidence` built from observed evidence |
| `flow-avance` | Progress report for the whole project, counted by `scripts/flow-avance.mjs` (rows by state, route ordered by dependencies, the computed `En revisión`, `Lista` and `En curso` states and the next row from `scripts/flow-states.mjs`), including the `/flow-debt` inventory (pending, promoted and done), with an optional confirmed next step; no parameters |
| `flow-base` | Return to the updated, clean base branch to start a new cycle; also safe branch selection and guarded cleanup; at cycle start it offers to insert missing or update outdated `AGENTS.md` blocks from `templates/agents/` (`panel:*`, `orquestacion:*`, `panel:calidad`), by profile: `base` by default, and `panel`, `sala` and `piloto` only when the script gets `--agents-blocks --profile <names>` (`templates/agents/profiles.json`); it also offers to create the missing release-please files of `templates/release/` (version and `CHANGELOG.md` from the conventional commits, type `node` or `simple`, ADR 0006), never overwriting one, and warns when the repository setting «Allow GitHub Actions to create and approve pull requests» is off and there is no `RELEASE_PLEASE_TOKEN` secret, which release-please needs to open its PR; after pulling a merged PR that changed dependencies, infrastructure or patterns it suggests `/flow-playbook-sync` |
| `flow-build` | Guided project documentation generation |
| `flow-commit` | Prepared, sealed, and verified semantic commits; reports the handwritten-line total of the branch (`branchTotal`); runs the `/flow-check` checks on the tree to commit and only warns (`checks-failed`), storing the evidence `/flow-pr` reuses; blocks with `task-ficha-incomplete` a `Pendiente` roadmap row it adds or modifies while its ficha is incomplete |
| `flow-debt` | Project-local technical-debt lifecycle guidance |
| `flow-docs-sync` | Previewed incremental documentation updates |
| `flow-learn` | Study queue, concise lessons, Obsidian notes and glossary; slash command only |
| `flow-next` | Take the next task of `docs/ROADMAP.md`: start it when it is ready, or show a summary and wait for confirmation; never commits or opens PRs |
| `flow-playbook-compare` | Read-only neutral playbook replacement candidates |
| `flow-playbook-sync` | Previewed project/playbook comparison; run by hand with `/flow-playbook-sync [--init | --reset] [--dry-run]` (`/flow-base` suggests it, `/flow-pr` never runs it) |
| `flow-pr` | Prepared and verified pull-request workflow; counts the handwritten lines of the branch (without lockfiles, generated files, tests or task records: the fichas of `odd/tasks/` and `docs/ROADMAP.md`; `.flow/size.json` adds patterns), warns past 450 and blocks past 600 with `size-exceeded` unless the person's `sizeException` in the intent adds a `## Tamaño` section and the `size-exception` label; requires the `/flow-check` evidence of the branch (renews it when stale), blocks with `checks-failed`, adds a `## Chequeos locales` section to the PR body («no cubierto» without `.flow/checks.json`) and, with `commitStatus: true` in the intent, publishes the `flow/local-checks` commit status; requires the `/flow-review` of the branch (prepares it again, so verdicts of unchanged items carry over), blocks with `review-missing` while an item has no verdict (in high risk also the full review; the person may lower it with `riskException` or raise it with `risk: "high"` in the intent) and adds a `## Revisión` section («no cubierto» without a review pack); blocks with `migration-rollback-missing` when a migration drops, renames or retypes data, or a contract (Zod field, route, export, OpenAPI) is removed or changed, without a `## Migración y rollback` section in the body |
| `flow-refactor` | Read-only code-smell detection on the changed lines, with a Flow Debt draft per finding; `flow-commit` runs the same rules and blocks on `debugger` and empty `catch` |
| `flow-request` | Single-target local contract-request preview and host-approved execution |
| `flow-ship` | Commit and publish the PR in one run: `flow-commit`, a Git check, then `flow-pr`; never merges |
| `flow-ui` | UI compliance audit: static rules from `.flow/ui.json`, the list of screens pending human review, and a visual review of the changed screens with the project's own Playwright and axe (`--run`), compared with the screenshots the person approved (`--approve`) |
| `ui-design-system` | Support resource used by `flow-ui`; not an end-user workflow |

## flow-next

`scripts/flow-next.mjs` does the mechanical part (gate, selection, dependencies, the checkable readiness conditions, pending screens and the move to `En curso` with `--start <ID>`) and answers in JSON; the agent keeps the judgment. It starts ONE task of the repo's own `docs/ROADMAP.md` and never delivers it: you run `/flow-commit` and `/flow-pr`. Typing `siguiente` in a repo that carries the Orquestación `registro` block is the same command.

`scripts/flow-states.mjs` computes, without writing anything, the states nobody writes in `docs/ROADMAP.md`: `En revisión` from `gh pr list` (an open pull request names the row ID in its title or branch), `Lista` from Git (an unmerged local branch, or the current one with changes, names it) and `En curso` from a local branch that names it without work, plus the next row free to take, which skips them all, in versioned JSON (`flow-states/v1`). Without an `origin` base branch or without `gh`, a row is `no cubierto` and `coverage.gaps` says why; it reads local refs and never fetches. With `--sala <dir>` it answers the queue of the room of `<dir>/sala.json` (`miembros[{nombre, ruta, prefijo}]`): every open task of every member on `origin/<base>` (with `docs/ROADMAP-historial.md`), grouped in waves (`olas`, one task per member and per wave, a task after the wave of each dependency, its own or another member's by prefix like `CORE-E09`, in-flight tasks first), the tasks that wait with their reasons (`esperan`: blocked, unresolved, waiting, cycle, or an unreadable member, which never hides the others) and `avisos` (`gh-failed`: `En revisión` not covered for that member). repo-panel runs it instead of computing the states and the queue itself.

`scripts/sala.mjs ronda [--dir <room folder>] [--json]` is the round of the room (FS70a): for every member of `sala.json` in the room folder (default: the current folder; a member may carry a `carril`, its lane), its live sessions in the Gentle Shell feed (`SALA_FEED_ROOTS`, or `~/.gentle-shell/agent` and `~/.pi/agent`) with any pending question, its branch, its `origin` base and whether its tree is clean, its open pull requests with their CI and its next row on `origin/<base>`. Texts from outside are redacted and cut to 200 characters; a member that cannot be read shows its `problemas` (`no-repo`, `no-status`, `no-roadmap`, `gh-failed`) and never hides the others. It only reads: no fetch, no writes. It prints text by default, one JSON line with `--json`; exit 2 on bad usage or a missing or invalid `sala.json`.

| Command | What it does |
| --- | --- |
| `/flow-next` | Take the first `Pendiente` row whose dependencies are `Completada` |
| `/flow-next <ID>` | Take that row |
| `/flow-next ?` | Only report which row is next and why |
| `/flow-next --confirm` | Always show the summary and wait for your confirmation |

Before anything it checks the gate of the `ciclo` block (base branch, clean tree, no stash, local base equal to the remote); if it fails it writes nothing and tells you what is missing, normally `/flow-base`. It then reads the row and its ficha, reusing the context the ficha recorded when the task was created (`## Qué es`, `## Decisiones` and `## Cuidados`, as the `panel:tareas` block asks): it never asks a recorded decision again, unless concrete evidence shows it no longer applies (then one yes/no question). The agent's `## Plan propuesto` and `## Abierto` (open items with their recommendation, asked when the task was created) feed the brief; `/flow-commit` refuses a new or modified `Pendiente` row whose ficha lacks them. It starts without asking when no blocking condition holds: it first shows a short brief (Task, Result, Cautions, Criteria) and keeps working without waiting for an answer. The blocking conditions are: the row does not say what it delivers, its ficha is missing, a product or design decision is open, it does not fit one reviewable PR (about 400 changed lines), it conflicts with `AGENTS.md`, running it has an irreversible effect outside the working tree (a migration or data change against a real database, publishing, deploying, a remote configuration, installing on the machine, or anything else that cannot be undone), or `--confirm`. A high-risk item alone (data, security, contracts others consume, concurrency, delivery or environment) does not ask: the task runs under reinforced verification, whether it started alone or after your `start_task`, and without a passing independent verdict its row stays `En curso`. Missing criteria are derived from the row and saved in the ficha without asking. When something blocks it shows a short summary (Task, Result, Decisions, Cautions, Detail) with a recommendation for each decision, asks one question per decision, and starts only after your explicit `start_task`. A row whose `Notas` start with «Migrada; sin verificar» is verified (evidence and your OK), never implemented directly.

## flow-ship

Its runtime `scripts/flow-ship.mjs` reads the Git state, says which stage comes next and verifies each stage (the commit with Git, the PR with `gh pr view`) in JSON; it runs no agent and writes nothing itself (the review prefilter stores its evidence in `.git/flow/`, as always). It chains the two verified transactions that already exist, `/flow-commit` and then `/flow-pr`, each through its own named agent (the agents of the manual step below must be installed). Running it is the confirmation: it asks nothing in between, except when `/flow-pr` blocks with `size-exceeded`, `regression-test-missing` or `dependency-unjustified`. Then it shows the gate, the data of the script and a motive already drafted from that data, and you choose to accept it, edit it or cancel; without your choice nothing is filled and nothing is published. `/flow-pr` asks the same way. Risk and screen reviews still need your own words. It stops at the pull request: you review it, wait for a green CI, merge it yourself and then run `/flow-base`.

| Command | What it does |
| --- | --- |
| `/flow-ship` | Commit the working tree, check it with Git, then publish the PR |
| `/flow-ship --unstage` | The same, clearing the index first (the option of `/flow-commit`) |

It reads the state of Git, so it can be run again after a failure: a dirty tree commits and publishes, a clean branch only publishes, and a clean default branch has nothing to ship. If a stage fails it shows the blocker, names the command that continues (`/flow-commit` or `/flow-pr`) and never retries on its own. It never merges, never runs `/flow-base` and never waits for the CI.

## flow-adopt

`scripts/flow-adopt.mjs --check [--profile panel,sala,piloto]` tells whether the repository it runs in is «en condiciones» for this flow, reading its working tree and writing nothing. It answers in JSON (`schema: "flow-adopt/v1"`), one entry per check with its `profile`, `level` (`required` or `recommended`), `status` (`pass`, `fail` or `outdated`), `detail` and `remedy`, plus `ready` (every required check passes). Exit code 0 means ready, 1 not ready, 2 an error; an unknown, repeated or `--profile=`-joined argument and a file that is not valid UTF-8 are errors, never silently ignored. `base` is always checked: `AGENTS.md` and the blocks of the profile in `templates/agents/profiles.json`, the base branch on `origin`, `docs/ROADMAP.md` (its three header lines in order and a task table with unique IDs and one-word states), and a ficha with its five sections for every open row; since FS68d it also requires no `|` inside a cell (`roadmap-cells`) and no dependency cycle between rows (`roadmap-dependency-cycle`), as `verificar-adopcion.sh` did, and warns about unfilled marks like `<ID>` (`roadmap-placeholders`), table lines outside the task table (`roadmap-loose-rows`), a roadmap that differs from or is missing on `origin` (`roadmap-published`) and the old `orquestacion:bloque` marker (`old-marker`). A missing `pre-commit` hook in `.git/hooks/` is only a recommended warning, and so are `obsolete-instructions` (files that give agents other instructions, such as `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.cursor/rules`, `.windsurfrules`, `ai-instructions.md`, `.github/copilot-instructions.md` and the GitHub pull request template) and `leftover-sections` (headings of `AGENTS.md` outside the blocks that a block already says, such as `Tamaño` or `Puerta…`); the adoption only names them and never deletes them. `panel` adds `panel:estado`, `.panel/` ignored by Git and the padrón line of `docs/ORQUESTACION.md`; `sala` the `SALA` region of `orquestacion:ciclo`; `piloto` the `panel:piloto` block. repo-panel shows this JSON instead of computing it.

`--plan [--profile ...]` shows, without writing, what the adoption would do: the profile's blocks that are missing or outdated (`offer`) and the hook (`hook.status`: `missing` when it can install one, `present` when the repo already has a `pre-commit` hook, which is never replaced, and `unavailable` without a base branch on `origin` or with `core.hooksPath` set). It also lists `obsolete` and `leftovers`, and with `--profile panel` the padrón (`padron.status`: `missing`, `outdated`, `present` or `newer`; `null` without that profile). `--apply [--profile ...] [--block a,b] [--hook] [--padron]` writes only that: it appends missing blocks and replaces outdated ones between their markers, keeping every other line of `AGENTS.md`, and creates `.git/hooks/pre-commit` from `templates/hooks/pre-commit`, which rejects `git commit` on the base branch it found on `origin` and lets commits on a task branch (like `/flow-commit`'s) pass. Like any client-side hook, `git commit --no-verify` skips it and a fresh clone does not have it until the adoption runs there. A block that is not offered or a hook that cannot be installed is an error before anything is written. `--padron` needs `--profile panel` and a padrón that is `missing` or `outdated` (a `newer` one is never lowered): it creates `docs/ORQUESTACION.md` with the adoption date, the profiles and the line `- **Padrón del panel:** <version>`, or changes only the version of that line, or appends it, keeping every other line. `--plan` also lists the old task sources in `tasks` (`roadmap`: `missing` or `present`; `sources`, each with `migratedBy`: `script` for an OpenSpec change with unchecked steps, `agent` for `planning/`, `ROADMAP.md`, `TODO.md`, `TASKS.md` or `BACKLOG.md` at the root, which the agent migrates by hand, `nothing-pending`, `already-in-roadmap`, `invalid-id` for a change name that cannot be a task ID even with the `OS-` prefix, or `duplicate-id` for changes that would share an ID (or one named `U0` in a new roadmap), all left to the agent; and `migrate`, the rows the script would add). `--tasks` creates `docs/ROADMAP.md` (its header, the table and the row `U0`) when it is missing and adds one `Pendiente` row per OpenSpec change with unchecked steps, ID the change name, `Notas` starting with «Migrada; sin verificar si ya se implementó (N de M pasos sin marcar)», and a new ficha `odd/tasks/<ID>.md` with the unchecked steps as its proposed plan; it never writes `En curso`, never invents dependencies, never deletes or edits the old files, and refuses before any write when a ficha already exists or when `docs/` or `odd/tasks/` is a link that leads outside the repository. The `/flow-adopt` command of the Pi extension asks for each block, for the hook, for the padrón and for the task migration, names the sources left to the agent, and passes only the confirmed ones.

## flow-learn

Instruction-driven, and it never runs unless you call `/flow-learn`. Its only script, `scripts/flow-learn-path.mjs`, checks each slug and resolves every write target to a canonical path inside the configured vault, rejecting `..`, absolute paths, drive letters, reserved device names, non-Markdown targets and links that leave the vault. It keeps a single study queue in your Obsidian vault, teaches a topic in a short lesson, and saves distilled notes and glossary terms.

| Command | What it does |
| --- | --- |
| `/flow-learn keycloak, auth` | Add topics to the study queue |
| `/flow-learn -l [n]` | List pending topics, pick one and study it |
| `/flow-learn -n topic` | Study a topic now, without queueing it first |
| `/flow-learn -s [topic]` | Save what was studied as notes (split by topic and category) |
| `/flow-learn -g [terms]` | Add technical terms to the glossary |
| `/flow-learn -d n\|topic` | Remove a queue line (with confirmation) |
| `/flow-learn -f text` | Search notes, glossary and queue |
| `/flow-learn -u topic` | Update an existing note with what changed |
| `/flow-learn -r [topic]` | Quiz yourself on a note |
| `/flow-learn -p topic` | Draft a LinkedIn post, blog article or video script from a note |
| `/flow-learn -h` | Show help |

Config lives in `~/.config/flow-skills/learn.json` (no environment variable); the first run asks for the vault path and writes it after you confirm:

```json
{"vault": "<absolute path>", "language": "es"}
```

Vault layout:

```
_pendientes.md          single queue ([ ] pending, [~] studied, not saved)
_index.md               category table
<Category>/<slug>.md    notes, with a per-category _index.md
Glosario/<Category>.md  glossary, one file per category
```

## Requirements

- Node.js 18+ (ESM, zero external dependencies)
- Pi or Gentle Shell
