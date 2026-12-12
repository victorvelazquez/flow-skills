# ADR 0003 — Visual screen review with the project's own Playwright

- Status: accepted
- Date: 2026-12-11
- Roadmap row: FS32b

## Context

FS32b makes `/flow-ui` open every changed screen in a real browser (sizes and themes from `.flow/ui.json`, axe with WCAG AA, horizontal overflow, touch targets) and makes `/flow-pr` run it when the diff touches screens. flow-skills has no dependencies, every gate must stay deterministic and must never report PASS for something it did not run (FS36), and `/flow-pr` requires a clean working tree.

## Decision

- Playwright (`playwright` or `@playwright/test`) and `@axe-core/playwright` come from the reviewed project's `node_modules`, never from flow-skills. When they are missing, the browser cannot start, `baseUrl` is not declared or the server does not answer, the review is reported as uncovered with its reason and never blocks by itself.
- `.flow/ui.json` declares the routes: `baseUrl` and `screens` (`{ "file", "path" }`, `file` may be a glob). A changed screen without a route is listed as uncovered. The person starts the dev server; flow-skills never starts or stops processes.
- Screenshots go to `capturas/<unit>/`, and `capturas/` is added to `.git/info/exclude`, so they stay local and the tree stays clean.
- `/flow-pr` runs `flow-ui.mjs --run` as a subprocess. Without a pilot it blocks with `ui-review-pending` until the person sets `uiReviewed: true` in the intent; with `uiPilot: "auto-nowait"` it publishes and lists the screens as pending in `## Pantallas`. Findings are warnings and never block.

## Alternatives

- Playwright as a dependency of flow-skills: heavy browser downloads in every repo and a version that drifts from the project's; rejected.
- Mapping files to routes by framework conventions: fragile across routers; rejected for an explicit list.
- Starting the dev server from flow-skills: process, port and shutdown handling (concurrency risk); left for a future row if needed.
- Committing the screenshots: weight in the repo and in the PR size; rejected.
- The pilot in `.flow/ui.json` or an environment variable: it would apply even when the person is present, or be invisible in the intent; rejected.

## Consequences

- A project without Playwright, routes or a running server gets an explicit "uncovered" review instead of a false pass.
- Reversing the decision on the dependency would mean adding Playwright to flow-skills and changing the loader in `scripts/lib/ui-visual.mjs`; reversing the review wait means changing the `ui-review-pending` gate in `scripts/lib/flow-pr-ui.mjs`.
