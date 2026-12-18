# FS70b — Bitácora de la sala en `.sala/`

Fila FS70b de `docs/ROADMAP.md`, parte 2 de 4 de FS70. El contexto completo, las decisiones del 15-dic y el plan de la mudanza están en `odd/tasks/FS70.md`.

## Qué es

La bitácora es la historia de la sala: los eventos, las sesiones registradas, la presencia y lo pendiente de leer. Hoy la escribe `repo-panel/scripts/sala-bitacora.js` junto al `config.json` del panel. Esta tarea la trae a flow-skills como `scripts/sala-bitacora.mjs` y la guarda en `<sala>/.sala/`, ignorada por Git. Además suma un comando que une las dos historias que hoy tiene upen-ceo.

## Decisiones

- 15-dic — La historia y el estado local de una sala viven en `<sala>/.sala/` (`reportes/` para la historia, `estado/` para sesiones, tope de órdenes, pausa y despertares), ignorada por Git vía `.git/info/exclude`.
- 17-dic — FS70 se parte en cuatro filas por tamaño; FS70b cubre la bitácora y la migración de historias.

## Cuidados

- La bitácora tiene decisiones privadas: nunca se commitea ni sale del repo de la sala; al estar ignorada no tiene respaldo en el remoto.
- `.sala/` se agrega a `.git/info/exclude` antes de escribir, para no ensuciar el árbol (trabaría la puerta y `/flow-commit`).
- La migración une `upen-ceo/estrategia/.estado/reportes/` y `repo-panel/bitacora/upen/reportes/` sin perder ni duplicar eventos (el 9-dic está en las dos), corre en seco por defecto y no borra los originales hasta que la persona lo confirme.
- El formato de los eventos del latido (`{tipo:'estado', origen:'latido', carril:'todos'}`) y del resumen horario (`{tipo:'resumen', origen:'latido'}`) es el contrato que el panel sigue escribiendo.

## Plan propuesto

Propuesto por el agente el 17-dic; no es una decisión de la persona.

- Portar `server/bitacora.js` y `scripts/sala-bitacora.js` a `scripts/lib/sala-bitacora.mjs` y `scripts/sala-bitacora.mjs`, con el selector `--dir <sala>` (sin `--sala`, que lee el `config.json` del panel).
- Un subcomando `migrar` que lee las carpetas de origen, une por fecha y contenido y solo escribe con `--apply`.
- Pruebas portadas de `rp287c` y `rp285`.

## Abierto

- nada

## Criterios

- C1 — Parte FS70b: `scripts/sala-bitacora.mjs` corre sin repo-panel (evidencia: prueba)
- C6 — La bitácora y el estado se escriben en `<sala>/.sala/`, que queda en `.git/info/exclude` y no aparece en `git status` (evidencia: prueba)
- C7 — La migración une las dos historias sin perder ni duplicar eventos y no borra los originales (evidencia: prueba)
