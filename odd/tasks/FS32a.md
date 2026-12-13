# FS32a — `/flow-ui` sin atarse a ningún proyecto (1/3)

Fila `FS32a` de `docs/ROADMAP.md`, tomada con `/flow-next` el 11-dic después del resumen; la persona eligió `start_task` con las propuestas del resumen y sin ADR.
Riesgo: ninguno de la lista; `.flow/ui.json` es un archivo nuevo y opcional, y las reglas solo agregan avisos en la salida de `--auto`.
FS32a cerrada: `test/flow-ui.test.mjs` (10 pruebas) vista fallar y en verde, `npm test` en verde y comparación diferencial de `--detect`, `--scope` y `--auto` contra la base sin otra diferencia que los campos nuevos.

## Specs

- S1 — Entrega de la fila FS32a (literal): «`/flow-ui` sin atarse a ningún proyecto, parte 1: configuración por repo en `.flow/ui.json` (la crea `/flow-ui` la primera vez, con lo que detecta, y la persona la confirma), reglas estáticas del catálogo (colores desde tokens, íconos de una librería, textos desde un archivo de idioma) y lista de pantallas pendientes de revisión humana en el archivo que diga la configuración (`docs/PANTALLAS-PENDIENTES.md` por defecto)».
- S2 — Regla de todas (literal): «la seguridad la da `flow-*`, determinista al máximo, sin depender de Gentle Shell ni de RDD.»
- S3 — Tres capas (literal de `Notas`): «catálogo genérico en flow-skills, configuración en cada repo y la vara de cada proyecto (ruta a un markdown; sin vara, la genérica de `ui-design-system`). Nada de upen dentro de flow-skills».
- S4 — Decisiones aceptadas (`start_task` sobre el resumen): `--init` muestra la configuración propuesta sin escribir y `--init --confirm` la escribe; «texto escrito a mano» es texto literal entre etiquetas y los atributos `placeholder`, `title`, `aria-label` y `alt`; los colores detectados son `#hex`, `rgb()`/`hsl()` y valores arbitrarios de Tailwind; sin ADR.

## Criterios

- C1 — Sin `.flow/ui.json`, `/flow-ui` propone la configuración con lo que detecta y solo la escribe con la confirmación de la persona (evidencia: prueba)
- C2 — Avisa con `archivo:línea` un color escrito a mano en una línea cambiada cuando la configuración declara tokens; no avisa si usa un token (evidencia: prueba)
- C3 — Avisa un ícono importado de una librería distinta de la configurada; no avisa la configurada (evidencia: prueba)
- C4 — Avisa un texto visible escrito a mano cuando la configuración declara un archivo de idioma; no avisa uno tomado de ese archivo (evidencia: prueba)
- C5 — Las pantallas cambiadas quedan en el archivo de pendientes que diga la configuración (por defecto `docs/PANTALLAS-PENDIENTES.md`) (evidencia: prueba)
- C6 — Ninguna skill dice ya que `flow-refactor` detecta desvíos del sistema de diseño (evidencia: prueba)

## Tasks

- [x] T1 — S1–S4, C1–C6: `scripts/lib/ui-rules.mjs`, `--init` y las reglas en `scripts/flow-ui.mjs`, pruebas en `test/flow-ui.test.mjs`, `skills/flow-ui/SKILL.md`, `skills/ui-design-system/SKILL.md` y `package.json`.

## Log

- L1 — Pedido: `/flow-next` sin argumentos (11-dic); fila FS32a tal como estaba en el roadmap.
- L2 — Resumen con las condiciones 3 (forma de la configuración, confirmación, alcance de cada regla) y 4 (tamaño estimado 400–500 líneas) abiertas; la persona eligió `start_task` sin pedir ADR.
- L3 — C6 ya se cumplía en el texto (`flow-ui/SKILL.md` y `ui-design-system/SKILL.md` dicen que `flow-refactor` no detecta desvíos de diseño); falta decir que ahora los detecta `/flow-ui`.
- L4 — Evidencia por criterio: C1 pruebas 1 y 2; C2 pruebas 3 y 4; C3 prueba 5; C4 prueba 6; C5 pruebas 7 y 8; C6 prueba 10. La prueba 9 fija que sin `.flow/ui.json` `--auto` conserva su resultado y no escribe nada.
