# FS68a — Chequeo «en condiciones» por perfil

Fila FS68a de `docs/ROADMAP.md`, parte 1 de 3 de FS68. El contexto completo, las decisiones del 15-dic y el plan de las tres partes están en `odd/tasks/FS68.md`. Esta ficha existe para que FS68a tenga solo sus criterios: la compuerta de `/flow-pr` lee la ficha propia de la fila antes que la compartida.

## Qué es

`scripts/flow-adopt.mjs --check [--profile panel,sala,piloto]` dice, sin escribir nada, si un repo está «en condiciones» por perfil, en JSON versionado (`flow-adopt/v1`), con qué falta y cómo arreglarlo, y avisa si falta el hook `pre-commit`. repo-panel lo va a mostrar en lugar de calcularlo con `checks.js`.

## Decisiones

- 16-dic — FS68 se parte en tres filas por tamaño; FS68a cubre C3 y C4 de `odd/tasks/FS68.md` y el aviso del hook de C6.
- 16-dic — FS68a tiene su propia ficha con solo esos criterios, para que la compuerta `criteria-unverified` de `/flow-pr` no le pida los de FS68b y FS68c.

## Cuidados

- La salida del chequeo es un contrato JSON versionado (campo `schema`) que repo-panel consume.

## Plan propuesto

Ninguno: la tarea ya está hecha (ver `## Cierre`).

## Abierto

- nada

## Criterios

- C3 — El chequeo «en condiciones» responde por perfil en JSON con `schema` versionado y dice qué falta (evidencia: prueba)
- C4 — Un repo que cumple el perfil `base` sale «en condiciones» sin exigir `panel`, `sala` ni `piloto` (evidencia: prueba)
- C6 — Parte FS68a: el chequeo avisa si falta el hook `pre-commit`, sin que eso frene `ready`; instalarlo, no tocar uno existente y rechazar commits en la rama base quedan en FS68b (evidencia: prueba)

## Cierre

- 16-dic — Hecha: `scripts/flow-adopt.mjs --check`, con `test/flow-adopt-check.test.mjs` como evidencia de C3, C4 y C6. Verificación independiente PASS.
