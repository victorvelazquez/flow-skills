# ADR 0004 — Visual comparison against the person's approved screenshots

- Status: accepted
- Date: 2026-12-12
- Roadmap row: FS32c

## Context

FS32b (ADR 0003) makes `/flow-ui --run` take one screenshot per changed screen, size and theme in `capturas/<unit>/`, ignored by Git. FS32c must compare the new screenshots with approved ones and mark the visual changes nobody asked for. flow-skills has no dependencies, every gate must stay deterministic, never report PASS for something it did not compare, and `/flow-pr` requires a clean working tree.

## Decision

- The approved screenshots live in `capturas/aprobadas/`, with the same file names as the unit's screenshots, local and covered by the same `.git/info/exclude` entry. Only the person approves: `/flow-ui --approve [--unit <ID>]` copies the unit's screenshots there. Nothing approves automatically. The unit cannot be named `aprobadas`, in any letter case.
- The comparison reads PNG with `node:zlib` alone (8-bit RGB or RGBA without interlacing, what browsers write) and compares pixel by pixel: a pixel changed when one channel moves more than 16 of 255; a screenshot differs when more than 0.1% of its pixels changed, or when its size changed.
- Every difference is marked: `ui-visual-change` on a screen the branch changed, and `ui-visual-unrequested` on a screen the branch did not touch. To see the second kind, `--run` also opens the untouched screens of `screens` that have an approved screenshot, only in their approved sizes and themes, and only compares them.
- A screenshot without an approved one, or with one that cannot be read, is `noReference`, never the same.
- Differences are warnings and never block. `/flow-pr` shows them with the other findings in `## Pantallas`, plus one line with the counts (iguales, con cambios, sin referencia).

## Alternatives

- Committing the approved screenshots so the whole team shares them: weight in the repo and in the PR size, already rejected by ADR 0003; left for a future row if the team needs it.
- `pixelmatch` and `pngjs`: better antialiasing detection, but a dependency of flow-skills (installer risk); rejected while the fixed tolerance is enough.
- Approving automatically when the PR merges: a change could be approved without anybody looking at it; rejected.
- Blocking `/flow-pr` on a visual change: `/flow-pr` already waits with `ui-review-pending` until the person looks at the screens; a second block would change its contract for no new safety; rejected.

## Consequences

- Each machine keeps its own reference; a fresh clone compares nothing until the person approves once (`noReference`, never a pass).
- Untouched screens with approved screenshots are opened on every `--run`, so the run takes longer as the approved set grows.
- Changing the tolerance means editing `CHANNEL_TOLERANCE` and `MAX_CHANGED_SHARE` in `scripts/lib/ui-compare.mjs`; moving to a library means replacing `decodePng` and `comparePngs` there.
