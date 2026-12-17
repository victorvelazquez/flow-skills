# FS68d — `/flow-adopt` migra las tareas viejas y se prueba en un repo real

Fila FS68d de `docs/ROADMAP.md`, parte 4 de 4 de FS68. El contexto completo, las decisiones del 15-dic y el plan están en `odd/tasks/FS68.md`.

## Qué es

`/flow-adopt` pasa a `docs/ROADMAP.md` las tareas que el repo llevaba en otro sistema, absorbe lo que valida `upen-ceo/estrategia/verificar-adopcion.sh` y se prueba de punta a punta en un repo real que todavía no se adoptó: al terminar, `--check` tiene que confirmar que quedó en condiciones.

## Decisiones

- 17-dic — El script migra solo lo estructurado: cada cambio de OpenSpec (`openspec/changes/<nombre>/tasks.md`) con pasos sin marcar pasa a una fila `Pendiente` cuyas `Notas` empiezan con «Migrada; sin verificar si ya se implementó (N de M pasos sin marcar)». El resto de las fuentes (`planning/`, un `ROADMAP.md` en la raíz, listas o tableros en archivos) el script solo las informa, y las migra el agente siguiendo la skill, como dice `repo-panel/requirements/INSTALL.md`.
- 17-dic — El repo real de C5 lo elige la persona al tomar esta fila.

## Cuidados

- Escribe `docs/ROADMAP.md` de otros repos: pide confirmación antes de escribir y nunca borra el sistema de tareas viejo.
- Nunca escribe `En curso` al migrar, y no inventa dependencias.
- La prueba en el repo real escribe fuera de este árbol: el repo tiene que estar limpio, para deshacerla con Git.

## Plan propuesto

Propuesto por el agente el 17-dic: `scripts/flow-adopt.mjs --plan` suma `tasks` (las fuentes encontradas, cuáles migra el script y cuáles quedan para el agente) y `--apply --tasks` agrega las filas de OpenSpec; leer `upen-ceo/estrategia/verificar-adopcion.sh` y pasar lo que no cubra `--check`.

## Abierto

- Qué repo real se usa para C5. Recomendación: uno limpio y sin adoptar que la persona elija al tomar la fila; falta saber cuál tiene disponible.

## Criterios

- C1 — `--plan` informa las fuentes de tareas viejas y qué migraría el script, sin escribir nada (evidencia: prueba)
- C2 — Con la confirmación, `--apply` agrega una fila por cada cambio de OpenSpec con pasos sin marcar, con las `Notas` que empiezan con «Migrada; sin verificar», sin borrar nada (evidencia: prueba)
- C3 — En un repo real sin adoptar, `/flow-adopt` lo deja en condiciones y `--check` lo confirma (evidencia: paso manual)
