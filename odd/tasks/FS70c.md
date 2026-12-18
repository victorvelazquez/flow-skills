# FS70c — Órdenes de la sala

Fila FS70c de `docs/ROADMAP.md`, parte 3 de 4 de FS70. El contexto completo, las decisiones del 15-dic y el plan de la mudanza están en `odd/tasks/FS70.md`.

## Qué es

Las órdenes son cómo la sala le pide trabajo a un miembro: `orden <miembro> next|base|ship` le manda `/flow-next`, `/flow-base` o `/flow-ship` a su sesión, `fusionar` fusiona un PR suyo y `sala-mensaje` le escribe un texto. Hoy viven en repo-panel (`server/salaorden.js`, `roomorders.js`, `desktopaction.js` y `scripts/sala-mensaje.js`). Esta tarea las trae a flow-skills con sus frenos: el tope de órdenes por hora y la confirmación de la persona.

## Decisiones

- 17-dic — FS70 se parte en cuatro filas por tamaño; FS70c cubre las órdenes, la fusión y los mensajes.

## Cuidados

- `fusionar` es irreversible y la persona lo confirma escribiendo el número del PR en una terminal interactiva.
- `orden ship`, `orden next <ID>` y `fusionar` sin terminal interactiva responden `needs-person`, no actúan y quedan en la bitácora.
- Se conserva el tope de 20 órdenes por miembro y por hora; un merge cuenta como una orden.
- Los scripts no leen el `config.json` del panel: el estado de las órdenes (log, pausa) vive en `<sala>/.sala/estado/`.

## Plan propuesto

Propuesto por el agente el 17-dic; no es una decisión de la persona.

- Portar `salaorden.js`, `roomorders.js`, `desktopaction.js` y `findSession` de `desktopfeed.js` a `scripts/lib/`, y `sala.mjs orden|fusionar` y `scripts/sala-mensaje.mjs`.
- La fusión usa `gh pr merge --squash` del miembro.
- Pruebas portadas de `rp287b`, `rp301`, `rp300`, `rp221` y `rp221b`.

## Abierto

- Tamaño: el código a portar son unas 650 líneas. Recomendación: medirlo al tomarla y, si pasa las 450, dejar `sala-mensaje` en una fila propia. Falta: la medición real al portarlo.

## Criterios

- C1 — Parte FS70c: `sala.mjs orden`, `sala.mjs fusionar` y `sala-mensaje.mjs` corren sin repo-panel (evidencia: prueba)
- C3 — `orden ship`, `orden next <ID>` y `fusionar` sin terminal interactiva responden `needs-person` y no actúan (evidencia: prueba)
- C4 — La orden 21 de un miembro dentro de la misma hora se rechaza (evidencia: prueba)
- C5 — `fusionar` no corre sin la confirmación de la persona (evidencia: prueba)
