# FS68d — `/flow-adopt` migra las tareas viejas y se prueba en un repo real

Fila FS68d de `docs/ROADMAP.md`, parte 4 de 4 de FS68. El contexto completo, las decisiones del 15-dic y el plan están en `odd/tasks/FS68.md`.

## Qué es

`/flow-adopt` pasa a `docs/ROADMAP.md` las tareas que el repo llevaba en otro sistema, absorbe lo que valida `upen-ceo/estrategia/verificar-adopcion.sh` y se prueba de punta a punta en un repo real que todavía no se adoptó: al terminar, `--check` tiene que confirmar que quedó en condiciones.

## Decisiones

- 17-dic — El script migra solo lo estructurado: cada cambio de OpenSpec (`openspec/changes/<nombre>/tasks.md`) con pasos sin marcar pasa a una fila `Pendiente` cuyas `Notas` empiezan con «Migrada; sin verificar si ya se implementó (N de M pasos sin marcar)». El resto de las fuentes (`planning/`, un `ROADMAP.md` en la raíz, listas o tableros en archivos) el script solo las informa, y las migra el agente siguiendo la skill, como dice `repo-panel/requirements/INSTALL.md`.
- 17-dic — El repo real de C5 lo elige la persona al tomar esta fila.
- 17-dic — Al tomar la fila, la persona eligió `dotkit` (limpio y sin adoptar) como repo real de C5. Ningún repo de `Developer/Tools` tiene `openspec/changes/`: la migración de OpenSpec se prueba sobre carpetas temporales.

## Cuidados

- Escribe `docs/ROADMAP.md` de otros repos: pide confirmación antes de escribir y nunca borra el sistema de tareas viejo.
- Nunca escribe `En curso` al migrar, y no inventa dependencias.
- La prueba en el repo real escribe fuera de este árbol: el repo tiene que estar limpio, para deshacerla con Git.

## Plan propuesto

Propuesto por el agente el 17-dic: `scripts/flow-adopt.mjs --plan` suma `tasks` (las fuentes encontradas, cuáles migra el script y cuáles quedan para el agente) y `--apply --tasks` agrega las filas de OpenSpec; leer `upen-ceo/estrategia/verificar-adopcion.sh` y pasar lo que no cubra `--check`.

## Abierto

nada

## Criterios

- C1 — `--plan` informa las fuentes de tareas viejas y qué migraría el script, sin escribir nada (evidencia: prueba)
- C2 — Con la confirmación, `--apply` agrega una fila por cada cambio de OpenSpec con pasos sin marcar, con las `Notas` que empiezan con «Migrada; sin verificar», sin borrar nada (evidencia: prueba)
- C3 — En un repo real sin adoptar, `/flow-adopt` lo deja en condiciones y `--check` lo confirma (evidencia: paso manual)

## Cierre

Hecha el 17-dic.

- C1 — `test/flow-adopt-tasks.test.mjs`: «C1: --plan reports the old task sources…» y «C1: a repository without old tasks…».
- C2 — `test/flow-adopt-tasks.test.mjs`: las cuatro pruebas «C2: …» (crea el roadmap con la fila migrada y su ficha sin tocar los archivos viejos, agrega a un roadmap existente sin cambiar sus líneas, rechaza una ficha existente sin escribir nada, no vuelve a migrar un cambio que ya es fila); el diálogo, en `test/flow-commands-extension.test.mjs`.
- C3 — Paso manual en `dotkit` (limpio, sin adoptar, sin OpenSpec): `--apply --block <los 5 de base> --hook --tasks` y después `--check` dio `ready: true`, 13 de 13 obligatorios; el único aviso es `roadmap-published` hasta que se entregue. Los cambios quedaron sin commitear en `dotkit` (`AGENTS.md`, `docs/ROADMAP.md`) y el hook en `.git/hooks/pre-commit`.
- `verificar-adopcion.sh`: `--check` suma `roadmap-cells` y `roadmap-dependency-cycle` (obligatorios) y `roadmap-placeholders`, `roadmap-loose-rows`, `roadmap-published` y `old-marker` (recomendados), con sus pruebas «FS68d: …» en `test/flow-adopt-check.test.mjs`. Quedan fuera, a propósito: las dependencias que no son filas (el bloque `registro` dice que son informativas), `docs/ORQUESTACION.md` fuera del perfil `panel` (lo cubre `padron`) y lo que mira varios repos a la vez (`proyectos.conf`, ciclos entre repos).
- Verificación independiente (17-dic): primero FAIL. Se arreglaron los tres bloqueantes y dos de los avisos, cada uno con su prueba vista en rojo: `roadmap-cells` ya no marca una fila que omite sus celdas vacías del final; `--apply --tasks` rechaza antes de escribir si `docs/` u `odd/tasks/` es un enlace que sale del repositorio; un nombre que no puede ser ID queda `invalid-id`; los IDs que chocan entre sí o con `U0` quedan `duplicate-id`, para el agente; y las filas van a la tabla que tiene `Estado`.
- Desvío de `repo-panel/requirements/INSTALL.md`: la `Ficha` de la fila migrada es una ficha nueva en `odd/tasks/<ID>.md` que apunta a la carpeta del cambio, no la carpeta misma, porque el chequeo `fichas` exige un archivo con las cinco secciones.
