# Roadmap

**Dónde está:** las skills `flow-learn`, `flow-base`, `flow-commit --unstage`, la corrección de `flow-pr`, la skill `flow-next` (FS5), la skill `flow-ship` (FS6) y FS7 están hechas; FS8 (`flow-next` sin la regla absoluta de no delegar) está hecha y pendiente de entrega.
**Qué sigue:** entregar FS8 con `/flow-commit` y `/flow-pr`; después, la persona define la próxima unidad y se agrega como fila `Pendiente`.
**Qué lo bloquea:** nada.

| ID | Entrega | Depende de | Estado | Notas |
| --- | --- | --- | --- | --- |
| FS1 | Skill `flow-learn`: cola de estudio, lecciones y notas en Obsidian | — | Completada | PR #66 |
| FS2 | Renombrar `flow-branch` a `flow-base` y aceptar PR fusionado en `--stash` | — | Completada | PR #68 |
| FS3 | Opción explícita `--unstage` en `flow-commit` | FS2 | Completada | PR #69 |
| FS4 | `flow-pr`: no cortar con `post-push-authority-drift` al actualizar un PR existente | — | Completada | PR #70 |
| FS5 | Skill `flow-next`: tomar la siguiente tarea de `docs/ROADMAP.md`, empezarla si está lista o mostrar un resumen y esperar confirmación | FS4 | Completada | Sin script; la prueba fija el contrato; el botón del panel es RP45 |
| FS6 | Skill `flow-ship`: commit y PR encadenados en una sola corrida (`flow-commit`, una verificación con Git y `flow-pr`), sin esperar el CI ni fusionar; si una etapa falla, muestra el error y el comando para seguir | FS5 | Completada | Sin script propio; la prueba fija el contrato; pedida por la persona el 12 de noviembre: la fusión sigue siendo suya, después de revisar el PR; el botón del panel queda para una fila de repo-panel; sin verificar con una corrida real |
| FS7 | `flow-pr` y `flow-avance` sin archivos de referencia: el contrato de salida y las reglas del informe pasan a su SKILL.md, para que Gentle Shell 5.x no pida permiso al leerlos desde otro repo (subagentes y piloto automático) | — | Completada | Causa: la excepción de Gentle Shell 5.x fuera del árbol de la sesión solo cubre el SKILL.md de cada skill; prueba `test/skill-self-contained.test.mjs` |
| FS8 | `flow-next` sin la regla absoluta de no delegar: la conversación principal toma e implementa la tarea, pero la delegación ordinaria del harness queda disponible (verificación independiente de solo lectura si el trabajo es de riesgo alto o el repo la exige, exploración de solo lectura si se agota el presupuesto de evidencia, escritor acotado solo con los disparadores del harness), descrita por rol y sin nombrar agentes de Gentle AI | FS5 | Completada | Causa: el «Do not delegate» del prompt y el «No delegation» de la skill (desde el 2026-10-27) hicieron que las sesiones de `/flow-next` saltearan la verificación independiente de la zona crítica en repo-panel (la nota de RP281 lo dice; RP287b y RP300 fallaron su verificación tardía). `flow-ship`, `flow-commit`, `flow-pr` y `flow-base` se revisaron y no cambian: son de entrega y solo llaman a sus propios agentes; `flow-learn` no delega a propósito y `flow-avance` ya tenía la forma correcta. Prueba nueva en `test/flow-next.test.mjs`, vista fallar primero |
