# Checklist de buenas prácticas de ingeniería de software

**Para qué sirve:** es la lista de lo que un buen desarrollo tiene que cumplir para ser legible, seguro y mantenible a largo plazo. Con ella se evalúa **qué cumplimos y cómo**, con nuestras herramientas: las skills `flow-*` de este repositorio y Gentle Shell.
**Cómo se usa:** cada práctica tiene un ID (`2.3`, `6.5`...) para poder citarla. Las columnas `flow-skills` y `Gentle Shell` dicen si esa herramienta la cubre hoy; `Cubierta por` dice con qué mecanismo `flow-*` queda cubierta y en qué momento del flujo (el de hoy o la fila del roadmap que lo va a hacer); `Cómo / qué falta` deja la evidencia (skill, script, regla o prueba) o el hueco.
**Estado:** evaluada en FS15 (flow-skills 0.3.1 y Gentle Shell 5.2.1-1.6.0); el plan para los huecos está al final. FS65 agregó 37 prácticas al final de cada sección (y la sección 17) sin cambiar ningún ID. FS49b re-evaluó la columna `flow-skills` de las secciones 1–8 contra el código de FS16–FS66 (8 ✅, 70 🟡, 12 ❌); las secciones 9–17, `Capacidades evaluadas`, `Resumen` y `Plan para los huecos` siguen con la evaluación de FS15 hasta FS49c. La columna de Gentle Shell es informativa y no se re-evaluó: en las prácticas de FS65 queda «—».

Idea que ordena todo: **el código se lee muchas más veces de las que se escribe.** Cada práctica resuelve un problema concreto; aplicarla sin saber cuál lleva a abstracciones de más, tests que no prueban nada o patrones por moda.

## Leyenda de evaluación

| Marca | Significado |
| --- | --- |
| ✅ | **Cumple bien.** Lo cumple la herramienta de forma automática o lo exige (script, hook, prueba, regla que bloquea). |
| 🟡 | **Cumple a medias.** Lo guía o lo recuerda (instrucción de una skill, checklist, revisión), pero no lo garantiza. |
| ❌ | **No cumple.** No lo cubre: es un hueco. |
| N/A | No le corresponde a esa herramienta. |
| — | Sin evaluar todavía. |

**Criterios de la evaluación (FS15):**

- Se evalúa si la herramienta hace que **el código que desarrollamos** cumpla la práctica. Cómo están escritos los propios scripts (sus `finally`, sus timeouts, sus errores redactados) no cuenta.
- Una regla escrita en un `SKILL.md`, un prompt, el `playbook/` o una lente de revisión es 🟡, aunque diga «siempre» o «block»: solo es ✅ si un script, un hook, una prueba o un guard lo hace o lo bloquea.
- Un comando que corre a pedido y solo informa (como `/flow-check`) es 🟡: guía, pero nada impide commitear o abrir el PR sin correrlo.
- Una mención suelta (una palabra en un ejemplo) no alcanza para 🟡: hace falta un patrón o una regla.
- N/A es solo para prácticas de operación o infraestructura que esa herramienta no toca al escribir ni al entregar código.
- **La cobertura la da solo `flow-*`.** Gentle Shell es de terceros, puede cambiar en cualquier versión y no está cuando se trabaja con otro agente: su columna queda como información, y una práctica que solo cubre Gentle Shell es un hueco. `Cubierta por` nombra solo mecanismos `flow-*`, deterministas al máximo, con su fila del roadmap; `(guía)` marca lo que el mecanismo solo recuerda o revisa con juicio y no puede exigir. «Hoy» es lo que ya exige un script.
- Rutas abreviadas: `gentle-pi/` es `C:\Users\victor\AppData\Local\gentle-shell\versions\5.2.1-1.6.0\node_modules\.pnpm\gentle-pi@5.2.1_*\node_modules\gentle-pi`; `lentes` son `gentle-pi/assets/agents/review-{risk,readability,reliability,resilience}.md`, que solo se aplican cuando corre la revisión nativa (RDD), opcional y apagada por defecto.

---

## 1. Antes de escribir una línea

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 1.1 | Entender **qué problema** se resuelve y **para quién**. | 🟡 | 🟡 | FS64 · `/flow-commit`; FS29 · `/flow-next` (guía) | flow: `/flow-commit` bloquea con `task-ficha-incomplete` (`scripts/flow-commit.mjs:1222`) una fila `Pendiente` nueva sin ficha completa (`## Qué es`...); `/flow-next` exige `Entrega` (condición 1). Comprueba que la sección exista, no que el problema se entienda. GS: paso 1 y 3 de ODD (`gentle-pi/assets/orchestrator.md`, disparador «Ask»). Ninguno valida que el problema esté entendido. |
| 1.2 | Tener **criterios de aceptación**: saber cómo se ve el «terminado». | 🟡 | 🟡 | FS29 · `/flow-pr` | flow: `/flow-pr` bloquea con `criteria-unverified` (`scripts/lib/flow-pr-criteria.mjs:190`) un criterio sin evidencia, y `/flow-next` deriva los `C#`; una ficha sin criterios no bloquea. GS: `## Specs` con `S#` textuales en la ficha ODD (`orchestrator-memory.md`); `rejectUndocumentedWriterLaunch` (`gentle-pi/lib/bounded-writer-admission.ts`) exige la línea `Spec:` al delegar, pero no revisa su contenido. |
| 1.3 | Revisar el código existente antes de agregar algo nuevo, para no duplicar. | 🟡 | 🟡 | FS24 · `panel:calidad` (guía); Hoy · `/flow-commit` (aviso) | flow: regla 1 de `templates/agents/panel-calidad.md:6`; `/flow-commit` avisa `duplicate-block` (`scripts/lib/smell-rules.mjs`) solo dentro del mismo archivo. GS: paso 2 de ODD «Explore»; `assets/agents/gentle-ai-worker.md` «reuse it»; lente de legibilidad (lógica duplicada). |
| 1.4 | Elegir la solución **más simple que funcione** (KISS). | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: regla 2 de `templates/agents/panel-calidad.md:7`; ningún script la exige. GS: `orchestrator-verification.md` (avisos de sobreingeniería) y `orchestrator-tracking.md` («no gratuitous abstractions»). |
| 1.5 | No construir cosas «por si acaso» (YAGNI). | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: regla 3 de `templates/agents/panel-calidad.md:8`; ningún script la exige. GS: `orchestrator-memory.md` («never adding unrequested requirements»); el verificador marca cambios fuera de alcance. |
| 1.6 | Partir el trabajo en pasos chicos, cada uno verificable. | ✅ | 🟡 | Hoy · `/flow-pr` (`size-exceeded`) | flow: `/flow-pr` mide las líneas escritas a mano, avisa a las 450 y bloquea pasadas las 600 con `size-exceeded` (`scripts/lib/diff-size.mjs`) salvo excepción de la persona; prueba `test/flow-pr-size.test.mjs`. Que cada paso sea verificable queda en `/flow-next` (condición 4). GS: skill `work-unit-commits`; `commitSliceReport` (`gentle-pi/lib/commit-slice-signal.ts`, `SLICE_LINES = 400`) solo informa. |

## 2. Legibilidad

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 2.1 | **Nombres que dicen la intención** (`diasHastaVencimiento`, no `d` ni `data2`). | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: regla 4 de `templates/agents/panel-calidad.md:9`; los nombres no se miden con un script. GS: lente de legibilidad, `review-readability.md:22` («naming that hides intent»). |
| 2.2 | Cada función hace **una sola cosa** y su nombre la describe. | 🟡 | 🟡 | FS24 · `panel:calidad` (guía); Hoy · `/flow-commit` (aviso) | flow: regla 5 de `templates/agents/panel-calidad.md:10`; `long-function` (`scripts/lib/smell-rules.mjs`) avisa por tamaño, no por propósito. GS: solo «too complex» y listas largas de parámetros (`review-readability.md:19`). |
| 2.3 | Funciones cortas y con poco anidamiento; *early return* en lugar de escaleras de `if`. | 🟡 | ❌ | Hoy · `/flow-commit` (aviso) | flow: `long-function` y `deep-nesting` de `scripts/lib/smell-rules.mjs` (umbrales en `.flow/refactor.json`); `/flow-commit` los avisa como `code-smell` en las líneas cambiadas sin bloquear. GS: ninguna regla. |
| 2.4 | Nada de **números ni strings mágicos**: constantes con nombre. | 🟡 | 🟡 | Hoy · `/flow-commit` (aviso) | flow: `magic-number` (`scripts/lib/smell-rules.mjs`) avisa en las líneas cambiadas sin bloquear; prueba `test/flow-commit-smells.test.mjs`. GS: `review-readability.md:18` («Flag magic numbers»). |
| 2.5 | Los comentarios explican el **porqué**, no el qué. | 🟡 | ❌ | FS24 · `panel:calidad` (guía) | flow: regla 6 de `templates/agents/panel-calidad.md:11`; nada comprueba que un comentario explique el porqué. GS: nada. |
| 2.6 | Estilo consistente con el proyecto, aplicado con formatter automático. | 🟡 | ❌ | FS18 · `/flow-pr` (si el chequeo está declarado) | flow: el chequeo `format` se declara en `.flow/checks.json` (`--detect` lo propone desde `packs/node.json`); `/flow-pr` lo corre y bloquea con `checks-failed` (`scripts/lib/flow-pr-checks.mjs`). Sin el chequeo declarado no se exige; no se dispara al commitear. GS: los writers tienen prohibido correr formatters de todo el repo (`orchestrator-full-delegation.md:25`). |
| 2.7 | Sin código muerto ni comentado (para eso está git). | 🟡 | 🟡 | Hoy · `/flow-commit` (bloquea `debugger`, avisa el resto) | flow: `/flow-commit` bloquea `debugger-statement` con `code-smell-blocked` (`scripts/flow-commit.mjs:1271`) y avisa `commented-code`; el código sin uso no se detecta. GS: `review-readability.md:21` («commented-out blocks, unused imports»). |
| 2.8 | **Límite de complejidad** por función (ciclomática o cognitiva), medido con una herramienta y con un umbral acordado. | 🟡 | — | Hoy · `/flow-commit` (aviso) | flow: `long-function` y `deep-nesting` (`scripts/lib/smell-rules.mjs`) miden líneas e indentación, no complejidad ciclomática ni cognitiva, y solo avisan. |

## 3. Diseño y arquitectura

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 3.1 | **Alta cohesión**: lo que cambia junto vive junto. | 🟡 | ❌ | FS27 · playbook (guía); FS20 · `/flow-review` en alto riesgo | flow: §34 de `playbook/backend-patterns.md:4209` (un módulo por capacidad de negocio); ningún script lo comprueba. GS: nada. |
| 3.2 | **Bajo acoplamiento**: depender de interfaces, no de detalles internos. | 🟡 | ❌ | FS27 · playbook (guía); FS20 · `/flow-review` en alto riesgo | flow: §34 de `playbook/backend-patterns.md:4209` (otro módulo usa el servicio exportado, nunca su repositorio). GS: nada. |
| 3.3 | Separar responsabilidades: negocio por un lado; base de datos, HTTP y UI por otro. | 🟡 | ❌ | FS27 · playbook (guía) | flow: repositorios y §34 (el controller solo traduce HTTP) en `playbook/backend-patterns.md:1473` y `:4209`; ningún script lo comprueba. GS: nada. |
| 3.4 | **SOLID** aplicado con criterio, no como religión. | ❌ | ❌ | FS20 · `/flow-review` en alto riesgo (guía) | flow: nada; la revisión completa de `/flow-review` solo nombra el bloque 3, sin regla de SOLID. GS: nada. |
| 3.5 | **DRY con cuidado**: abstraer a la tercera repetición (regla de tres); una abstracción equivocada cuesta más que la duplicación. | 🟡 | 🟡 | Hoy · `/flow-commit` (aviso) | flow: `duplicate-block` (`scripts/lib/smell-rules.mjs`) avisa bloques repetidos en el mismo archivo; §34 (`playbook/backend-patterns.md:4209`) pide la abstracción con el segundo caso real, no la tercera. GS: `review-readability.md:20` marca lógica duplicada, pero sin regla de tres. |
| 3.6 | **Composición sobre herencia.** | ❌ | ❌ | FS20 · `/flow-review` en alto riesgo (guía) | flow: nada; la revisión completa de `/flow-review` solo nombra el bloque 3. GS: nada. |
| 3.7 | **Inmutabilidad** y **funciones puras**; los efectos (I/O, red, base de datos) en los bordes. | ❌ | ❌ | FS20 · `/flow-review` en alto riesgo (guía) | flow: nada; la revisión completa de `/flow-review` solo nombra el bloque 3. GS: nada. |
| 3.8 | **Estados inválidos irrepresentables**: tipos que hacen que el error no compile. | 🟡 | ❌ | FS27 · playbook (guía) | flow: esquemas estrictos con `z.strictObject` (`playbook/backend-patterns.md:259`) y tipos *branded* en `playbook/frontend-patterns.md`; nada lo exige. GS: nada. |
| 3.9 | **Interfaces chicas y profundas**: poca superficie pública que esconde mucha complejidad. | ❌ | ❌ | FS20 · `/flow-review` en alto riesgo (guía) | flow: nada; la revisión completa de `/flow-review` solo nombra el bloque 3. GS: nada. |
| 3.10 | Decisiones importantes registradas con su porqué (ADR). | 🟡 | 🟡 | FS25 · `/flow-pr` (aviso) | flow: `/flow-pr` avisa sin bloquear cuando el diff tiene señal de decisión y no trae ADR (`scripts/lib/flow-pr-diff-rules.mjs`); prueba `test/flow-pr-diff-rules.test.mjs`. GS: el `## Log` de la ficha ODD guarda decisiones de la tarea (`orchestrator-memory.md`), no ADR del proyecto. |
| 3.11 | **Patrones de diseño** solo donde el problema calza (estrategia, adaptador, fábrica...), nunca por moda. | 🟡 | — | FS27 · playbook (guía) | flow: §34 de `playbook/backend-patterns.md:4209` (una abstracción aparece con el segundo caso real). |
| 3.12 | Dependencias entre módulos **en una sola dirección** (de los bordes hacia el dominio) y **sin ciclos**, comprobado con una herramienta. | 🟡 | — | FS27 · playbook (guía) | flow: §34 de `playbook/backend-patterns.md:4220` (sin ciclos entre módulos); ninguna herramienta lo comprueba. |

## 4. Manejo de errores

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 4.1 | **Fallar rápido y fuerte**: un error escondido es peor que un crash. | 🟡 | ❌ | FS27 · playbook (guía); Hoy · `/flow-commit` (`empty-catch`) | flow: validación global con Zod que corta el request (`playbook/backend-patterns.md:223`); `/flow-commit` bloquea solo el caso del `catch` vacío (4.2). GS: nada. |
| 4.2 | Nunca tragar excepciones (nada de `catch {}` vacío). | ✅ | ❌ | Hoy · `/flow-commit` (`code-smell-blocked`) | flow: `/flow-commit` bloquea `empty-catch` en las líneas cambiadas con `code-smell-blocked` (`scripts/flow-commit.mjs:1271`); prueba `test/flow-commit-smells.test.mjs`. GS: nada. |
| 4.3 | Mensajes de error útiles: qué pasó, con qué dato y qué hacer. | 🟡 | ❌ | FS24 · `panel:calidad` (guía) | flow: regla 7 de `templates/agents/panel-calidad.md:12`; `playbook/error-catalog.md` §1-§2 (código, mensaje, `requestId`). GS: nada. |
| 4.4 | Validar **en los bordes** (input de usuario, APIs, archivos) y confiar en los tipos adentro. | 🟡 | ❌ | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: el patrón `json-parse-unvalidated` (`packs/node.json`) pide un veredicto por línea y `/flow-pr` bloquea con `review-missing` (`scripts/lib/flow-pr-review.mjs:20`) si falta; un veredicto `ok` lo pasa. Pipe global de Zod (`playbook/backend-patterns.md:223`). GS: nada. |
| 4.5 | Manejar `null`/`undefined` de forma explícita. | 🟡 | ❌ | FS18 · `/flow-pr` (si el chequeo está declarado) | flow: el chequeo `typecheck` que propone `packs/node.json` bloquea con `checks-failed` en `/flow-pr` cuando está declarado; sin regla propia de `null`. GS: nada. |
| 4.6 | Distinguir errores esperables (input inválido) de bugs (estado imposible). | 🟡 | ❌ | FS27 · playbook (guía) | flow: `DomainException` frente a `SYS_001`/`INFRA_*` (`playbook/error-catalog.md`). GS: nada. |
| 4.7 | Liberar siempre los recursos: archivos, conexiones, locks (`finally`, `using`, `with`). | 🟡 | ❌ | FS27 · playbook (guía) | flow: `playbook/backend-patterns.md:2046` y apagado ordenado (`playbook/backend-stack.md:675`). GS: nada. |
| 4.8 | **Resiliencia** ante fallas externas: reintentos con espera creciente y tope (solo en operaciones idempotentes), corte de circuito, degradación ordenada y apagado ordenado (dejar de aceptar trabajo, terminar lo que está en curso). | 🟡 | — | FS27 · playbook (guía) | flow: corte de circuito y reintento con espera creciente (`playbook/backend-stack.md:35`, `:476`) y apagado ordenado (`:675`); nada lo exige. |
| 4.9 | Las condiciones excepcionales **fallan cerradas**: un error al verificar un permiso, una firma o un input niega; nunca deja pasar. | ❌ | — | FS20 · `/flow-review` en alto riesgo (guía) | flow: nada; ni el playbook ni un patrón de `packs/` tienen la regla de fallar cerrado. |

## 5. Testing

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 5.1 | Tests automáticos del **comportamiento**, no de la implementación interna. | 🟡 | 🟡 | FS27 · playbook (guía) | flow: `playbook/testing-strategy.md` §1 y §12; ningún script lo comprueba. GS: `review-reliability.md:18-19`; el worker pide pruebas por la interfaz pública. |
| 5.2 | **Pirámide**: muchos unitarios, menos de integración, pocos end-to-end. | 🟡 | 🟡 | FS27 · playbook (guía) | flow: `playbook/testing-strategy.md` §2 y §13 (60/30/10); nada la exige. GS: `review-reliability.md:22`. |
| 5.3 | **Casos borde**: vacío, cero, negativo, límites, duplicados, errores. | ❌ | 🟡 | FS23a · `/flow-pr` (`fix` pide prueba) | flow: nada; `regression-test-missing` pide una prueba nueva para un `fix`, no sus casos borde. GS: `review-reliability.md:20`; principios del harness («covers the cases the rule itself names»). |
| 5.4 | Tests **deterministas**: sin depender de la hora, del azar ni del orden. | 🟡 | 🟡 | FS27 · playbook (guía) | flow: `playbook/testing-strategy.md` §1; ningún script detecta pruebas que dependan de la hora o del azar. GS: `review-reliability.md:23`; `evaluateDeliveredTestTool` (`gentle-pi/lib/delivered-test-lint.ts`) bloquea solo pruebas que leen un commit fijo o ponen `TMPDIR` dentro del repo. |
| 5.5 | Estructura **Arrange / Act / Assert**, legible como documentación. | 🟡 | ❌ | FS24 · `panel:calidad` (guía) | flow: regla 8 de `templates/agents/panel-calidad.md:13`. GS: nada. |
| 5.6 | Cada bug arreglado trae **su test de regresión**. | ✅ | 🟡 | Hoy · `/flow-pr` (`regression-test-missing`) | flow: `/flow-pr` bloquea un `fix` sin prueba nueva con `regression-test-missing` (`scripts/lib/flow-pr-diff-rules.mjs:92`) salvo `regressionException` de la persona; prueba `test/flow-pr-diff-rules.test.mjs`. GS: worker «pin with a test», `orchestrator-tracking.md` (reproducir el fallo reportado). |
| 5.7 | **TDD** donde aplica: rojo, verde, refactor. | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: regla 9 de `templates/agents/panel-calidad.md:14`; `/flow-next` paso 3 («test first when it applies»). GS: «test-first by default» en los principios del harness y `assets/support/strict-tdd.md`; no hay switch que lo exija. |
| 5.8 | Ver fallar cada test al menos una vez (un test que nunca falla no prueba nada). | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: regla 10 de `templates/agents/panel-calidad.md:15`; ningún script comprueba que la prueba haya fallado antes. GS: el worker debe reportar el RED observado y el verificador lo evalúa; ningún código lo comprueba. |
| 5.9 | **Pruebas negativas de seguridad**: acceder a un recurso ajeno, mandar input malicioso o abusar de un límite se prueba y se ve rechazado. | 🟡 | — | FS27 · playbook (guía) | flow: §33 de `playbook/backend-patterns.md:4168` pide una prueba con `Origin` ajeno; sin regla general de pruebas negativas. |
| 5.10 | **Pruebas de contrato** para lo que otros consumen (API, formato de archivo, CLI). | ❌ | — | — | flow: nada; ni el playbook ni un patrón de `packs/` piden pruebas de contrato. |
| 5.11 | Sin **datos reales** ni secretos en fixtures y datos de prueba. | 🟡 | — | Hoy · `/flow-commit` (`secret-detected`) | flow: `/flow-commit` bloquea tokens de formatos conocidos en cualquier archivo, fixtures incluidos, con `secret-detected` (`scripts/flow-commit.mjs:1205`); los datos reales de personas no se detectan. |

## 6. Seguridad

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 6.1 | Cada categoría del **OWASP Top 10** vigente (2025) tiene al menos una práctica concreta en esta lista (mapa debajo de la tabla). | 🟡 | 🟡 | FS20 · `/flow-review` en alto riesgo (guía) | flow: los patrones de `packs/node.json` llevan el ID de esta lista y la revisión completa de `/flow-review` juzga el bloque 6; ninguna regla recorre el Top 10. GS: lente de riesgo (`review-risk.md`), sin lista OWASP. Evaluada con el texto anterior («Conocer el OWASP Top 10»); el texto cambió en FS65 y la re-evalúa FS49. |
| 6.2 | **Nunca confiar en el input**: validar por lista blanca, con tipo, largo y formato. | 🟡 | ❌ | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: el patrón `json-parse-unvalidated` (`packs/node.json`) exige un veredicto; esquemas estrictos de Zod (`playbook/backend-patterns.md:259`). GS: nada. |
| 6.3 | **Consultas parametrizadas** siempre; concatenar SQL es inyección. | 🟡 | 🟡 | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: `sql-template-interpolation` y `raw-unsafe-query` (`packs/node.json`) y `ef-sql-raw-interpolation` (`packs/dotnet.json`) piden un veredicto por línea y `/flow-pr` bloquea con `review-missing` si falta; un `ok` lo pasa. GS: `review-risk.md` («SQL… built by concatenation»). |
| 6.4 | **Escapar la salida** según el contexto (HTML, JS, URL) para evitar XSS. | 🟡 | 🟡 | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: `inner-html-assignment`, `dangerously-set-inner-html` y `eval-call` (`packs/node.json`) piden un veredicto por línea; un `ok` lo pasa. GS: `review-risk.md` («HTML/DOM sinks without escaping»). |
| 6.5 | Autenticación y **autorización en el servidor**, en cada request. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr`, completa en alto riesgo | flow: tocar auth sube el riesgo y pide la revisión completa (`packs/node.json`, `scripts/flow-review.mjs`); guards en `playbook/backend-patterns.md` §6. El veredicto lo da un agente. GS: `review-risk.md` («authz enforced only in the frontend»). |
| 6.6 | **Denegar por defecto** y **mínimo privilegio** para usuarios, servicios y tokens. | 🟡 | 🟡 | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: `allow-anonymous` (`packs/dotnet.json`) pide un veredicto; guards (`playbook/backend-patterns.md:879`) y `playbook/error-catalog.md` §4. GS: `review-risk.md` (límites de privilegio). Los guards de Gentle Shell (`child-safety.ts`) limitan al agente, no al código. |
| 6.7 | **Secretos fuera del código**: variables de entorno o gestor de secretos, nunca en git. | ✅ | 🟡 | Hoy · `/flow-commit` (`secret-detected`) | flow: `/flow-commit` bloquea secretos de formatos conocidos y un `.env` con valor con `secret-detected` (`scripts/flow-commit.mjs:1205`, `scripts/lib/secret-scan.mjs`); prueba `test/flow-commit-secrets.test.mjs`. Sin detección por entropía. GS: `evaluateSensitivePathTool` (`gentle-pi/runtime/sensitive-paths.mjs`) impide que el agente lea o escriba `.env`, claves o `auth.json`, pero no revisa el diff. |
| 6.8 | Contraseñas con hash lento (**argon2 / bcrypt**); nunca MD5 ni SHA sin sal. | 🟡 | ❌ | FS27 · playbook (guía) | flow: el hash lo guarda la librería de auth, nunca a mano (`playbook/backend-patterns.md:3571`); `packs/` no tiene patrón de MD5 ni de SHA sin sal. GS: nada. |
| 6.9 | **No inventar criptografía**: librerías probadas. | 🟡 | ❌ | FS27 · playbook (guía) | flow: `playbook/error-catalog.md` §3 (nunca se emiten ni validan tokens a mano) y AES-256-GCM (`playbook/backend-stack.md:708`). GS: nada. |
| 6.10 | Dependencias auditadas y actualizadas (`npm audit`, Dependabot). | 🟡 | 🟡 | FS18 · `/flow-pr` (si el chequeo está declarado) | flow: el chequeo `security` (`npm audit` propuesto por `packs/node.json`) bloquea con `checks-failed` en `/flow-pr` cuando está declarado; `/flow-pr` bloquea una dependencia nueva sin motivo con `dependency-unjustified` (`scripts/lib/flow-pr-diff-rules.mjs:306`). GS: `review-risk.md` pide citar el escaneo, no lo corre. |
| 6.11 | HTTPS, cookies `HttpOnly` / `Secure` / `SameSite` y protección CSRF. | 🟡 | 🟡 | FS27 · playbook (guía) | flow: cookies en `playbook/api-contract.md:269`; CSRF en §33 de `playbook/backend-patterns.md:4168`; HTTPS no aparece como regla. GS: `review-risk.md` (atributos de cookies); ni HTTPS ni CSRF. |
| 6.12 | Rate limiting y timeouts contra abusos. | 🟡 | ❌ | FS27 · playbook (guía) | flow: rate limiting por endpoint (`playbook/backend-stack.md:643`); `packs/` no tiene patrón de llamada externa sin timeout. GS: nada. |
| 6.13 | Los logs **no guardan datos sensibles** (contraseñas, tokens, tarjetas). | 🟡 | ❌ | FS27 · playbook (guía) | flow: datos sensibles ofuscados en los logs (`playbook/backend-patterns.md:1757`, `:1777`). GS: nada. |
| 6.14 | Los errores no muestran stack traces ni detalles internos al usuario. | 🟡 | ❌ | FS27 · playbook (guía) | flow: un 5xx nunca expone el stack (`playbook/api-contract.md:207`, `playbook/backend-patterns.md:866`). GS: nada. |
| 6.15 | Autorización **por objeto**, no solo por ruta: cada acceso comprueba que ese usuario puede tocar ese recurso (IDOR / BOLA). | 🟡 | — | FS27 · playbook (guía) | flow: §26 permisos a nivel de recurso (`playbook/backend-patterns.md:3408`); nada lo exige. |
| 6.16 | **Aislamiento entre clientes** (multi-tenant): toda consulta se filtra por cliente y un cliente nunca ve datos de otro. | 🟡 | — | FS27 · playbook (guía) | flow: §18 multi-tenant (`playbook/backend-patterns.md:2202`) y únicos con `tenantId` (`:4034`); nada lo exige. |
| 6.17 | **Inyección más allá de SQL**: nada de armar comandos del sistema, rutas de archivo, plantillas, consultas NoSQL ni expresiones con input sin validar. | 🟡 | — | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: solo `eval-call` (`packs/node.json`) pide un veredicto; sin patrón para comandos del sistema, rutas, plantillas ni NoSQL. |
| 6.18 | No **deserializar datos no confiables** con formatos que ejecutan código (`pickle`, `yaml.load`, serialización nativa); validar contra un esquema. | 🟡 | — | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: `binary-formatter` (`packs/dotnet.json`) pide un veredicto; sin patrón para `pickle`, `yaml.load` ni Node. |
| 6.19 | **SSRF**: una URL que llega de afuera se valida contra una lista blanca de destinos; nunca se piden direcciones internas ni de metadatos. | ❌ | — | — | flow: nada; ni el playbook ni un patrón de `packs/` tienen regla de SSRF. |
| 6.20 | **Subida de archivos**: tipo comprobado por contenido, tamaño máximo, nombre generado, guardado fuera de la raíz pública y sin permiso de ejecución. | 🟡 | — | FS27 · playbook (guía) | flow: §17 subida y guardado de archivos (`playbook/backend-patterns.md:2071`); nada lo exige. |
| 6.21 | Sin **asignación masiva** ni **respuestas con campos de más**: se acepta y se devuelve solo una lista explícita de campos. | 🟡 | — | FS27 · playbook (guía) | flow: `strictObject` (`playbook/backend-patterns.md:360`) y respuestas con forma explícita (`playbook/backend-stack.md:73`). |
| 6.22 | **Configuración segura por defecto**: cabeceras de seguridad, CORS restringido, debug apagado, sin cuentas ni credenciales por defecto y nada expuesto que no haga falta. | 🟡 | — | FS27 · playbook (guía); FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: Helmet y CORS con lista blanca (`playbook/backend-stack.md:150`); `appsettings-secret` (`packs/dotnet.json`) pide un veredicto. |
| 6.23 | **Sesiones y login**: vencimiento, rotación al iniciar sesión o cambiar privilegios, cierre que invalida en el servidor, límite de intentos contra la fuerza bruta y segundo factor para cuentas con privilegios. | 🟡 | — | FS27 · playbook (guía) | flow: límite de intentos en el login (`playbook/backend-stack.md:504`) y segundo factor (`:574`); sin regla de vencimiento ni rotación de sesión. |
| 6.24 | **Modelado de amenazas** al diseñar lo sensible: qué se protege, de quién y cómo podría fallar. | ❌ | — | — | flow: nada; ni el flujo ni el playbook tienen un paso de modelado de amenazas. |
| 6.25 | **Registro de eventos de seguridad** (logins, permisos negados, cambios de privilegio) con alerta, sin datos sensibles. | 🟡 | — | FS27 · playbook (guía) | flow: `AuditLogInterceptor` (`playbook/backend-patterns.md:1216`); sin alertas ni lista de eventos de seguridad. |
| 6.26 | **Cadena de suministro**: acciones de CI fijadas por hash, scripts de instalación revisados, nombres de paquetes comprobados contra el *typosquatting* y artefactos con integridad verificada. | 🟡 | — | Hoy · `/flow-pr` (`dependency-unjustified`) | flow: `/flow-pr` bloquea una dependencia nueva sin motivo con `dependency-unjustified` (`scripts/lib/flow-pr-diff-rules.mjs:306`) y avisa si falta el lockfile; nada fija acciones de CI por hash ni detecta *typosquatting*. |
| 6.27 | **Datos personales**: recolectar el mínimo, cifrar en reposo lo sensible y tener definidos la retención y el borrado. | 🟡 | — | FS27 · playbook (guía) | flow: AES-256-GCM en campos sensibles (`playbook/backend-stack.md:708`); sin regla de mínimo, retención ni borrado. |
| 6.28 | **Rotación de secretos**: cada secreto se puede rotar sin cambiar el código, y se rota ante cualquier sospecha de fuga. | 🟡 | — | FS27 · playbook (guía) | flow: gestor de secretos con rotación automática (`playbook/backend-stack.md:274`); nada comprueba la rotación. |

**Mapa OWASP Top 10:2025 → prácticas** (lo exige la 6.1): A01 Broken Access Control → 6.5, 6.6, 6.15, 6.16, 6.19, 6.21 · A02 Security Misconfiguration → 6.22 · A03 Software Supply Chain Failures → 6.10, 6.26, 16.7 · A04 Cryptographic Failures → 6.8, 6.9, 6.11, 6.27 · A05 Injection → 6.3, 6.4, 6.17 · A06 Insecure Design → 6.24 · A07 Authentication Failures → 6.23 · A08 Software or Data Integrity Failures → 6.18, 6.26 · A09 Security Logging and Alerting Failures → 6.13, 6.25 · A10 Mishandling of Exceptional Conditions → 4.9, 6.14.

## 7. Datos y concurrencia

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 7.1 | **Migraciones** versionadas y, si se puede, reversibles. | ✅ | 🟡 | Hoy · `/flow-pr` (`migration-rollback-missing`) | flow: `/flow-pr` bloquea una migración riesgosa (`migration-drop`, `migration-rename`... de `packs/node.json` y `packs/dotnet.json`) sin su sección de rollback con `migration-rollback-missing` (`scripts/lib/flow-pr-diff-rules.mjs:397`); prueba `test/flow-pr-diff-rules.test.mjs`. Versionarlas queda en el playbook. GS: las migraciones son el ítem 1 de alto riesgo (`assets/orchestrator.md`) y piden verificación independiente, que la persona puede no correr. |
| 7.2 | **Transacciones** para operaciones «todo o nada». | 🟡 | ❌ | FS27 · playbook (guía) | flow: `$transaction` y rollback manual (`playbook/backend-patterns.md:1387`); sin patrón en `packs/`. GS: nada. |
| 7.3 | Operaciones **idempotentes** donde puede haber reintentos (pagos, webhooks). | 🟡 | ❌ | FS27 · playbook (guía) | flow: §32 idempotencia (`playbook/backend-patterns.md:4091`); nada la exige. GS: nada. |
| 7.4 | **Condiciones de carrera** pensadas: ¿qué pasa si llegan dos requests a la vez? | 🟡 | 🟡 | FS27 · playbook (guía) | flow: §28 bloqueo optimista (`playbook/backend-patterns.md:3732`). GS: concurrencia es el ítem 4 de alto riesgo y pide verificación independiente. |
| 7.5 | **Backups probados**: un backup nunca restaurado no es un backup. | 🟡 | N/A | FS27 · playbook (guía) | flow: CronJob de `pg_dump` (`playbook/infra-stack.md:632`), sin prueba de restauración. |
| 7.6 | Restricciones en la base (únicos, foráneas, `NOT NULL`), no solo en el código. | 🟡 | ❌ | FS27 · playbook (guía); Hoy · `/flow-pr` | flow: §31 (`playbook/backend-patterns.md:4034`); `migration-not-null-without-default` (`packs/node.json`) hace que `/flow-pr` pida la sección de rollback; nada exige únicos ni foráneas. GS: nada. |
| 7.7 | **Fechas** en UTC y con zona horaria explícita; se muestran en la zona del usuario. | ❌ | — | — | flow: nada; ni el playbook ni un patrón de `packs/` tienen regla de fechas en UTC. |
| 7.8 | **Dinero** en enteros (centavos) o decimal exacto, nunca en punto flotante, con redondeo explícito. | ❌ | — | — | flow: nada; solo un `Decimal` suelto en un ejemplo del playbook, sin regla. |
| 7.9 | **Texto** en UTF-8 de punta a punta, normalizado antes de comparar. | ❌ | — | — | flow: nada; ninguna regla de UTF-8 ni de normalización de texto. |
| 7.10 | **Migraciones sin corte** (expandir y después contraer) e **índices** para las consultas frecuentes. | 🟡 | — | Hoy · `/flow-pr` (`migration-rollback-missing`) | flow: `migration-rename` y `migration-type-change` (`packs/node.json`) hacen que `/flow-pr` pida la sección de rollback; no exige expandir y contraer, y no hay regla de índices. |

## 8. Control de versiones y colaboración

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 8.1 | **Commits chicos y atómicos**, uno por propósito. | 🟡 | 🟡 | FS21 · `/flow-commit` | flow: `/flow-commit` exige que cada archivo preparado caiga en una sola unidad (`coverage-mismatch`, `scripts/flow-commit.mjs:960`); que la unidad sea un solo propósito queda en `skills/flow-commit/SKILL.md`. GS: skill `work-unit-commits`. |
| 8.2 | Mensajes claros (Conventional Commits: `fix:`, `feat:`). | ✅ | 🟡 | Hoy · `/flow-commit` (`TITLE`) | flow: la regex `TITLE` (`scripts/flow-commit.mjs:32`) bloquea títulos sin `type(scope): resultado`; el scope es obligatorio y el tipo no se compara con una lista. Prueba `test/flow-commit-author-gates.test.mjs`. GS: regex en el texto de la skill `branch-pr`, sin chequeo en código. |
| 8.3 | Trabajo en ramas; **nunca commitear directo a `main`**. | ✅ | 🟡 | Hoy · `/flow-commit` (`PROTECTED_BRANCHES`) | flow: `PROTECTED_BRANCHES` (`scripts/flow-commit.mjs:21`) obliga a dar `branchName` (`protected-branch`) y el commit va a una rama nueva; `/flow-pr` corta con `unsafe-local-state`. Prueba `test/flow-commit-author-gates.test.mjs`. GS: solo texto de `branch-pr` y «never commit unless the user asks». |
| 8.4 | **PRs chicos** (menos de ~400 líneas), que se revisan de verdad. | ✅ | 🟡 | Hoy · `/flow-pr` (`size-exceeded`) | flow: `/flow-pr` mide el diff escrito a mano, avisa a las 450 líneas y bloquea pasadas las 600 con `size-exceeded` (`scripts/lib/diff-size.mjs`) salvo excepción de la persona; prueba `test/flow-pr-size.test.mjs`. GS: `commitSliceReport` solo informa; skill `chained-pr`. |
| 8.5 | **Code review**: revisar y ser revisado, con respeto y con argumentos. | 🟡 | 🟡 | FS20/FS41 · `/flow-pr` (`review-missing`) | flow: `/flow-pr` bloquea con `review-missing` (`scripts/lib/flow-pr-review.mjs:20`) hasta que cada candidato tenga veredicto, que puede dar un agente; `/flow-pr` y `/flow-ship` nunca fusionan: revisar queda en manos de la persona. GS: RDD es opcional; `warnUnreviewedDelivery` (`extensions/gentle-ai.ts:1054`) solo avisa («RDD never denies a delivery»); `judgment-day` corre a pedido. |
| 8.6 | `.gitignore` bien configurado y ningún secreto commiteado. | 🟡 | 🟡 | Hoy · `/flow-commit` (`secret-detected`) | flow: `/flow-commit` bloquea secretos del diff con `secret-detected` (`scripts/flow-commit.mjs:1205`) y avisa `env-not-ignored` (`:50`) si `.gitignore` no cubre `.env`; el resto del `.gitignore` no se revisa. GS: el guard de rutas sensibles evita que el agente toque secretos, pero no revisa lo que se commitea. |

## 9. Calidad automatizada

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 9.1 | **Linter** y **formatter** corriendo automáticamente. | 🟡 | ❌ | FS18 y FS19 · `/flow-check` en `/flow-pr` | flow: `/flow-check --run lint` y `--run format` (chequeos declarados en `.flow/checks.json`, `scripts/flow-check.mjs`) a pedido; `/flow-commit` y `/flow-pr` no lo llaman. GS: nada. |
| 9.2 | **Tipado estricto** si el lenguaje lo permite (TypeScript `strict`, mypy). | 🟡 | 🟡 | FS18 · `/flow-check` en `/flow-pr` | flow: `/flow-check --run typecheck` a pedido; `strict` en `backend-stack.md:19`. Este repo es `.mjs` sin chequeo de tipos. GS: el verificador corre typecheck o build si existe. |
| 9.3 | **CI** que corre lint, tipos y tests en cada PR y **bloquea** si fallan. | 🟡 | 🟡 | FS19 · `/flow-pr` (local); FS17 · CI | flow: pipeline de ejemplo en `infra-stack.md:1118`; `/flow-ship` le dice a la persona que espere el CI en verde; `/flow-pr` no lo mira. Este repo no tiene `.github/workflows`. GS: `branch-pr` («CI must pass»), sin chequeo. |
| 9.4 | Hooks de pre-commit para lo básico. | 🟡 | 🟡 | FS16 y FS22 · `/flow-commit` | flow: `/flow-commit` respeta los hooks (no usa `--no-verify`) pero no instala ninguno; `lint-staged` en `infra-stack.md:1083-1107`. Este repo no tiene hooks. GS: `checkDeliveryConflictMarkers` (`gentle-pi/lib/delivery-conflict-markers.ts`) bloquea solo marcas de conflicto en `git commit` del agente. |
| 9.5 | Análisis estático de seguridad (SAST) y escaneo de secretos. | ❌ | ❌ | FS16 · `/flow-commit`; FS20 · prefiltro | Ni SAST ni escaneo de secretos en ninguno de los dos. |

## 10. Dependencias

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 10.1 | Cada dependencia nueva **se justifica**: es código ajeno que se mantiene. | 🟡 | 🟡 | FS23a · `/flow-pr` | flow: `/flow-next` condición 5 lista «dependencias» como alto riesgo. GS: ítem 5 de alto riesgo; el worker evita cambiar dependencias. Ninguno pide la justificación. |
| 10.2 | Revisar que esté mantenida, que sea popular y que su licencia sea compatible. | ❌ | ❌ | FS23a · `/flow-pr` (licencia) | Nada en ninguno de los dos. |
| 10.3 | **Lockfile** commiteado y builds reproducibles. | 🟡 | ❌ | FS23a · `/flow-pr` (lockfile) | flow: `--frozen-lockfile` siempre (`infra-stack.md:174`). GS: nada. |
| 10.4 | Actualizar seguido y de a poco, no todo junto cada dos años. | 🟡 | ❌ | FS24 · `panel:calidad` (Dependabot o Renovate) (guía) | flow: Dependabot o Renovate (`backend-stack.md:31`, `frontend-stack.md:53`, `infra-stack.md:41`). GS: nada. |

## 11. Observabilidad

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 11.1 | **Logs estructurados** (JSON), con niveles y un ID de correlación. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` con el playbook (guía) | flow: Pino con `requestId` (`backend-stack.md:32`, `infra-stack.md:741`). GS: nada. |
| 11.2 | **Métricas** de lo que importa: latencia, errores y uso. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` con el playbook (guía) | flow: Prometheus en el tier 3 (`infra-stack.md:51`, `:94`), sin decir qué medir. GS: nada. |
| 11.3 | Alertas accionables: si suena, alguien tiene que hacer algo. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr` con el playbook (guía) | flow: preguntas de alertas y guardias (`flow-build/phases/phase-6-playbook.md:102-119`). GS: `review-resilience.md:20`. |
| 11.4 | Health checks. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` con el playbook (guía) | flow: `/health` y `/health/ready` (`infra-stack.md:470`, `:479`). GS: nada. |
| 11.5 | Ante un error en producción se puede responder **qué pasó, a quién y cuándo**. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` con el playbook (guía) | flow: Sentry (`backend-stack.md:30`) y `requestId` en el sobre de error (`error-catalog.md` §5). GS: nada. |
| 11.6 | **Guía de incidentes** (qué hacer cuando algo se rompe) y revisión posterior sin culpables. | — | — | — | — |

## 12. Rendimiento

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 12.1 | **Medir antes de optimizar.** | ❌ | 🟡 | FS31 · `/flow-check` (presupuestos) | flow: nada. GS: `review-resilience.md:22` («performance regressions… lack measurement»). |
| 12.2 | Conocer la complejidad (Big O) de lo que se escribe. | ❌ | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | Ninguna regla en ninguno de los dos. |
| 12.3 | Evitar el problema **N+1** de consultas. | ❌ | ❌ | FS27 · playbook; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: el playbook no lo menciona. GS: nada. |
| 12.4 | Paginar los listados. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: paginación por cursor (`backend-patterns.md` §4, `:633`; `api-contract.md:129`). GS: nada. |
| 12.5 | Caché solo con una estrategia de invalidación clara. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: caché (`backend-patterns.md` §14) e invalidación (`frontend-patterns.md`, `infra-stack.md`). GS: nada. |
| 12.6 | **Timeouts** en toda llamada externa. | 🟡 | ❌ | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: `AbortSignal.timeout` de 30 s (`frontend-stack.md:254`), `connectTimeout` (`backend-patterns.md:2421`). GS: la lente de resiliencia pide reintentos y degradación, no timeouts. |

## 13. Configuración y despliegue

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 13.1 | Configuración por entorno, no en el código (**12-Factor App**). | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `registerAs` (`backend-patterns.md` §13), `backend-stack.md:382`. GS: nada. |
| 13.2 | El mismo build pasa por todos los entornos. | ❌ | N/A | — | flow: el playbook no lo dice. |
| 13.3 | **Plan de rollback** para cada despliegue. | 🟡 | 🟡 | FS30 · `/flow-pr` (nota de rollback) | flow: tiempo máximo de rollback y estrategia (`flow-build/phases/phase-6-playbook.md:68`, `:131`). GS: `review-resilience.md:21`. |
| 13.4 | Feature flags para cambios riesgosos. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: Unleash en el tier 3 (`backend-stack.md:275`, `infra-stack.md:55`). GS: nada. |
| 13.5 | Despliegue automático, sin pasos manuales que solo conoce una persona. | 🟡 | N/A | — | flow: CI/CD con GitHub Actions (`infra-stack.md` §5). |

## 14. Documentación

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 14.1 | **README** con qué es, cómo se instala, cómo se corre y cómo se testea. | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: `/flow-build` lo genera a pedido (`phases/phase-8.md`). GS: skill `cognitive-doc-design`. Ninguno exige que exista. |
| 14.2 | API documentada (por ejemplo, OpenAPI). | 🟡 | 🟡 | FS30 · `/flow-pr` (cambio de OpenAPI) | flow: OpenAPI (`backend-patterns.md` §22, `api-contract.md:495-521`). GS: `review-reliability.md:26`; el harness pide actualizar la ayuda y la documentación de cada comando que cambia. |
| 14.3 | Decisiones registradas con su porqué (ADR). | 🟡 | 🟡 | FS25 · `/flow-pr` y `/flow-next` | Igual que 3.10. |
| 14.4 | Si cambia el comportamiento, la documentación se actualiza en el mismo PR. | 🟡 | 🟡 | FS23b · `/flow-pr` | flow: `/flow-docs-sync` planifica qué documentos tocar, a pedido; `AGENTS.md` pide cerrar la fila del roadmap en el mismo diff. `/flow-pr` no lo revisa. GS: `work-unit-commits` («Keep docs with the user-visible change») y el paso 6 de ODD. |

## 15. Mantenibilidad a largo plazo

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 15.1 | **Regla del boy scout**: dejar el código un poco mejor de lo que se encontró. | ❌ | ❌ | FS22 · `/flow-commit`; FS34 · `/flow-avance` (guía) | Ninguna regla en ninguno de los dos. |
| 15.2 | **Refactor continuo**, en pasos chicos y con tests como red. | 🟡 | 🟡 | FS22 · `/flow-commit` | flow: `/flow-refactor` a pedido, con solo dos reglas. GS: «RED, GREEN, then refactor» en los principios del harness. |
| 15.3 | Deuda técnica **registrada**, no escondida. | 🟡 | ❌ | FS22 · inventario de `/flow-debt`; FS33 | flow: `/flow-debt` guarda la deuda con handles verificados y `/flow-refactor` arma borradores; nada obliga a registrarla. GS: el `todo` vive en la sesión, no es un registro. |
| 15.4 | **No romper contratos** que otros consumen (APIs, formatos), o versionar con SemVer. | 🟡 | 🟡 | FS23b y FS30 · `/flow-pr`; FS35 · releases | flow: `/flow-commit` acepta `type(scope)!:` y `BREAKING CHANGE:` pero no lo exige; `/v1` se mantiene (`api-contract.md:511-521`). GS: romper contratos es el ítem 3 de alto riesgo y pide verificación independiente. |
| 15.5 | El código lo puede mantener **otra persona** sin llamar al autor. | ❌ | 🟡 | FS25 · ADR; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: nada. GS: `review-readability.md:22-25`. |
| 15.6 | **Diseño de API consistente**: un único formato de error y versionado explícito de los cambios incompatibles. | — | — | — | — |

## 16. Trabajo con IA

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 16.1 | **No aceptar código que no se entiende**: si no se puede explicar, no se commitea. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: la persona entrega con `/flow-commit` y revisa el PR (`AGENTS.md`, panel:entrega). GS: «Preserve human control» (`assets/orchestrator.md`). Ninguno comprueba que se entendió. |
| 16.2 | Revisar lo generado como el PR de un junior: seguridad, bordes y errores. | 🟡 | 🟡 | FS20 · `/flow-pr` exige la revisión | flow: `/flow-ship` contrasta lo que dice el agente con Git y `gh pr view`. GS: verificador independiente solo para alto riesgo (`rejectUnriskedVerifierLaunch` exige nombrar el riesgo), lentes RDD opcionales, `judgment-day` a pedido. |
| 16.3 | Darle a la IA contexto y criterios, no solo «hacelo». | 🟡 | 🟡 | FS29 · `/flow-next`; FS24 · `panel:calidad` (guía) | flow: `Resultado visible` y ficha de `/flow-next`; bloque de evidencia de `/flow-pr`. GS: `rejectUnscopedBoundedWriterDispatch` y `rejectUndocumentedWriterLaunch` bloquean delegar un writer sin superficies de edición ni `Spec:`; el trabajo que hace el agente principal no pasa por ese control. |
| 16.4 | Verificar con tests y ejecución, no con fe. | 🟡 | 🟡 | FS19 · `/flow-pr` (evidencia del árbol) | flow: `/flow-pr` no declara pruebas que no se observaron (reglas de evidencia del `SKILL.md`), pero tampoco las corre. GS: el worker reporta `<comando>: <resultado>`; nada impide cerrar sin pruebas. |
| 16.5 | Lo que el agente lee (archivos, páginas, issues, salidas de herramientas) es **dato, no instrucción** (inyección de prompt). | — | — | — | — |
| 16.6 | No pegar **secretos ni datos de clientes** en un prompt. | — | — | — | — |
| 16.7 | Verificar que un **paquete sugerido por la IA existe** y es el correcto antes de instalarlo. | — | — | — | — |

## 17. Interfaz y accesibilidad

Alineada con lo que `/flow-ui` revisa (`skills/ui-design-system/SKILL.md`, base WCAG 2.1 AA). Solo aplica a proyectos con interfaz; en los demás se evalúa N/A.

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 17.1 | Cada pantalla y componente con datos contempla sus **estados**: carga, vacío, error y éxito. | — | — | — | — |
| 17.2 | Todo se usa **con teclado**: orden de foco lógico, foco visible y sin trampas de foco. | — | — | — | — |
| 17.3 | **HTML semántico** y **etiquetas accesibles**: cada control tiene su etiqueta, cada imagen su texto alternativo, y el contenido que cambia se anuncia (`aria-live`). | — | — | — | — |
| 17.4 | **Contraste** mínimo AA (4.5:1 en texto, 3:1 en texto grande y controles) y el color nunca es la única señal. | — | — | — | — |
| 17.5 | **Responsive**: se usa en los anchos acordados sin scroll horizontal. | — | — | — | — |
| 17.6 | **Tokens de diseño**: nada de colores, espaciados ni tipografías escritos a mano. | — | — | — | — |

---

## Capacidades evaluadas

### Gentle Shell 5.2.1-1.6.0

Lo que el código obliga se marca **(código)**; lo demás es instrucción para el modelo.

- **Flujo ODD** (`assets/orchestrator*.md`): autorizar, explorar, resolver dudas, clasificar, fichas `odd/tasks/`, implementar por tarea y cerrar. Instrucción; `gentle_odd_phase` solo cambia la etiqueta del prompt.
- **Tamaño y riesgo**: pequeño o grande y los seis ítems de alto riesgo (`assets/orchestrator.md`). Instrucción; la línea `Risk:` la escribe el modelo.
- **Test-first** (`assets/support/strict-tdd.md`, worker y verificador): instrucción. **(código)** `delivered-test-lint.ts` bloquea pruebas que leen un commit fijo o un `TMPDIR` dentro del repo.
- **Verificación independiente** (`gentle-ai-verify`): **(código)** `rejectUnriskedVerifierLaunch` y `preflightVerifierLaunch` exigen un riesgo nombrado; `scripts/prepare-verifier.mjs` arma un clon aislado sin archivos sensibles. Qué revisa el verificador es instrucción.
- **Revisión nativa / RDD** (`gentle_review`, `/gentle:rdd`, binario `gentle-ai`): opcional; las cuatro lentes son prompts; el paquete no tiene compuerta de entrega (`docs/review-integration.md:15`, `:40`) y `warnUnreviewedDelivery` solo avisa.
- **Subagentes**: **(código)** `bounded-writer-admission.ts` rechaza writers sin `## Allowed edit surfaces` o sin `Spec:`; `writer-batch-admission.ts`; `execution-surface-guard.ts`. Cuándo delegar es instrucción.
- **Guards del agente** **(código)**: `child-safety.ts` y `destructive-command-guard.ts` (comandos destructivos, léxico); `runtime/sensitive-paths.mjs` (`.env`, `.ssh`, claves, `auth.json`, `secrets/`); `delivery-conflict-markers.ts` (marcas de conflicto en `git commit`); modos de permiso auto, yolo y super-yolo.
- **Commits**: `commitSliceReport` informa las ~400 líneas, no bloquea.
- **Memoria Engram**: binario incluido (Engram 3.7.2) y `bin/engram-guard` **(código)** que protege el almacén; el protocolo de guardado es instrucción.
- **`todo`** (`gentle-todo.ts`) y **`ask_user`** (`ask-user-question.ts`, `ask-user-choice.ts`): herramientas, no reglas.
- **Scratch por sesión** (`session-scratch.ts`) **(código)**: `TMPDIR` propio, limpiado al cerrar.
- **Skills incluidas** (todas texto): `gentle-ai`, `work-unit-commits`, `branch-pr`, `chained-pr`, `judgment-day` (con `rejectInvalidJudgmentDayFixDispatch` **(código)** para el formato del arreglo), `issue-creation`, `comment-writer`, `cognitive-doc-design`, `provider-defect-report`, `rdd-defect-workflow`, `skill-creator`, `skill-improver`, `skill-registry`, `tui-design`, `gentle-ui-design` y `design`.
- **Gentle Design** (`extensions/gentle-design.ts`, `assets/design-canvas`): diseños en `design/<slug>/`; no toca ninguna práctica de la lista.
- **No evaluadas por no tocar la lista:** guía, notificaciones, voz, temas, Tower, estadísticas, instaladores.

### flow-skills 0.3.1 (este repositorio)

| Skill | Runtime | Qué obliga el código | Qué queda en instrucción |
| --- | --- | --- | --- |
| `flow-base` | `scripts/flow-base.mjs` | Árbol limpio, `fetch` que tiene que funcionar, `merge --ff-only`, stash solo si la rama ya se fusionó. | — |
| `flow-next` | `skills/flow-next/SKILL.md` | — (sin script) | Condiciones de preparación (entrega, ~400 líneas, riesgo), test-first. |
| `flow-commit` | `scripts/flow-commit.mjs` | Índice vacío, regex `TITLE`, `PROTECTED_BRANCHES` → rama nueva, cobertura de unidades; respeta los hooks. | Que cada unidad sea un solo propósito. No corre pruebas, lint ni busca secretos. |
| `flow-pr` | `scripts/flow-pr.mjs`, `scripts/lib/flow-pr-*.mjs` | Rama protegida → `unsafe-local-state`; handles con TTL; diagnósticos redactados. | Evidencia de pruebas («Not run» si no hay); sin tope de tamaño, sin mirar el CI ni la documentación. |
| `flow-ship` | `skills/flow-ship/SKILL.md` | — (encadena `flow-commit` y `flow-pr`) | Nunca fusiona; esperar el CI en verde. |
| `flow-avance`, `flow-learn` | `SKILL.md` | — | Informe del roadmap; notas de estudio. No tocan la lista. |
| `flow-check` | `scripts/flow-check.mjs`, `scripts/lib/flow-check-packs.mjs`, `scripts/lib/flow-check-legacy.mjs`, `packs/*.json` | Corre los chequeos que el proyecto declara en `.flow/checks.json` sobre el alcance de git y aplica los patrones de los paquetes; sale con 1 si algo falla. | A pedido; nadie usa ese código de salida para frenar un commit o un PR. |
| `flow-check-fix` | `scripts/flow-check-fix.mjs` | Ejecuta `lint:fix`/`format` solo con `--host-approval approved`. | A pedido. |
| `flow-refactor` | `scripts/flow-refactor.mjs` | Detecta `debug-output` y `todo-marker`; arma borradores `flow-debt-draft/v1`. | A pedido. |
| `flow-debt` | `scripts/flow-debt.mjs`, `core/*.mjs`, `scripts/lib/flow-debt-*.mjs` | Registro de deuda con handles verificados; `execute` con aprobación. | Nada obliga a registrar la deuda. |
| `flow-docs-sync` | `scripts/flow-docs-sync.mjs` | Diff de componentes, rutas y dependencias contra la caché. | Escribir los documentos lo hace el agente. |
| `flow-build` | `scripts/flow-build.mjs`, `skills/flow-build/phases/` | Detección del stack para los documentos. | Fases 0-10 (problema, criterios, README, rollback...). |
| `flow-ui`, `ui-design-system` | `scripts/flow-ui.mjs` | Detección del alcance y de la guía de UI. | El juicio PASS/WARN/FAIL es del agente. |
| `flow-playbook-sync`, `flow-playbook-compare` | `scripts/flow-playbook-*.mjs` | Diff con el playbook. | Su `SKILL.md` dice que `flow-pr` lo llama al terminar, pero `flow-pr` no lo llama. |
| `flow-request` | `scripts/flow-request.mjs` | Entrega a otro repo solo con aprobación. | — |

- **`playbook/`** (8 documentos y `.agent/rules/playbook.md`): toda su evidencia es 🟡. Cubre seguridad, errores, testing, observabilidad, datos y despliegue; no cubre diseño general (3.1, 3.2, 3.4, 3.6, 3.7, 3.9), N+1, idempotencia, restricciones en la base ni CSRF.
- **`test/`** (7 archivos, `npm test`): la mayoría comprueba el texto de los `SKILL.md` y los prompts; las de comportamiento son `flow-commit-unstage`, `flow-pr-temp` y `flow-pr-update-existing`. Ninguna cubre `TITLE`, `PROTECTED_BRANCHES` ni el árbol limpio de `flow-base`, y el repo no tiene CI que las corra.

## Resumen

| Bloque | flow-skills ✅ | 🟡 | ❌ | N/A | Gentle Shell ✅ | 🟡 | ❌ | N/A |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Antes de escribir | 0 | 3 | 3 | 0 | 0 | 6 | 0 | 0 |
| 2. Legibilidad | 0 | 1 | 6 | 0 | 0 | 4 | 3 | 0 |
| 3. Diseño y arquitectura | 0 | 3 | 7 | 0 | 0 | 2 | 8 | 0 |
| 4. Manejo de errores | 0 | 6 | 1 | 0 | 0 | 0 | 7 | 0 |
| 5. Testing | 0 | 5 | 3 | 0 | 0 | 7 | 1 | 0 |
| 6. Seguridad | 0 | 13 | 1 | 0 | 0 | 8 | 6 | 0 |
| 7. Datos y concurrencia | 0 | 4 | 2 | 0 | 0 | 2 | 3 | 1 |
| 8. Control de versiones | 2 | 3 | 1 | 0 | 0 | 6 | 0 | 0 |
| 9. Calidad automatizada | 0 | 4 | 1 | 0 | 0 | 3 | 2 | 0 |
| 10. Dependencias | 0 | 3 | 1 | 0 | 0 | 1 | 3 | 0 |
| 11. Observabilidad | 0 | 5 | 0 | 0 | 0 | 1 | 4 | 0 |
| 12. Rendimiento | 0 | 3 | 3 | 0 | 0 | 1 | 5 | 0 |
| 13. Configuración y despliegue | 0 | 4 | 1 | 0 | 0 | 1 | 2 | 2 |
| 14. Documentación | 0 | 4 | 0 | 0 | 0 | 4 | 0 | 0 |
| 15. Mantenibilidad | 0 | 3 | 2 | 0 | 0 | 3 | 2 | 0 |
| 16. Trabajo con IA | 0 | 4 | 0 | 0 | 0 | 4 | 0 | 0 |
| **Total (102)** | **2** | **68** | **32** | **0** | **0** | **53** | **46** | **3** |

Las cuentas cubren las 102 prácticas evaluadas en FS15. Las 37 que agregó FS65 (139 en total) quedan sin evaluar y fuera de las cuentas hasta FS49.

**Lectura:** casi todo lo que hacemos bien está **escrito**, no **exigido**. flow-skills solo garantiza dos prácticas (8.2 y 8.3), y ninguna con prueba. Gentle Shell exige cosas sobre el agente (qué puede tocar, qué comando puede correr), no sobre el código que entrega. La mayor parte de los 🟡 de flow-skills vienen del `playbook/`: guía para el producto, sin nada que la haga cumplir.

**Cobertura con `flow-*`** (columna `Cubierta por`, contada con un script sobre las 102 filas):

| Bloque | Exigida por un script hoy | Exigida al implementar su fila | Solo guía | Hueco | N/A |
| --- | --- | --- | --- | --- | --- |
| 1. Antes de escribir | 0 | 2 | 4 | 0 | 0 |
| 2. Legibilidad | 0 | 4 | 3 | 0 | 0 |
| 3. Diseño y arquitectura | 0 | 2 | 8 | 0 | 0 |
| 4. Manejo de errores | 0 | 3 | 4 | 0 | 0 |
| 5. Testing | 0 | 3 | 5 | 0 | 0 |
| 6. Seguridad | 0 | 7 | 7 | 0 | 0 |
| 7. Datos y concurrencia | 0 | 2 | 4 | 0 | 0 |
| 8. Control de versiones | 2 | 4 | 0 | 0 | 0 |
| 9. Calidad automatizada | 0 | 5 | 0 | 0 | 0 |
| 10. Dependencias | 0 | 3 | 1 | 0 | 0 |
| 11. Observabilidad | 0 | 0 | 5 | 0 | 0 |
| 12. Rendimiento | 0 | 2 | 4 | 0 | 0 |
| 13. Configuración y despliegue | 0 | 1 | 2 | 0 | 2 |
| 14. Documentación | 0 | 3 | 1 | 0 | 0 |
| 15. Mantenibilidad | 0 | 3 | 2 | 0 | 0 |
| 16. Trabajo con IA | 0 | 2 | 2 | 0 | 0 |
| **Total (102)** | **2** | **46** | **52** | **0** | **2** |

«Exigida» incluye los avisos mecánicos (un script encuentra el problema y lo muestra en `/flow-commit` o `/flow-pr`), no solo los bloqueos. Lo que queda como guía es juicio (nombres, cohesión, diseño): lo cubren `panel:calidad` al escribir y `/flow-review` al entregar, que exige un veredicto por cada candidato pero no puede garantizar el criterio.

## Plan para los huecos

Ordenado por impacto. Todas las filas están aprobadas y en `docs/ROADMAP.md`; FS32 se parte en FS32a, FS32b y FS32c. Los proyectos .NET quedan protegidos de bloqueos falsos por FS36, y FS37 los lleva al mismo nivel que Node. Momentos del flujo: `/flow-base` (arranque del ciclo), `/flow-next` (tomar la tarea), implementación, `/flow-commit`, `/flow-pr` o `/flow-ship` y después de fusionar. Regla de todas: la exigencia vive en el **script** del comando, no en el `SKILL.md`, para no depender de que el agente obedezca.

| Fila | Momento | Mecanismo | Prácticas | Estado |
| --- | --- | --- | --- | --- |
| FS16 | `/flow-commit` | Secretos en el diff preparado: bloquea con `secret-detected`; avisa si `.gitignore` no cubre `.env` | 6.7, 8.6, 9.5 | Aprobada |
| FS17 | Cada PR de este repo | Pruebas de `TITLE`, `PROTECTED_BRANCHES` y el árbol limpio de `flow-base`; CI mínimo en Ubuntu | 8.2, 8.3, 9.3 | Aprobada |
| FS18 | `/flow-pr` | el antiguo comando de auditoría pasa a ser `/flow-check`: alcance real, códigos de salida coherentes, un esquema, recomendaciones desde la evidencia; núcleo agnóstico, comandos declarados por el proyecto y paquetes de conocimiento por lenguaje | 2.6, 4.5, 6.10, 9.1, 9.2 | Aprobada |
| FS19 | `/flow-pr` | Evidencia atada al árbol, guardada fuera de él; si está vieja se vuelve a correr, nunca bloquea por eso | 9.1, 9.3, 16.4 | Aprobada |
| FS20 | `/flow-pr` | `/flow-review`: prefiltro determinista, juicio sobre los candidatos y un veredicto por cada uno | Bloques 3, 4, 6 y 7; 8.5, 16.2 | Aprobada |
| FS29 | `/flow-next` y `/flow-pr` | Criterios de aceptación verificables en la ficha y evidencia por criterio en el PR | 1.1, 1.2, 16.3 | Aprobada |
| FS30 | `/flow-check` y `/flow-pr` | Migraciones destructivas y cambios de contrato detectados por script; nota de rollback o de migración obligatoria | 7.1, 7.6, 13.3, 14.2, 15.4 | Aprobada |
| FS21 | `/flow-commit` y `/flow-pr` | Tamaño: acumulado de la rama, aviso a 450, bloqueo a 600 con excepción `sizeException` dada por la persona | 1.6, 8.1, 8.4 | Aprobada |
| FS23a | `/flow-pr` | `fix` sin prueba, dependencias nuevas (justificación, licencia, lockfile) | 5.3, 5.6, 10.1-10.3 | Aprobada |
| FS23b | `/flow-pr` | Avisos de documentación y de migración (cambio incompatible) | 14.4, 15.4 | Aprobada |
| FS22 | `/flow-commit` | Reglas nuevas de `flow-refactor` sobre las líneas cambiadas; deuda como inventario | 2.3, 2.4, 2.7, 3.5, 4.2, 15.2, 15.3 | Aprobada |
| FS32a-c | `/flow-pr` y `/flow-base` | `/flow-ui` sin atarse a ningún proyecto (`.flow/ui.json` y la vara de cada proyecto): reglas estáticas, Playwright con axe y capturas, lista de pantallas pendientes de revisión humana y comparación visual | 5.2 | Aprobada |
| FS28 | `/flow-ship` | Encadena las compuertas, frena en la primera que bloquea y reusa la evidencia | — | Aprobada |
| FS24 | `/flow-base` | Bloques de `AGENTS.md` versionados, con `panel:calidad` (incluye Dependabot o Renovate) | 1.3-1.5, 2.1, 2.2, 2.5, 5.5, 5.7, 5.8, 10.4, 14.1 | Aprobada |
| FS33 | `/flow-check` | Excepciones con vencimiento y pruebas de cada regla de las compuertas | 15.3 | Aprobada |
| FS25 | `/flow-pr` y `/flow-next` | ADR cuando el diff muestra una decisión de diseño | 3.10, 14.3 | Aprobada |
| FS35 | `/flow-base` y después de fusionar | Releases y changelog con el mismo mecanismo en todos los proyectos | 15.4 | Aprobada |
| FS31 | `/flow-check` | Presupuestos de rendimiento (peso del bundle) | 12.1 | Aprobada |
| FS34 | `/flow-avance` | Métricas del ciclo: tamaño, compuertas que frenaron, excepciones, retrabajo, deuda | 15.1 | Aprobada |
| FS26 | `/flow-base` | Sugiere `/flow-playbook-sync` después de fusionar; corrige su descripción | — | Aprobada |
| FS27 | Implementación y `/flow-review` | Secciones nuevas del playbook: diseño, N+1, idempotencia, CSRF, restricciones en la base, restaurar backups | 3.1, 3.2, 3.7, 6.11, 7.3, 7.5, 7.6, 12.3 | Aprobada |
| FS36 | `/flow-commit` y `/flow-pr` | Compatibilidad: ninguna compuerta bloquea ni da PASS falso en un proyecto que no conoce; lo no cubierto se informa | — | Aprobada |
| FS37 | Todas las compuertas | Paquete .NET sobre el motor de FS18: soporte profundo de .NET y C# (dependencias, EF Core, Swagger, prefiltro, reglas, playbook); partida en FS37a–FS37d | 6.x, 7.1, 10.x, 15.4 | Aprobada |

Fuera del plan: 13.2 y 13.5 son de la infraestructura de cada producto.

---

## Bibliografía base

- *The Pragmatic Programmer*, Hunt y Thomas: la mentalidad.
- *A Philosophy of Software Design*, Ousterhout: diseño y complejidad.
- *Refactoring*, Martin Fowler: mejorar código sin romperlo.
- *Clean Code*, Robert C. Martin: útil, leído con espíritu crítico.
- *Working Effectively with Legacy Code*, Michael Feathers: código heredado.
- **OWASP Top 10** y **OWASP Cheat Sheet Series**: seguridad.
- **OWASP Top 10:2025** (owasp.org/Top10/2025), **OWASP API Security Top 10 2023** y **OWASP ASVS 5.0**: contra ellos se completó la sección 6 en FS65.
- **OWASP Top 10 for LLM Applications**: inyección de prompt y paquetes inventados (16.5–16.7).
- **WCAG 2.1** (nivel AA): sección 17.
- **Google Engineering Practices**: code review.
- **12factor.net**: configuración y despliegue.
