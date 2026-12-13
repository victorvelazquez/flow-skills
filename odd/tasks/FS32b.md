# FS32b — `/flow-ui` parte 2: revisión visual con Playwright (2/3)

Fila `FS32b` de `docs/ROADMAP.md`, tomada con `/flow-next` el 11-dic después del resumen; la persona eligió `start_task` sin partirla, con las recomendaciones como decisiones y ADR `docs/adr/0003-revision-visual-de-pantallas.md`.
Riesgo: item 3 (contrato de `/flow-pr`: campos nuevos del intent y un bloqueo nuevo) e item 5 (usa Playwright y axe del proyecto, nunca como dependencia de flow-skills).
FS32b cerrada: T1–T5 hechas, `npm test` en verde (482 pasan, 0 fallan, 2 omitidas) y corrida real con Playwright (C7, L9).

## Specs

- S1 — Entrega de la fila FS32b (literal): «`/flow-ui` parte 2: Playwright sobre cada pantalla cambiada (tamaños y temas de la configuración, axe con WCAG AA, desborde horizontal, objetivos táctiles) con capturas en `capturas/<unidad>/`; `/flow-pr` lo corre cuando el diff toca interfaz. Con el piloto `auto-nowait` publica sin esperar y deja las pantallas pendientes; si no, termina con la lista para revisar; `/flow-base` muestra cuántas hay y `/flow-next` no toma tareas de interfaz con más de 10 pendientes».
- S2 — Regla de todas (literal): «la seguridad la da `flow-*`, determinista al máximo, sin depender de Gentle Shell ni de RDD.» Y de `Notas`: «Corre en la máquina local: no gasta minutos de CI.»
- S3 — Decisiones aceptadas (recomendaciones del resumen): Playwright y `@axe-core/playwright` los pone el proyecto, se cargan de su `node_modules`, y si faltan la revisión queda «no cubierta», nunca PASS y sin bloquear (FS36); `.flow/ui.json` declara `baseUrl` y `screens` (`{ "file", "path" }`, `file` acepta globs); un archivo sin ruta queda «sin ruta, no cubierto»; el servidor lo levanta la persona y si `baseUrl` no responde la revisión queda «no cubierta» con el comando; una tarea de interfaz lleva `[ui]` al principio de `Notas` o `Tipo: interfaz` en su ficha; un ADR.
- S4 — Decisiones de contrato (respuesta de la persona): el piloto llega como campo del intent `uiPilot: "auto-nowait"`; sin piloto, `/flow-pr` frena con `ui-review-pending` y la lista de capturas hasta que la persona pone `uiReviewed: true`; las capturas quedan en `capturas/<unidad>/` ignoradas por `.git/info/exclude`.

## Criterios

- C1 — `/flow-ui --run` abre cada pantalla cambiada con ruta en cada tamaño y tema de la configuración y guarda sus capturas en `capturas/<unidad>/`, ignoradas por Git (evidencia: prueba)
- C2 — Informa en `findings` las violaciones de axe (WCAG AA), el desborde horizontal y los objetivos táctiles menores a 24 px (evidencia: prueba)
- C3 — Sin Playwright en el proyecto, sin `baseUrl` o con el servidor caído la revisión queda «no cubierta» con el motivo, nunca PASS y sin romper (evidencia: prueba)
- C4 — `/flow-pr` corre la revisión cuando el diff toca pantallas: sin piloto frena con `ui-review-pending` hasta `uiReviewed: true`; con `uiPilot: "auto-nowait"` publica y deja las pantallas pendientes en `## Pantallas` (evidencia: prueba)
- C5 — `/flow-base` muestra cuántas pantallas quedan pendientes (evidencia: prueba)
- C6 — `/flow-next` no toma una tarea de interfaz con más de 10 pantallas pendientes (evidencia: prueba)
- C7 — Corre con Playwright real contra una página de ejemplo (evidencia: paso manual)

## Tasks

- [x] T1 — S1–S3, C1–C3: `scripts/lib/ui-visual.mjs` y `--run` en `scripts/flow-ui.mjs`, pruebas en `test/flow-ui-run.test.mjs`.
- [x] T2 — S1, S4, C4: `scripts/lib/flow-pr-ui.mjs`, `scripts/flow-pr.mjs`, `scripts/lib/flow-pr-contracts.mjs`, pruebas en `test/flow-pr-ui.test.mjs`.
- [x] T3 — S1, C5–C6: `scripts/flow-base.mjs`, `skills/flow-next/SKILL.md` y sus pruebas.
- [x] T4 — S1–S4: SKILL.md de `flow-ui`, `flow-pr`, `flow-base` y `flow-ship`, `hosts/pi/agents/flow-pr.md`, ADR 0003, `package.json`, README.
- [x] T5 — C7: corrida real con Playwright.

## Log

- L1 — Pedido: `/flow-next` sin argumentos (11-dic); fila FS32b tal como estaba en el roadmap.
- L2 — Resumen con las condiciones 3, 4 y 5 abiertas; la persona preguntó qué recomendaba para cada punto y después eligió `start_task` (sin partirla) con esas recomendaciones como decisiones.
- L4 — T1 hecha: `scripts/lib/ui-visual.mjs` y `--run` en `scripts/flow-ui.mjs`; `--run` no escribe la lista de pendientes (eso sigue en `--auto`), así `/flow-pr` puede correrlo con el árbol limpio. `test/flow-ui-run.test.mjs`, 7 pruebas vistas fallar y en verde.
- L5 — Diseño del bloqueo de T2 (`scripts/lib/flow-pr-ui.mjs`): `/flow-pr` corre `flow-ui.mjs --run --since <baseOid> --unit <tarea o rama>` como subproceso, después del bloqueo de revisión. Estados de `request.ui`: `NONE` (el diff no toca pantallas), `UNCOVERED` (sin `.flow/ui.json`: la revisión es opcional por configuración, como las reglas de FS32a, y no bloquea un repo que no la prendió, FS36), `PENDING` (`uiPilot: "auto-nowait"`) y `REVIEWED` (`uiReviewed: true`). Sin piloto ni `uiReviewed` frena con `ui-review-pending`; un `.flow/ui.json` inválido frena con `ui-config-invalid`. Los hallazgos nunca bloquean.
- L6 — T2: `test/flow-pr-ui.test.mjs` (8 pruebas, vistas fallar y en verde); `validateRequest` exige `ui`, así que los fixtures armados a mano de `test/flow-pr-checks.test.mjs` y `test/flow-pr-update-existing.test.mjs` ganan una línea `ui` (no se aflojó el contrato). Sin `.flow/ui.json` no bloquea; con configuración pero revisión visual no cubierta (sin Playwright, servidor caído) igual espera a la persona o al piloto. La ruta de una pantalla en `## Pantallas` sale solo de sus hallazgos.
- L7 — T3: `test/flow-base-pending-screens.test.mjs` (5 pruebas) y una prueba de texto en `test/flow-next.test.mjs`, vistas fallar y en verde. La regla de `/flow-next` también frena una tarea de interfaz forzada con `<ID>`.
- L8 — `npm test`: 484 pruebas, 482 pasan, 0 fallan, 2 omitidas (ya existían); después de editar la documentación, las 21 pruebas que leen skills, prompts, `package.json` o README: 324 pasan, 0 fallan.
- L9 — C7: repo temporal con `playwright` 1.x y `@axe-core/playwright` instalados, Chrome Headless Shell descargado y una página servida en `http://127.0.0.1:5199/ventas` con texto de poco contraste, un botón de 16x16 y un bloque de 2000 px. `flow-ui.mjs --run --since main --unit FS32b`: exit 0, `COVERED`, 4 capturas PNG reales (mobile/desktop × light/dark) en `capturas/FS32b/`, y en cada combinación `ui-axe` color-contrast (serious), `ui-overflow` y `ui-touch-target` `button#cerrar is 16x16 px`; `capturas/` quedó en `.git/info/exclude` y `git status` no las muestra.
- L10 — Evidencia por criterio: C1 `test/flow-ui-run.test.mjs` (pruebas 1 y 2); C2 prueba 3; C3 pruebas 5 y 6; C4 `test/flow-pr-ui.test.mjs`; C5 `test/flow-base-pending-screens.test.mjs`; C6 `test/flow-next.test.mjs`; C7 paso manual de L9.
- L11 — `/flow-ship` frenado por `/flow-commit` con `code-smell-blocked` (`empty-catch`) en `scripts/lib/ui-visual.mjs` (`loadFrom`). La persona pidió arreglarlo. Ahora solo `MODULE_NOT_FOUND` del nombre buscado pasa al siguiente; un Playwright o axe instalado que no carga queda `UNCOVERED` con motivo `playwright-broken` y el error. Prueba nueva en `test/flow-ui-run.test.mjs`, vista fallar (`playwright-missing` en vez de `playwright-broken`) y en verde.
- L3 — Tres decisiones de contrato que el resumen no cubría, respondidas con la opción recomendada: piloto como campo del intent, frenar sin piloto hasta confirmar, capturas ignoradas en el árbol.
