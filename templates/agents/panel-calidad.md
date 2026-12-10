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
