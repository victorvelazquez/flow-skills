# FS69a — Estados calculados en flow-skills

Fila FS69a de `docs/ROADMAP.md`, parte 1 de 2 de FS69. El contexto completo y las decisiones del 15-dic y del 17-dic están en `odd/tasks/FS69.md`. Esta ficha existe para que FS69a tenga solo sus criterios: la compuerta de `/flow-pr` lee la ficha propia de la fila antes que la compartida.

## Qué es

Los estados `Lista` y `En revisión` no se escriben en el roadmap: se calculan desde Git y el alojamiento. Hoy los calcula repo-panel. `scripts/flow-states.mjs` los calcula sin escribir nada, en JSON versionado (`flow-states/v1`), junto con la siguiente fila libre, y `/flow-avance` los usa. repo-panel va a correr este script en lugar de calcularlos.

## Decisiones

- 17-dic — FS69 se parte en dos por tamaño; FS69a cubre C1, C3 y C4 de `odd/tasks/FS69.md`.
- 17-dic — Una sola regla de `En revisión`: el ID como palabra suelta en el título o la rama de un PR abierto.

## Cuidados

- Sin red o sin `gh`, el estado queda «no cubierto»: nunca inventa un estado.
- La salida es un contrato JSON versionado (campo `schema`) que repo-panel consume (riesgo alto, ítem 3): verificación independiente.

## Plan propuesto

Ninguno: la tarea ya está hecha (ver `## Cierre`).

## Abierto

- nada

## Criterios

- C1 — El script devuelve JSON con `schema` versionado, los estados calculados `Lista` y `En revisión` y qué sigue (evidencia: prueba)
- C3 — Sin red o sin `gh`, el estado queda «no cubierto» y nunca se inventa (evidencia: prueba)
- C4 — `/flow-avance` usa el script para los estados y qué sigue (evidencia: prueba)

## Cierre

- 17-dic — Hecha: `scripts/flow-states.mjs` y `scripts/lib/roadmap-states.mjs`, con `test/flow-states-script.test.mjs` como evidencia de C1, C3 y C4; `npm test` 952 pass, 0 fail (2 skipped). Verificación independiente PASS (C1, C3 y C4), con avisos para FS69b: repo-panel también calcula `En curso` desde una rama local sin trabajo, y sin cobertura `next` no descarta filas con rama.
