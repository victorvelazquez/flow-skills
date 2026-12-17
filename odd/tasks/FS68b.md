# FS68b — `/flow-adopt` muestra y aplica la adopción

Fila FS68b de `docs/ROADMAP.md`, parte 2 de 3 de FS68. El contexto completo, las decisiones del 15-dic y el plan de las tres partes están en `odd/tasks/FS68.md`. Esta ficha existe para que FS68b tenga solo sus criterios: la compuerta de `/flow-pr` lee la ficha propia de la fila antes que la compartida.

## Qué es

`/flow-adopt` pone un repo en condiciones para el flujo: muestra qué haría (los bloques de `AGENTS.md` del perfil que faltan o están viejos, y el hook `pre-commit` que rechaza commits en la rama base) y aplica solo lo que la persona confirma, sin borrar reglas, archivos ni un hook existente.

## Decisiones

- 16-dic — FS68 se parte en tres filas por tamaño; FS68b cubre C1, C2 y C6 de `odd/tasks/FS68.md`, limitados a los bloques y al hook (la migración de tareas, los archivos obsoletos y el padrón quedan en FS68c).
- 16-dic — FS68b tiene su propia ficha con solo esos criterios, como FS68a.

## Cuidados

- Escribe `AGENTS.md` y `.git/hooks/pre-commit` de otros repos: pide confirmación antes de escribir y nunca borra reglas ni pisa un hook existente.
- El hook nunca debe frenar a `/flow-commit`, que commitea en la rama de la tarea; sí frena un `git commit` en la rama base.

## Plan propuesto

Propuesto por el agente el 16-dic: `scripts/flow-adopt.mjs` suma `--plan` (solo informa) y `--apply [--block a,b] [--hook]` (escribe lo confirmado, reusando `applyBlocks` de `scripts/lib/agents-blocks.mjs`); la plantilla del hook vive en `templates/hooks/pre-commit` con la rama base de `origin`; la extensión de Pi registra `/flow-adopt`, que pregunta por cada bloque y por el hook.

## Abierto

- nada

## Criterios

- C1 — `/flow-adopt` informa qué haría en el repo (bloques del perfil y hook) sin escribir nada hasta la confirmación (evidencia: prueba)
- C2 — Con la confirmación escribe solo los bloques confirmados en `AGENTS.md` sin borrar reglas, y después `--check` da `ready` (evidencia: prueba)
- C6 — Instala el hook `pre-commit` cuando no hay uno, no toca un hook existente y avisa; con el hook, un commit en la rama base se rechaza y uno en la rama de la tarea pasa (evidencia: prueba)

## Cierre

- 16-dic — Hecha: `scripts/flow-adopt.mjs --plan` y `--apply`, `templates/hooks/pre-commit` y el comando `/flow-adopt`. Evidencia: C1 y C2 en `test/flow-adopt-apply.test.mjs` (el plan no escribe; solo los bloques confirmados, las reglas propias intactas y `--check` en `ready`); C6 en el mismo archivo (hook instalado, uno existente —archivo o carpeta— intacto, `core.hooksPath` y sin rama base no lo instalan, commit en la rama base rechazado y en la de la tarea aceptado); el comando, en `test/flow-commands-extension.test.mjs`. Verificación independiente PASS. Queda sin probar una corrida real en una sesión de Pi sobre otro repo, y un hook que sea un enlace simbólico (el código lo trata como existente; esta máquina no deja crear enlaces).
