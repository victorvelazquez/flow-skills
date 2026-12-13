# FS32c — `/flow-ui` parte 3: comparación visual contra capturas aprobadas (3/3)

Fila `FS32c` de `docs/ROADMAP.md`, tomada con `/flow-next` el 12-dic después del resumen; la persona eligió `start_task` con las cinco recomendaciones como decisiones y ADR `docs/adr/0004-comparacion-visual.md`.
Riesgo: item 3 (contrato de `/flow-ui` y de `/flow-pr`: opción `--approve`, avisos nuevos, clave `comparison` en `request.ui.visual` y una línea en `## Pantallas`).
FS32c cerrada: T1–T3 hechas, `npm test` en verde (495 pasan, 0 fallan, 2 omitidas) y corrida real con Playwright (C3, L5).

## Specs

- S1 — Entrega de la fila FS32c (literal): «`/flow-ui` parte 3: comparar las capturas nuevas contra las aprobadas y marcar los cambios visuales que nadie pidió». Regla de todas (literal): «la seguridad la da `flow-*`, determinista al máximo, sin depender de Gentle Shell ni de RDD».
- S2 — Aprobadas locales en `capturas/aprobadas/`, fuera de Git; se aprueban solo con una acción explícita de la persona: `--approve` copia las capturas de la unidad.
- S3 — Comparación en Node puro, sin dependencias: lectura de PNG con `zlib`, píxel a píxel con tolerancia fija por canal y un porcentaje fijo de píxeles cambiados; dimensiones distintas son diferencia directa.
- S4 — Se marcan todas las diferencias: en una pantalla que la rama cambió, aviso normal; en una pantalla que la rama NO cambió, aviso más grave («cambio visual no pedido»). `--run` captura también las pantallas con ruta no tocadas que tienen aprobada. Sin aprobada queda «sin referencia», nunca PASS.
- S5 — Solo avisa, nunca bloquea; las diferencias aparecen en `## Pantallas` de `/flow-pr`.
- S6 — ADR `docs/adr/0004-comparacion-visual.md`.

## Criterios

- C1 — `/flow-ui --run` compara cada captura nueva contra su captura aprobada (evidencia: prueba)
- C2 — Las diferencias aparecen en `findings` con pantalla, tamaño y tema (evidencia: prueba)
- C3 — Corre con Playwright real contra una página de ejemplo (evidencia: paso manual)

## Tasks

- [x] T1 — S2–S5, C1–C2: `scripts/lib/ui-compare.mjs`, `scripts/lib/ui-visual.mjs`, `--approve` en `scripts/flow-ui.mjs`, línea de comparación en `scripts/lib/flow-pr-ui.mjs` y `comparison` en el contrato de `scripts/lib/flow-pr-contracts.mjs`; pruebas en `test/flow-ui-compare.test.mjs` y `test/flow-pr-ui.test.mjs`.
- [x] T2 — S6: SKILL.md de `flow-ui` y `flow-pr`, README, `package.json`, ADR 0004.
- [x] T3 — C3: corrida real con Playwright (L5).

## Log

- L1 — Pedido: `/flow-next` sin argumentos (12-dic); fila FS32c tal como estaba en el roadmap.
- L2 — Resumen con las condiciones 2, 3 y 5 abiertas; la persona preguntó qué recomendaba para cada punto y después eligió `start_task` con esas recomendaciones (S2–S6) y los criterios C1–C3.
- L3 — T1: `test/flow-ui-compare.test.mjs` (12 pruebas) vista fallar (módulo inexistente) y en verde. El Playwright falso de `test/helpers/fake-playwright.mjs` acepta `png` (base64) para escribir capturas PNG reales; `test/helpers/png.mjs` las arma con cada filtro de fila. Las pantallas no tocadas solo se comparan (sin axe, desborde ni objetivos táctiles) y solo en sus combinaciones aprobadas. Una aprobada ilegible queda `noReference` con el aviso `ui-visual-uncompared`.
- L4 — La primera corrida de `npm test` falló en 4 pruebas de `test/flow-pr-ui.test.mjs`: el contrato sellado `request.ui.visual` valida sus claves exactas y no conocía `comparison`. Se agregó al validador (tres listas exactas) y dos mutaciones a la prueba de contrato; no se aflojó nada.
- L5 — C3: repo temporal con `playwright` 1.66.0 y `@axe-core/playwright` reales, páginas `/ventas` y `/clientes` servidas en `http://127.0.0.1:5199` por otro proceso. (1) Rama que toca las dos: `--run` COVERED, 4 capturas, todas `noReference`. (2) `--approve --unit BASE`: 4 aprobadas en `capturas/aprobadas/`. (3) Mismas páginas: 4 `same`, sin avisos. (4) Rama que toca solo Ventas, con el fondo de las dos cambiado: `ui-visual-change` en `/ventas` (mobile 99.74%, desktop 99.92%) y `ui-visual-unrequested` en `/clientes` (99.66%, 99.9%). `git status` vacío: capturas y aprobadas fuera de Git.
- L7 — Verificación independiente (riesgo ítem 3): FAIL por B1, la guarda de `aprobadas` distinguía mayúsculas y en Windows/macOS `--unit Aprobadas` pisaba las aprobadas y daba `same` sin referencia. Prueba nueva «refuse the approved folder name in any letter case», vista fallar y en verde; `unitName` compara en minúsculas. Avisos sin bloqueo que quedan: A1 `--unit ..` (saneador previo a FS32c), A2 un PNG truncado decodifica ceros, A3 una pantalla no tocada caída deja toda la corrida `server-unreachable`.
- L6 — Evidencia por criterio: C1 `test/flow-ui-compare.test.mjs` (pruebas 3, 5, 6, 7 y 9); C2 pruebas 3, 4 y 7 (pantalla, tamaño y tema en cada aviso); C3 paso manual de L5.
