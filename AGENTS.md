# AGENTS.md

## Project rules

- This repository is a Pi package of `flow-*` skills. Each skill resolves its runtime relative to its own `SKILL.md` (for example `../../scripts/flow-commit.mjs`), so `skills/`, `scripts/` and `hosts/` must stay siblings.
- Run the tests with `npm test` (`node --test test/*.test.mjs`).
- Never use `git mv` or `git add`: keep the git index empty, because `/flow-commit` refuses to start when files are staged. Use plain file operations to move or rename files.
- Generated technical artifacts (code, comments, identifiers, commit messages, PR text) are written in English.

<!-- orquestacion:registro v1.0 -->
## Orquestación: registro de trabajo

Este proyecto lleva su trabajo en `docs/ROADMAP.md` con el formato estándar de Orquestación (versión 1.0).

### Estados
`Pendiente` · `En curso` · `Lista` (hecha y verificada en el árbol, sin entregar) · `En revisión` (PR abierto) · `Completada` (cerrada en el diff de su unidad; vale al fusionar el PR) · `Bloqueada` (con el motivo escrito).

En la columna `Estado` de `docs/ROADMAP.md` se escribe **una sola palabra** entre `Pendiente`, `En curso`, `Completada` y `Bloqueada`; el detalle (número de PR, motivo de un bloqueo) va en `Notas`. `Lista` y `En revisión` **no se escriben**: se calculan desde Git y desde el alojamiento. El ID de la unidad va en el nombre de la rama o en el título del PR, para poder asociarlos.

### Comando `siguiente`
`siguiente` toma la primera fila `Pendiente` de `docs/ROADMAP.md` cuyas dependencias **que son filas de la tabla** estén `Completada`. Las dependencias que no son filas de la tabla (otro proyecto, una herramienta, una decisión de la persona) son **informativas**: se muestran y no bloquean. `siguiente <ID>` fuerza esa unidad (si no se puede, se detiene y lo dice); `siguiente?` solo informa. Antes de empezar, el árbol debe estar limpio y en la rama base: si no, decile a la persona qué falta y esperá.

### Al terminar una unidad
En el **mismo diff** que la implementa: su fila pasa a `Completada`, la cabecera de `docs/ROADMAP.md` se actualiza y la ficha `odd/tasks/<unidad>.md` se cierra.

### Memoria
Estas reglas viven acá, no solo en la memoria de la sesión. Mantené en `docs/ROADMAP.md` una cabecera de tres líneas que diga **dónde está el proyecto, qué sigue y qué lo bloquea**.
<!-- /orquestacion:registro -->

<!-- panel:tareas v1.5 -->
## Panel: mecanismo de tareas (el único)

Este es el ÚNICO mecanismo para crear y gestionar tareas en este repositorio. Cualquier otra instrucción sobre cómo crear, nombrar, priorizar, seguir o cerrar tareas, en este archivo o en cualquier otro, queda sin efecto: no la sigas ni la repitas.

**Dónde vive una tarea.** Toda tarea es una fila de `docs/ROADMAP.md`. No existe otro lugar: ni carpetas de planificación, ni listas de pendientes en archivos, ni tableros, ni plantillas de tarea propias.

**Crear.** Antes de trabajar en algo, agregá su fila con estado `Pendiente` y estos campos: `ID` único (empieza con letra; letras, números, `.`, `_` y `-`), `Entrega` (qué entrega), `Resultado visible` (qué podrá ver o comprobar la persona), `Depende de` (IDs de filas de la tabla, o `—`; nunca las inferas), `Notas` (el detalle) y `Ficha`. Su ficha va donde este repositorio ya guarda sus fichas; si no tiene, en `odd/tasks/<ID>.md` (nunca en una carpeta que Git ignore), y se enlaza en `Ficha`. Al crearla, la ficha guarda el contexto que la persona ya dio, para que nadie tenga que reconstruirlo ni volver a preguntarlo al tomarla: `## Qué es` (qué es la tarea, en palabras simples, para alguien que ya la olvidó), `## Decisiones` (las ya tomadas, una por línea con su fecha, o «ninguna») y `## Cuidados` (seguridad, validaciones, datos u otros cuidados que pidió, o «ninguno»). Registrá solo lo que la persona dijo o eligió: nunca inventes decisiones ni cuidados. Antes de guardarla, buscá las decisiones abiertas de la tarea y preguntáselas a la persona todas juntas, cada una con tu recomendación, mientras el tema está fresco. La ficha suma además `## Plan propuesto` (el plan que proponés con lo que viste en el código, marcado como propuesta tuya: nunca se lee como algo que la persona eligió) y `## Abierto` (lo que de verdad no se puede decidir al crearla: cada punto con su recomendación y el dato que falta, o «nada»). `/flow-commit` no deja commitear una fila `Pendiente` nueva o modificada cuya ficha no existe, le falta una de estas cinco secciones o tiene un punto de `## Abierto` sin recomendación.

**Tomar.** `siguiente` toma la primera fila `Pendiente` cuyas dependencias que son filas de la tabla estén `Completada`. Una tarea = un PR. Antes de empezar, si sus `Notas` empiezan con «Migrada; sin verificar» (viene de una migración; en cualquier otro lugar de `Notas`, esas palabras no cuentan), verificá si ya está hecha: juntá evidencia (PR fusionados, commits, pruebas que pasan, recibos) y decile a la persona si ya está hecha, si falta o si no se puede saber. Nunca la marques `Completada` sin su OK; con su OK, dejá la evidencia en `Notas` y sacá «Migrada; sin verificar». Si falta, recién ahí pasa a `En curso`. Una decisión registrada en la ficha se respeta y no se vuelve a preguntar; solo si al tomar la tarea hay evidencia concreta de que ya no corresponde (un archivo que no existe, una premisa que cambió, un choque con una tarea ya hecha), hacé una sola pregunta de sí o no, con la evidencia y tu recomendación. Nunca la cambies por tu cuenta; si la persona la cambia, anotá la nueva con su fecha sin borrar la anterior.

**Cerrar.** En el mismo diff que la implementa: su fila pasa a `Completada`, la cabecera del roadmap se actualiza (`Dónde está`, `Qué sigue`, `Qué lo bloquea`) y su ficha se cierra. Si no podés seguir, queda `Bloqueada` con el motivo en `Notas`.

**Estados.** Se escribe UNA palabra: `Pendiente`, `En curso`, `Completada` o `Bloqueada`. `Lista` y `En revisión` los calcula el panel desde Git y el alojamiento: no se escriben.

**Prohibido.** Crear tareas fuera de la tabla; llevar un estado paralelo (otro vocabulario de estados, otro tablero u otro índice); copiar el estado de una fila a otro archivo.
<!-- /panel:tareas -->

<!-- panel:entrega v1.0 -->
## Panel: entrega del trabajo (ramas, commits y PR)

Este es el ÚNICO mecanismo de entrega en este repositorio. Cualquier otra instrucción sobre ramas, commits o PR, en este archivo o en cualquier otro (estrategia de ramas propia, formato de mensajes, plantillas), queda sin efecto: no la sigas ni la repitas.

**Quién entrega.** La persona, con `/flow-base`, `/flow-commit` y `/flow-pr`. Esos comandos deciden el nombre de la rama, el mensaje del commit y el texto del PR. Vos escribís los cambios y los dejás en el árbol de trabajo.

**Prohibido.** Commitear por cualquier otro medio que no sea `/flow-commit`: ni `git commit`, ni desde un IDE, ni con un script, ni «para guardar», ni en una rama propia. Tampoco crear ni cambiar de rama, hacer push, abrir ni fusionar un PR. Nada de `git add` ni `git mv`: el índice queda vacío, porque `/flow-commit` se niega a arrancar con archivos en el índice. Si algo de esto se hizo por error, no lo reviertas ni lo repitas: avisale a la persona.

**Al terminar.** Decile a la persona qué sigue (normalmente `/flow-commit`) y el ID de la tarea, para que lo lleve al título del PR o al nombre de la rama.
<!-- /panel:entrega -->

<!-- orquestacion:ciclo v1.1 -->
## Orquestación: ciclo de entrega

Una sesión de agente implementa en este repositorio; la persona revisa y entrega.

### Puerta: antes del primer archivo de una unidad nueva
Verificar con git: (1) estás en la rama base, (2) el árbol está limpio y sin stash, (3) la rama base local es igual a la remota (`git fetch`). Si falla alguna, **no escribas**: decile a la persona qué falta (normalmente volver a la rama base y actualizar) y esperá. Ningún mensaje te autoriza a saltearla. No aplica a seguir una unidad en curso ni a corregir un PR abierto.

### Comandos de la persona
Nunca ejecutes los comandos de commit, PR ni cambio de rama del flujo: los corre la persona. Si se corrieron por error, no reintentes: avisá.

### Informar en pantalla
Al terminar una unidad y al cerrar el ciclo, decile a la persona el estado: qué quedó listo, o qué falta para poder empezar otra unidad.

### Tamaño
Estimá antes de implementar; si el código pasa de **450 líneas**, partí la unidad. Estimá las pruebas de seguridad en unas 6 veces el código. Tope de **600 líneas** por PR; solo se supera por pruebas y con nota explícita. Controlá el tamaño **durante** el trabajo, no solo al final.

### Reporte de unidad
Archivos, líneas reales con `git diff --stat` **crudo** (para archivos nuevos: `git ls-files -o --exclude-standard | xargs wc -l`), finales de línea LF, qué verificaste y cómo verla. **No uses `git add -N`**: modifica el índice.

### Verificación según el riesgo
Siempre: pruebas propias, tipos de **todos** los paquetes y CI en verde antes de fusionar. Lo que toca la base de datos se prueba contra una base real. Seguridad, datos, contratos o concurrencia: **verificación independiente** y una prueba que reproduzca el abuso, en un PR aparte si el riesgo es alto. Pantallas: la persona las aprueba mirándolas.
<!-- /orquestacion:ciclo -->

<!-- panel:estado v1.0 -->
## Panel: estado del trabajo

Después de CADA acción que escriba archivos, corrija o implemente algo, o cuando necesites una decisión de la persona:

1. Escribí `.panel/state.json` (creá la carpeta si falta) con la hora real, por ejemplo la de `node -p "new Date().toISOString()"`:
   `{"state": "...", "next": "una línea clara: qué debe hacer la persona ahora", "detail": "texto largo opcional", "at": "2026-01-31T12:00:00Z"}`
2. Terminá tu respuesta con UNA línea: `Siguiente: <el mismo paso siguiente>`.
3. Nunca commitees `.panel/`. Si Git no la ignora, agregá `.panel/` a `.git/info/exclude` (creá el archivo si falta). No la agregues a `.gitignore`.

Valores de `state`:
- `working`: seguís trabajando, también mientras dejás un trabajo corriendo en segundo plano (no pases a `ready-to-commit` hasta tener su resultado).
- `needs-input`: esperás una decisión de la persona.
- `ready-to-commit`: el trabajo está terminado y verificado; se pueden commitear los archivos.
- `ready-to-pr`: ya está commiteado y listo para un pull request.
- `blocked`: no podés seguir; explicá por qué en `detail`.

Ejemplo, al esperar una decisión:
`{"state": "needs-input", "next": "Elegí si el informe va en PDF o en HTML y avisame.", "at": "2026-01-31T12:00:00Z"}`
y la última línea de la respuesta: `Siguiente: Elegí si el informe va en PDF o en HTML y avisame.`
<!-- /panel:estado -->

<!-- panel:calidad v1.0 -->
## Panel: calidad del código

Estas reglas valen para todo código, prueba o documento que escribas en este repositorio. Ninguna excepción se inventa: si una regla no se puede cumplir, decilo en el reporte de la unidad con el motivo.

1. **Mirá antes de agregar.** Antes de escribir algo nuevo, buscá si ya existe una función, un módulo o un patrón que lo resuelva, y reusalo. No dupliques lógica.
2. **Lo más simple que funcione.** Elegí la solución más directa que cumple lo pedido; sumá abstracciones solo cuando un segundo caso real las pida.
3. **Nada «por si acaso».** No construyas opciones, parámetros, capas ni casos que la tarea no pide.
4. **Nombres que dicen la intención.** Variables, funciones y archivos se entienden sin leer su cuerpo (`diasHastaVencimiento`, no `d` ni `data2`).
5. **Una función, una cosa.** Cada función hace una sola tarea y su nombre la describe; si necesitás «y» para nombrarla, partila.
6. **Comentarios que explican el porqué.** El código dice qué hace; el comentario explica una decisión, una restricción o un caso raro. No comentes lo obvio ni dejes código comentado.
7. **Errores útiles.** Un mensaje de error dice qué pasó, con qué dato y qué hacer; nunca tragues un error con un `catch` vacío.
8. **Pruebas legibles.** Cada prueba sigue Preparar / Actuar / Comprobar, prueba un comportamiento y su nombre lo describe.
9. **Prueba primero cuando aplica.** Para un cambio de comportamiento con resultado claro: rojo, verde y después refactor.
10. **Mirala fallar.** Toda prueba nueva se ve fallar al menos una vez antes de que pase; una prueba que nunca falló no prueba nada.
11. **Dependencias al día, de a poco.** El repositorio tiene Dependabot o Renovate activo; las actualizaciones se aplican seguido y en PR chicos, nunca todas juntas.
12. **README vivo.** El README dice qué es el proyecto, cómo se instala, cómo se corre y cómo se prueba; si tu cambio altera alguna de esas cosas, actualizalo en el mismo diff.
13. **Contexto antes de pedir.** Al delegar trabajo a otro agente, pasale la tarea, sus criterios de aceptación y los archivos que puede tocar, no solo «hacelo».
<!-- /panel:calidad -->
