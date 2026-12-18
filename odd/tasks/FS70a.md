# FS70a — Ronda de la sala en flow-skills

Fila FS70a de `docs/ROADMAP.md`, parte 1 de 4 de FS70. El contexto completo, las decisiones del 15-dic y el plan de la mudanza están en `odd/tasks/FS70.md`. Esta ficha existe para que FS70a tenga solo sus criterios: la compuerta de `/flow-pr` lee la ficha propia de la fila antes que la compartida.

## Qué es

La ronda es la foto de la sala: para cada miembro de `sala.json`, qué sesiones de agente tiene vivas (y si una espera una respuesta), en qué rama está, si tiene cambios sin commitear, qué PR tiene abiertos con su CI y cuál es su siguiente tarea. Hoy la da `repo-panel/scripts/sala.js ronda`; esta tarea la trae a flow-skills como `node scripts/sala.mjs ronda`, sin repo-panel y sin escribir nada.

## Decisiones

- 17-dic — FS70 se parte en cuatro filas por tamaño (el código de la sala en repo-panel son unas 1500 líneas y `AGENTS.md` pone el tope de 600 por PR); FS70a cubre la ronda.
- 17-dic — Los comandos conservan su nombre: `/sala-operar` y `/sala-planear` (las skills llegan en FS70d).

## Cuidados

- La ronda solo lee: ni `git fetch`, ni escrituras en la sala, en los miembros ni en el buzón de las sesiones.
- Todo texto que viene de afuera (títulos de PR, celdas del roadmap, preguntas de las sesiones) pasa por la redacción de secretos y se recorta.
- Un miembro que no se puede leer se informa con su problema y nunca oculta a los demás.

## Plan propuesto

Propuesto por el agente el 17-dic; no es una decisión de la persona.

- `scripts/lib/redact-text.mjs`: la redacción de textos de repo-panel (`redactText`), sin el resumen de comandos que solo usa el chat del panel.
- `scripts/lib/sala-feed.mjs`: la lectura del feed de Gentle Shell (`readFeed`), sin lo que solo usa el panel (sesiones alojadas, token del panel); `findSession` llega con las órdenes en FS70c.
- `scripts/lib/sala-ronda.mjs` y `scripts/sala.mjs ronda`, reusando `loadSala` de FS69b (que pasa a conservar `carril`), `originBase` y `openPullRequests` de FS69a.
- Pruebas en `test/sala-ronda.test.mjs`, portadas de `rp287a`, con repos temporales y un `gh` falso.

## Abierto

- nada

## Criterios

- C1 — Parte FS70a: `node scripts/sala.mjs ronda` lee `sala.json` y da, sin repo-panel y sin escribir nada, las sesiones, la rama, la base, si el árbol está limpio, los PR abiertos con su CI y la siguiente fila de cada miembro; un miembro ilegible no oculta a los demás (evidencia: prueba)

## Cierre

- 17-dic — Hecha. C1 cubierto por las 5 pruebas de `test/sala-ronda.test.mjs` (ronda completa con sesión y pregunta, miembro ilegible, roadmap faltante y `gh` caído, solo lectura, uso y salida de texto) y por la de `test/flow-states-cola.test.mjs` que fija que `carril` no cambia la cola. `npm test`: 968 pasan, 0 fallan, 2 salteadas.
- Comprobado a mano: secretos (`ghp_`, `Bearer`, `API_KEY=`, un token partido por un carácter invisible, un JWT, `password=`) en la pregunta, las opciones y la etiqueta de una sesión, en un PR y en el roadmap salen `[redacted]` en `--json` y en texto.
- Comparado contra el commit base: `flow-states` y `flow-states --sala` dan lo mismo, salvo que un `carril` que no es texto ahora responde `error` con exit 2 (repo-panel ya rechazaba ese `sala.json`).
- La verificación independiente no se pudo hacer: el verificador se cortó al arrancar. Los chequeos de arriba los hizo el mismo agente que escribió el código.
- Aparte, sin tocar: la cola de FS69b (`flow-states --sala`) deja pasar textos como `token=…` en `Entrega`, porque `redactSecrets` solo tapa tokens de GitHub y credenciales en URLs.
