# FS68c — `/flow-adopt` señala obsoletos y secciones repetidas, y escribe el padrón

Fila FS68c de `docs/ROADMAP.md`, parte 3 de 4 de FS68. El contexto completo, las decisiones del 15-dic y el plan están en `odd/tasks/FS68.md`. Esta ficha existe para que FS68c tenga solo sus criterios: la compuerta de `/flow-pr` lee la ficha propia de la fila antes que la compartida.

## Qué es

`/flow-adopt` avisa, sin borrar nada, qué archivos de instrucciones para agentes quedaron obsoletos (`CLAUDE.md`, `.cursorrules`, `.github/copilot-instructions.md`…) y qué secciones de `AGENTS.md` repiten lo que ya dice un bloque (una sección manual de la puerta, del tamaño o de la entrega), y con el perfil `panel` escribe la línea del padrón en `docs/ORQUESTACION.md` solo si la persona lo confirma.

## Decisiones

- 17-dic — FS68c se parte otra vez por tamaño: FS68c queda con los archivos obsoletos, las secciones repetidas y el padrón; FS68d se lleva la migración de tareas, `verificar-adopcion.sh` y la prueba en un repo real (C5).
- 17-dic — La migración de tareas (FS68d) la hace el script solo para lo estructurado (cambios de OpenSpec con pasos sin marcar); el resto de las fuentes lo informa para que lo migre el agente siguiendo la skill.
- 17-dic — El repo real de C5 lo elige la persona al tomar FS68d.

## Cuidados

- Nunca borra ni edita un archivo obsoleto ni una sección repetida: solo los nombra.
- Suma chequeos al JSON `flow-adopt/v1` que consume repo-panel: solo campos y chequeos nuevos de nivel `recommended`, sin cambiar los existentes ni lo que decide `ready`.
- Escribe `docs/ORQUESTACION.md` de otros repos: solo con la confirmación, sin borrar sus otras líneas.

## Plan propuesto

Propuesto por el agente el 17-dic: `scripts/flow-adopt.mjs` suma los chequeos `obsolete-instructions` y `leftover-sections` (nivel `recommended`), los campos `obsolete`, `leftovers` y `padron` de `--plan`, y `--apply --padron`, que crea `docs/ORQUESTACION.md` o actualiza solo su línea del padrón; el comando `/flow-adopt` avisa los obsoletos y las secciones repetidas y pregunta por el padrón.

## Abierto

- nada

## Criterios

- C1 — `--check` y `--plan` nombran los archivos de instrucciones obsoletos y las secciones de `AGENTS.md` fuera de los bloques que repiten uno, como aviso `recommended` que no cambia `ready`, sin tocar esos archivos (evidencia: prueba)
- C2 — Con `--profile panel`, `--plan` dice si falta o está viejo el padrón, y `--apply --padron` escribe `- **Padrón del panel:** <versión>` en `docs/ORQUESTACION.md` (lo crea si falta, o cambia solo esa línea sin borrar las demás), y después `--check` da el chequeo `padron` en `pass` (evidencia: prueba)
- C3 — El comando `/flow-adopt` avisa los obsoletos y las secciones repetidas y escribe el padrón solo si la persona lo confirma (evidencia: prueba)

## Cierre

- 17-dic — Hecha: `scripts/flow-adopt.mjs` suma los chequeos `obsolete-instructions` y `leftover-sections`, los campos `obsolete`, `leftovers` y `padron` de `--plan` y `--apply --padron`; el comando `/flow-adopt` avisa y pregunta por el padrón. Evidencia: C1 y C2 en `test/flow-adopt-apply.test.mjs` (avisos sin cambiar `ready` ni tocar archivos; el padrón se crea, se actualiza solo en su línea o se agrega; BOM, CRLF, NFD y un padrón más nuevo; los rechazos antes de la primera escritura); C3 en `test/flow-commands-extension.test.mjs`. Verificación independiente: las dos primeras rondas encontraron tres defectos de C2, corregidos con su prueba de regresión; la tercera dio PASS sobre el árbol final. Queda sin probar una corrida real en una sesión de Pi sobre otro repo, y un `docs/ORQUESTACION.md` que sea un enlace simbólico (esta máquina no deja crearlos). `--check` sigue informando un padrón más nuevo como `outdated` (contrato de FS68a, sin cambiar).
