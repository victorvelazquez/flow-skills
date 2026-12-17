# FS69b — Cola en olas en flow-skills

**Estado:** cerrada el 17-dic. `scripts/lib/sala-cola.mjs`, `--sala <dir>` en `scripts/flow-states.mjs`, `En curso` desde una rama local en `scripts/lib/roadmap-states.mjs`; pruebas en `test/flow-states-cola.test.mjs` y `test/flow-states-script.test.mjs`; verificación independiente PASS.

Fila FS69b de `docs/ROADMAP.md`, parte 2 de 2 de FS69. El contexto completo y las decisiones del 15-dic y del 17-dic están en `odd/tasks/FS69.md`.

## Qué es

repo-panel arma hoy la cola de trabajo de los repos de una sala (`/api/room/cola`): en cada ola, cada miembro aporta su próxima tarea lista, y una tarea espera mientras una dependencia suya, propia o de otro miembro por prefijo (por ejemplo `CORE-E09`), no esté `Completada` en la rama base remota. La tarea pasa ese cálculo al script de estados de FS69a, en JSON versionado, para que funcione sin repo-panel.

## Decisiones

- 17-dic — Los miembros salen de `sala.json`, que el script recibe con `--sala <dir>`, con el mismo formato que repo-panel (`miembros[{nombre, ruta, prefijo}]`).
- 17-dic — Una sola regla de `En revisión`, la de FS69a, que en la cola también acepta `PREFIJO-ID`.
- 17-dic — El script también calcula `En curso` desde una rama local sin trabajo, como repo-panel (`lib.js:390-391`), y `next` la saltea.

## Cuidados

- Sin red o sin `gh`, el estado queda «no cubierto»: nunca inventa un estado.
- La salida es un contrato JSON versionado (campo `schema`) que repo-panel consume (riesgo alto, ítem 3): verificación independiente.
- Un miembro ilegible no oculta a los demás: queda informado como ilegible.

## Plan propuesto

Propuesto por el agente el 17-dic con lo que vio en repo-panel; no es una decisión de la persona.

- Portar `loadSala` (`repo-panel/server/ronda.js`) y `buildCola`, `findDep` y `readMember` (`repo-panel/server/cola.js`), sin la caché ni el HTTP.
- Leer el roadmap de cada miembro desde `origin/<base>` con `git show`, como hoy, y reusar `matchesUnitId` de `scripts/lib/roadmap-states.mjs`.
- Probar con las situaciones de `repo-panel/test/rp256a-cola.test.js`.

## Abierto

nada (la pregunta de `En curso` se decidió el 17-dic: ver `## Decisiones`).

## Criterios

- C2 — La cola sale en olas por dependencias entre miembros con prefijos, como `CORE-E09` (evidencia: prueba)
- C3 — Una rama local sin trabajo que nombra una fila `Pendiente` la calcula `En curso`, y `next` la saltea (evidencia: prueba)
