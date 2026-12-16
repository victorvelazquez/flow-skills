---
name: flow-ui
description: UI design compliance audit for frontend changes. Validates screens, components, states, accessibility, responsiveness, and alignment with the project UI guide without duplicating flow-check or flow-refactor. Trigger: /flow-ui command.
trigger: /flow-ui command
license: Apache-2.0
metadata:
  author: Victor Velazquez
  version: "1.0"
---

# flow-ui

Trigger: user runs `/flow-ui`

## Human-friendly invocation

Prefer this interpretation order for normal usage:

1. `/flow-ui` → review the current working tree UI scope
2. `/flow-ui @some/path` → treat `@...` as an exact path and resolve it like `--scope`
3. `/flow-ui clients` or `/flow-ui pantalla de clientes` → treat free text as a semantic module query and resolve it like `--module`
4. If the user explicitly writes `--scope` or `--module`, respect those flags exactly

This means users do NOT need to write `--auto` for normal usage, and they do NOT need to write `--module` unless they want the technical form explicitly.

## Purpose

This skill is the FINAL UI gate before commit for frontend/interface work.

It validates:

- alignment with `docs/ui-guide.md` when present
- alignment with `docs/ui-review-checklist.md` when present
- baseline UI rules when project UI docs do not exist yet
- consistency of screens, components, states, interaction patterns, accessibility, and responsive behavior

It does NOT replace:

- `/flow-refactor` for line-level code smells (debug output, empty catch, commented code, magic numbers, long functions, deep nesting, large files, duplicated blocks, TODOs without a task); it does not detect SRP or design-system drift. `/flow-ui` detects design-system drift itself, with the static rules of `.flow/ui.json`
- `/flow-check` for lint, typecheck, tests, correctness, security, performance, and general maintainability

## Non-overlap contract

### NEVER do work that belongs to `/flow-check`

Do NOT:

- run lint
- run tests
- run typecheck
- claim technical build health
- audit backend correctness/security/performance

### NEVER do work that belongs to `/flow-refactor`

Do NOT:

- perform generic smell hunting
- focus on hook extraction or SRP unless it directly breaks a UI pattern
- produce broad maintainability review unrelated to interface behavior or consistency

If such issues are detected, mention them briefly and route them to the proper command.

## Script path

Resolve `$SCRIPT` from the package-relative runtime resource `../../scripts/flow-ui.mjs`, relative to this `SKILL.md`.

## Default behavior

This skill is hybrid.

- The script is the source of truth for scope detection, frontend detection, and UI-doc resolution
- The agent performs the final design/compliance judgment
- Happy path: `--auto`
- Safe preview: `--auto --dry-run`

## Primary commands

### Full automated context

```bash
node "$SCRIPT" --auto
```

### Safe preview

```bash
node "$SCRIPT" --auto --dry-run
```

### Optional scoping

```bash
node "$SCRIPT" --auto --scope apps/frontend/src/features/clients
node "$SCRIPT" --auto --scope apps/frontend/src/features/clients/ClientForm.tsx
node "$SCRIPT" --auto --scope apps/frontend/src/features/clients,apps/frontend/src/components
node "$SCRIPT" --auto --module "clients"
node "$SCRIPT" --auto --module "pantalla de clientes"
node "$SCRIPT" --auto --since main
node "$SCRIPT" --auto --staged
node "$SCRIPT" --auto --working-tree
```

`--scope` can target a directory, a single file, or a comma-separated list of paths. Use it when you want to review specific screens or components even if they are not currently changed in git.

`--module` can target a human description of a module, screen, or component group. Use it when you know the business name but not the exact file path.

## Per-repo configuration: `.flow/ui.json`

Three layers: the generic catalog lives here, the configuration in each repo, and the standard ("vara") of each project is a markdown path in the configuration. Without a standard, use the generic one of `ui-design-system`. Nothing project-specific lives in flow-skills.

```json
{
  "tokens": ["src/styles/tokens.css"],
  "icons": "lucide-react",
  "i18n": "src/locales",
  "pendingScreens": "docs/PANTALLAS-PENDIENTES.md",
  "guide": "docs/ui-guide.md",
  "baseUrl": "http://localhost:5173",
  "screens": [{ "file": "src/pages/Ventas.tsx", "path": "/ventas" }, { "file": "src/pages/clientes/*.tsx", "path": "/clientes" }],
  "viewports": [{ "name": "mobile", "width": 375, "height": 812 }, { "name": "desktop", "width": 1280, "height": 800 }],
  "themes": ["light", "dark"]
}
```

When `--auto` reports `uiConfig.present: false`, offer to create it:

1. Run `node "$SCRIPT" --init`. It proposes the configuration from what the repo shows (token files, the icon library in `package.json`, a `locales`/`i18n` folder, `docs/ui-guide.md`) and writes nothing.
2. Show the proposal to the person and ask once. Only on their explicit confirmation run `node "$SCRIPT" --init --confirm`, which writes it. It never overwrites an existing `.flow/ui.json`; to change it, the person edits it.

Every key is optional; a missing key turns its rule off. `guide` replaces `docs/ui-guide.md` as the project-mode guide.

## Static rules

With `.flow/ui.json`, `--auto` returns `findings` (`rule`, `file`, `line`, `message`), only on the lines the change added (against `HEAD`, or the merge base with `--since`; untracked files count whole). They are warnings: report each one with `file:line` in `Diferencias detectadas`; never invent others.

| Rule | On when | Reports |
| --- | --- | --- |
| `ui-raw-color` | `tokens` lists files | a hex color, `rgb()`/`hsl()` not built on `var(--...)`, or a Tailwind arbitrary color, outside the token files |
| `ui-foreign-icon` | `icons` names a library | an import from another known icon library |
| `ui-hardcoded-text` | `i18n` names the language files | literal text between tags, or a literal `placeholder`, `title`, `aria-label` or `alt`, in markup files |

## Screens pending human review

With `.flow/ui.json` and without `--dry-run`, `--auto` adds each changed screen once to the file `pendingScreens` names (`docs/PANTALLAS-PENDIENTES.md` by default) and returns `pendingScreens` (`path`, `added`). Whoever reviews a screen removes its line. Tell the person which screens were added.

## Visual review: `--run`

`node "$SCRIPT" --run [--since <ref>] [--unit <ID>]` opens every changed screen that has a route in `screens` (`file` may be a glob, `*` within one folder, `**` across folders) at `baseUrl + path`, in every `viewports` size (default mobile 375x812 and desktop 1280x800) and every `themes` value (`light`, `dark`; default `light`), with the project's own Playwright (`playwright` or `@playwright/test`) and `@axe-core/playwright` (ADR 0003). It saves one screenshot per screen, size and theme in `capturas/<unit>/` (default unit: the branch) and adds `capturas/` to `.git/info/exclude`, so the screenshots never reach a commit. It writes nothing else; the pending list stays with `--auto`.

It returns `visual` (`status`, `reason`, `message`, `captures`, `findings`, `unmapped`, `comparison`). `findings` are warnings with `rule`, `file`, `route`, `viewport`, `theme` and `message`: `ui-axe` (an axe WCAG AA violation), `ui-overflow` (the page scrolls horizontally) and `ui-touch-target` (an interactive element under 24x24 px, WCAG 2.5.8; inline links in text are exempt). A changed screen without a route is listed in `unmapped`: sin ruta, no cubierta.

Each screenshot is compared with its approved one, `capturas/aprobadas/<route>-<size>-<theme>.png` (ADR 0004), in plain Node with no dependency: a pixel counts as changed when a channel moves more than 16 of 255, and the screenshot differs when more than 0.1% of its pixels changed or its size changed. `comparison` lists the screenshots by outcome: `same`, `changed` and `noReference` (no approved screenshot, or one that could not be read: never a pass). A difference is a warning: `ui-visual-change` on a screen the branch changed, and `ui-visual-unrequested` on a screen it did not touch, the change nobody asked for. To catch those, `--run` also opens every screen of `screens` the branch did not touch that has an approved screenshot, only in its approved sizes and themes, and only compares it (no axe, overflow or touch-target findings). `ui-visual-uncompared` says an approved screenshot could not be read.

`node "$SCRIPT" --approve [--unit <ID>]` is the person's explicit approval: it copies every screenshot of `capturas/<unit>/` to `capturas/aprobadas/`, replacing the previous reference, and returns `approved`. Run it only when the person says the screenshots are what they asked for; never approve on your own. Without screenshots it fails and says to run `--run` first. The unit cannot be named `aprobadas`, in any letter case.

`status` is `UNCOVERED`, never a pass, with `reason` `no-config`, `no-screens`, `no-base-url`, `no-routes`, `playwright-missing`, `playwright-broken` (installed but failed to load), `browser-unavailable` or `server-unreachable`; relay its `message`, which says what to do (install or reinstall Playwright and axe in the project, run `npx playwright install chromium`, or start the dev server: flow-skills never starts it). An invalid `baseUrl`, `screens`, `viewports` or `themes` fails with the key named.

## Validation modes

### 1. Project mode

Use when `docs/ui-guide.md` exists.

Source of truth:

1. `docs/ui-guide.md`
2. `docs/ui-review-checklist.md` if present
3. baseline fallback only as secondary support

This is the strictest mode.

### 2. Baseline mode

Use when `docs/ui-guide.md` does not exist.

Validate only against:

- the base rules of `../ui-design-system/SKILL.md` and the baseline rules of this skill
- project-visible internal consistency
- `docs/ui-review-checklist.md` if it exists without a guide

You MUST explicitly say that this is a baseline/global validation and not a project-specific UI authority.

### 3. Bootstrap mode

Use when:

- no `docs/ui-guide.md` exists
- frontend UI work is significant enough that the project should define one

In addition to baseline validation, recommend creating `docs/ui-guide.md` and identify patterns that could become canonical.

## What to read

Read only files relevant to UI scope:

- changed `.tsx`, `.jsx`, `.css`, `.scss`
- changed feature/page/screen files
- shared components touched by those changes
- `docs/ui-guide.md` if present
- `docs/ui-review-checklist.md` if present

Avoid broad repo exploration outside UI scope.

## What to validate

The base rules live in `../ui-design-system/SKILL.md` (resolved relative to this `SKILL.md`): the loading, empty, error and success states, accessibility (keyboard, focus, semantics, labels, contrast, color-only meaning, dynamic content), responsive behavior and design tokens. Read it and validate against it; the checks below only add what it does not cover.

### Layout and hierarchy

- page structure is clear
- spacing is consistent
- primary and secondary actions are visually distinct
- sections are grouped coherently

### Canonical component usage

- shared components are reused where appropriate
- no unnecessary new variant is introduced
- existing UI patterns are respected

### Required states

Besides the states of `ui-design-system`, check whether these exist where applicable:

- disabled
- restricted/no-permission

### Forms

- clear validation
- logical grouping
- no placeholder-as-label misuse

### Data display

- table/list hierarchy is clear
- row actions are predictable
- empty/search/filter behavior is consistent

### Consistency with guide

- the implementation matches the project guide if present
- deviations are identified one by one, not generalized

## Baseline rules fallback

Use these, together with the base rules of `ui-design-system`, only when project rules are missing or incomplete:

- one clear primary action per view
- consistent spacing and hierarchy
- avoid arbitrary visual variants
- shared components before custom duplicates
- destructive actions must be explicit
- long flows should not be hidden inside modals without strong reason

## Classification of findings

Every finding must be classified as exactly one of:

- `fix-to-template`
- `documented-exception`
- `guide-update-candidate`

### Meaning

- `fix-to-template`: implementation should be corrected to match the guide/pattern
- `documented-exception`: deviation may stay, but must be explicitly documented
- `guide-update-candidate`: the new pattern looks valid and reusable, and the guide may need a targeted update

Do NOT recommend updating the full guide because of one isolated difference.

## Required output format

```md
## Estado general

- PASS / WARN / FAIL
- Modo usado: project / baseline / bootstrap
- Qué significa en una oración

## Qué está alineado

- Lista breve de aciertos reales

## Diferencias detectadas

| # | Elemento | Archivo | Tipo | Impacto | Clasificación | Acción sugerida |
|---|----------|---------|------|---------|----------------|-----------------|

## Excepciones candidatas

- Solo las que realmente tienen sentido conservar

## Candidatos a actualizar la guía

- Solo patrones nuevos válidos y reutilizables
- Uno por uno

## Veredicto

- ¿Listo para commit? Sí / No
- Próximo paso concreto
```

## Interpretation rules

- If no project guide exists, say so explicitly
- If `docsOnly: true`, explicitly say this was a documentation-only validation and that no screen/component implementation files were reviewed
- If the implementation is acceptable but not yet governed by project UI docs, say that clearly
- Distinguish blockers from follow-up improvements
- Do not invent visual problems that are not present in code/context
- If uncertain, mark as uncertain
- If there are no meaningful UI issues, explicitly say so

## Recommended execution order

For UI work, recommend this sequence before commit:

1. `/flow-refactor`
2. `/flow-check`
3. `/flow-ui`

`/flow-ui` is the final interface-alignment gate.

## Anti-patterns

- Do NOT duplicate `flow-check`
- Do NOT duplicate `flow-refactor`
- Do NOT claim strict project misalignment without a project guide
- Do NOT propose broad guide rewrites from one local exception
- Do NOT mix minor polish issues with blocking UI failures
