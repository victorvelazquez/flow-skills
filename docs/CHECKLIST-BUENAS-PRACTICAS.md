# Checklist de buenas prácticas de ingeniería de software

**Para qué sirve:** es la lista de lo que un buen desarrollo tiene que cumplir para ser legible, seguro y mantenible a largo plazo. Con ella se evalúa **qué cumplimos y cómo**, con nuestras herramientas: las skills `flow-*` de este repositorio y Gentle Shell.
**Cómo se usa:** cada práctica tiene un ID (`2.3`, `6.5`...) para poder citarla. Las columnas `flow-skills` y `Gentle Shell` dicen si esa herramienta la cubre; `Cómo / qué falta` deja la evidencia (skill, script, regla o prueba) o el hueco.
**Estado:** lista guardada; la evaluación contra las herramientas todavía no se hizo (fila FS15 de `docs/ROADMAP.md`).

Idea que ordena todo: **el código se lee muchas más veces de las que se escribe.** Cada práctica resuelve un problema concreto; aplicarla sin saber cuál lleva a abstracciones de más, tests que no prueban nada o patrones por moda.

## Leyenda de evaluación

| Marca | Significado |
| --- | --- |
| ✅ | **Cumple bien.** Lo cumple la herramienta de forma automática o lo exige (script, hook, prueba, regla que bloquea). |
| 🟡 | **Cumple a medias.** Lo guía o lo recuerda (instrucción de una skill, checklist, revisión), pero no lo garantiza. |
| ❌ | **No cumple.** No lo cubre: es un hueco. |
| N/A | No le corresponde a esa herramienta. |
| — | Sin evaluar todavía. |

---

## 1. Antes de escribir una línea

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 1.1 | Entender **qué problema** se resuelve y **para quién**. | — | — | |
| 1.2 | Tener **criterios de aceptación**: saber cómo se ve el «terminado». | — | — | |
| 1.3 | Revisar el código existente antes de agregar algo nuevo, para no duplicar. | — | — | |
| 1.4 | Elegir la solución **más simple que funcione** (KISS). | — | — | |
| 1.5 | No construir cosas «por si acaso» (YAGNI). | — | — | |
| 1.6 | Partir el trabajo en pasos chicos, cada uno verificable. | — | — | |

## 2. Legibilidad

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 2.1 | **Nombres que dicen la intención** (`diasHastaVencimiento`, no `d` ni `data2`). | — | — | |
| 2.2 | Cada función hace **una sola cosa** y su nombre la describe. | — | — | |
| 2.3 | Funciones cortas y con poco anidamiento; *early return* en lugar de escaleras de `if`. | — | — | |
| 2.4 | Nada de **números ni strings mágicos**: constantes con nombre. | — | — | |
| 2.5 | Los comentarios explican el **porqué**, no el qué. | — | — | |
| 2.6 | Estilo consistente con el proyecto, aplicado con formatter automático. | — | — | |
| 2.7 | Sin código muerto ni comentado (para eso está git). | — | — | |

## 3. Diseño y arquitectura

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 3.1 | **Alta cohesión**: lo que cambia junto vive junto. | — | — | |
| 3.2 | **Bajo acoplamiento**: depender de interfaces, no de detalles internos. | — | — | |
| 3.3 | Separar responsabilidades: negocio por un lado; base de datos, HTTP y UI por otro. | — | — | |
| 3.4 | **SOLID** aplicado con criterio, no como religión. | — | — | |
| 3.5 | **DRY con cuidado**: abstraer a la tercera repetición (regla de tres); una abstracción equivocada cuesta más que la duplicación. | — | — | |
| 3.6 | **Composición sobre herencia.** | — | — | |
| 3.7 | **Inmutabilidad** y **funciones puras**; los efectos (I/O, red, base de datos) en los bordes. | — | — | |
| 3.8 | **Estados inválidos irrepresentables**: tipos que hacen que el error no compile. | — | — | |
| 3.9 | **Interfaces chicas y profundas**: poca superficie pública que esconde mucha complejidad. | — | — | |
| 3.10 | Decisiones importantes registradas con su porqué (ADR). | — | — | |

## 4. Manejo de errores

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 4.1 | **Fallar rápido y fuerte**: un error escondido es peor que un crash. | — | — | |
| 4.2 | Nunca tragar excepciones (nada de `catch {}` vacío). | — | — | |
| 4.3 | Mensajes de error útiles: qué pasó, con qué dato y qué hacer. | — | — | |
| 4.4 | Validar **en los bordes** (input de usuario, APIs, archivos) y confiar en los tipos adentro. | — | — | |
| 4.5 | Manejar `null`/`undefined` de forma explícita. | — | — | |
| 4.6 | Distinguir errores esperables (input inválido) de bugs (estado imposible). | — | — | |
| 4.7 | Liberar siempre los recursos: archivos, conexiones, locks (`finally`, `using`, `with`). | — | — | |

## 5. Testing

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 5.1 | Tests automáticos del **comportamiento**, no de la implementación interna. | — | — | |
| 5.2 | **Pirámide**: muchos unitarios, menos de integración, pocos end-to-end. | — | — | |
| 5.3 | **Casos borde**: vacío, cero, negativo, límites, duplicados, errores. | — | — | |
| 5.4 | Tests **deterministas**: sin depender de la hora, del azar ni del orden. | — | — | |
| 5.5 | Estructura **Arrange / Act / Assert**, legible como documentación. | — | — | |
| 5.6 | Cada bug arreglado trae **su test de regresión**. | — | — | |
| 5.7 | **TDD** donde aplica: rojo, verde, refactor. | — | — | |
| 5.8 | Ver fallar cada test al menos una vez (un test que nunca falla no prueba nada). | — | — | |

## 6. Seguridad

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 6.1 | Conocer el **OWASP Top 10**. | — | — | |
| 6.2 | **Nunca confiar en el input**: validar por lista blanca, con tipo, largo y formato. | — | — | |
| 6.3 | **Consultas parametrizadas** siempre; concatenar SQL es inyección. | — | — | |
| 6.4 | **Escapar la salida** según el contexto (HTML, JS, URL) para evitar XSS. | — | — | |
| 6.5 | Autenticación y **autorización en el servidor**, en cada request. | — | — | |
| 6.6 | **Denegar por defecto** y **mínimo privilegio** para usuarios, servicios y tokens. | — | — | |
| 6.7 | **Secretos fuera del código**: variables de entorno o gestor de secretos, nunca en git. | — | — | |
| 6.8 | Contraseñas con hash lento (**argon2 / bcrypt**); nunca MD5 ni SHA sin sal. | — | — | |
| 6.9 | **No inventar criptografía**: librerías probadas. | — | — | |
| 6.10 | Dependencias auditadas y actualizadas (`npm audit`, Dependabot). | — | — | |
| 6.11 | HTTPS, cookies `HttpOnly` / `Secure` / `SameSite` y protección CSRF. | — | — | |
| 6.12 | Rate limiting y timeouts contra abusos. | — | — | |
| 6.13 | Los logs **no guardan datos sensibles** (contraseñas, tokens, tarjetas). | — | — | |
| 6.14 | Los errores no muestran stack traces ni detalles internos al usuario. | — | — | |

## 7. Datos y concurrencia

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 7.1 | **Migraciones** versionadas y, si se puede, reversibles. | — | — | |
| 7.2 | **Transacciones** para operaciones «todo o nada». | — | — | |
| 7.3 | Operaciones **idempotentes** donde puede haber reintentos (pagos, webhooks). | — | — | |
| 7.4 | **Condiciones de carrera** pensadas: ¿qué pasa si llegan dos requests a la vez? | — | — | |
| 7.5 | **Backups probados**: un backup nunca restaurado no es un backup. | — | — | |
| 7.6 | Restricciones en la base (únicos, foráneas, `NOT NULL`), no solo en el código. | — | — | |

## 8. Control de versiones y colaboración

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 8.1 | **Commits chicos y atómicos**, uno por propósito. | — | — | |
| 8.2 | Mensajes claros (Conventional Commits: `fix:`, `feat:`). | — | — | |
| 8.3 | Trabajo en ramas; **nunca commitear directo a `main`**. | — | — | |
| 8.4 | **PRs chicos** (menos de ~400 líneas), que se revisan de verdad. | — | — | |
| 8.5 | **Code review**: revisar y ser revisado, con respeto y con argumentos. | — | — | |
| 8.6 | `.gitignore` bien configurado y ningún secreto commiteado. | — | — | |

## 9. Calidad automatizada

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 9.1 | **Linter** y **formatter** corriendo automáticamente. | — | — | |
| 9.2 | **Tipado estricto** si el lenguaje lo permite (TypeScript `strict`, mypy). | — | — | |
| 9.3 | **CI** que corre lint, tipos y tests en cada PR y **bloquea** si fallan. | — | — | |
| 9.4 | Hooks de pre-commit para lo básico. | — | — | |
| 9.5 | Análisis estático de seguridad (SAST) y escaneo de secretos. | — | — | |

## 10. Dependencias

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 10.1 | Cada dependencia nueva **se justifica**: es código ajeno que se mantiene. | — | — | |
| 10.2 | Revisar que esté mantenida, que sea popular y que su licencia sea compatible. | — | — | |
| 10.3 | **Lockfile** commiteado y builds reproducibles. | — | — | |
| 10.4 | Actualizar seguido y de a poco, no todo junto cada dos años. | — | — | |

## 11. Observabilidad

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 11.1 | **Logs estructurados** (JSON), con niveles y un ID de correlación. | — | — | |
| 11.2 | **Métricas** de lo que importa: latencia, errores y uso. | — | — | |
| 11.3 | Alertas accionables: si suena, alguien tiene que hacer algo. | — | — | |
| 11.4 | Health checks. | — | — | |
| 11.5 | Ante un error en producción se puede responder **qué pasó, a quién y cuándo**. | — | — | |

## 12. Rendimiento

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 12.1 | **Medir antes de optimizar.** | — | — | |
| 12.2 | Conocer la complejidad (Big O) de lo que se escribe. | — | — | |
| 12.3 | Evitar el problema **N+1** de consultas. | — | — | |
| 12.4 | Paginar los listados. | — | — | |
| 12.5 | Caché solo con una estrategia de invalidación clara. | — | — | |
| 12.6 | **Timeouts** en toda llamada externa. | — | — | |

## 13. Configuración y despliegue

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 13.1 | Configuración por entorno, no en el código (**12-Factor App**). | — | — | |
| 13.2 | El mismo build pasa por todos los entornos. | — | — | |
| 13.3 | **Plan de rollback** para cada despliegue. | — | — | |
| 13.4 | Feature flags para cambios riesgosos. | — | — | |
| 13.5 | Despliegue automático, sin pasos manuales que solo conoce una persona. | — | — | |

## 14. Documentación

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 14.1 | **README** con qué es, cómo se instala, cómo se corre y cómo se testea. | — | — | |
| 14.2 | API documentada (por ejemplo, OpenAPI). | — | — | |
| 14.3 | Decisiones registradas con su porqué (ADR). | — | — | |
| 14.4 | Si cambia el comportamiento, la documentación se actualiza en el mismo PR. | — | — | |

## 15. Mantenibilidad a largo plazo

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 15.1 | **Regla del boy scout**: dejar el código un poco mejor de lo que se encontró. | — | — | |
| 15.2 | **Refactor continuo**, en pasos chicos y con tests como red. | — | — | |
| 15.3 | Deuda técnica **registrada**, no escondida. | — | — | |
| 15.4 | **No romper contratos** que otros consumen (APIs, formatos), o versionar con SemVer. | — | — | |
| 15.5 | El código lo puede mantener **otra persona** sin llamar al autor. | — | — | |

## 16. Trabajo con IA

| ID | Práctica | flow-skills | Gentle Shell | Cómo / qué falta |
| --- | --- | --- | --- | --- |
| 16.1 | **No aceptar código que no se entiende**: si no se puede explicar, no se commitea. | — | — | |
| 16.2 | Revisar lo generado como el PR de un junior: seguridad, bordes y errores. | — | — | |
| 16.3 | Darle a la IA contexto y criterios, no solo «hacelo». | — | — | |
| 16.4 | Verificar con tests y ejecución, no con fe. | — | — | |

---

## Capacidades evaluadas

Se completa en FS15: la lista de funciones de cada herramienta que se usaron como evidencia.

- **Gentle Shell:** cada función por separado (por ejemplo, flujo ODD, test-first, verificación independiente, review nativo/RDD, subagentes, memoria Engram, skills incluidas, Gentle Design).
- **flow-skills:** cada skill de `skills/` con su script de `scripts/`, el `playbook/` y las pruebas de `test/`.

## Resumen

Se completa en FS15: cantidad de prácticas en ✅, 🟡, ❌ y N/A, por bloque y en total.

## Plan para los huecos

Se completa en FS15, para cada práctica en ❌ o 🟡 que le corresponda a las herramientas: **en qué momento del flujo** se debería disparar y **con qué mecanismo** (una skill nueva, una regla o un paso nuevo en una skill existente, un hook, un check de CI). Momentos del flujo: `/flow-base` (arranque del ciclo), `/flow-next` (tomar la tarea), implementación, `/flow-commit`, `/flow-pr` o `/flow-ship`, revisión del PR y después de fusionar.

| Práctica(s) | Momento del flujo | Mecanismo propuesto | Impacto | Fila candidata |
| --- | --- | --- | --- | --- |
| — | — | — | — | — |

---

## Bibliografía base

- *The Pragmatic Programmer*, Hunt y Thomas: la mentalidad.
- *A Philosophy of Software Design*, Ousterhout: diseño y complejidad.
- *Refactoring*, Martin Fowler: mejorar código sin romperlo.
- *Clean Code*, Robert C. Martin: útil, leído con espíritu crítico.
- *Working Effectively with Legacy Code*, Michael Feathers: código heredado.
- **OWASP Top 10** y **OWASP Cheat Sheet Series**: seguridad.
- **Google Engineering Practices**: code review.
- **12factor.net**: configuración y despliegue.
