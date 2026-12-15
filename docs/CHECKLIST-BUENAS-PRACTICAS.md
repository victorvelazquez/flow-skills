# Checklist de buenas prácticas de ingeniería de software

**Para qué sirve:** es la lista de lo que un buen desarrollo tiene que cumplir para ser legible, seguro y mantenible a largo plazo. Con ella se evalúa **qué cumplimos y cómo**, con nuestras herramientas: las skills `flow-*` de este repositorio y Gentle Shell.
**Cómo se usa:** cada práctica tiene un ID (`2.3`, `6.5`...) para poder citarla. Las columnas `flow-skills` y `Gentle Shell` dicen si esa herramienta la cubre hoy; `Cubierta por` dice con qué mecanismo `flow-*` queda cubierta y en qué momento del flujo (el de hoy o la fila del roadmap que lo va a hacer); `Cómo / qué falta` deja la evidencia (skill, script, regla o prueba) o el hueco.
**Estado:** evaluada en FS15 (flow-skills 0.3.1 y Gentle Shell 5.2.1-1.6.0); el plan para los huecos está al final. FS65 agregó 37 prácticas al final de cada sección (y la sección 17) sin cambiar ningún ID. FS49b re-evaluó la columna `flow-skills` de las secciones 1–8 contra el código de FS16–FS66 (8 ✅, 70 🟡, 12 ❌) y FS49c las secciones 9–17 (1 ✅, 44 🟡, 4 ❌), con `Capacidades evaluadas` de flow-skills 0.4.0, `Resumen` de las 139 prácticas y el estado real de cada fila del `Plan para los huecos`. La columna de Gentle Shell es informativa y no se re-evaluó: en las prácticas de FS65 queda «—».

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
| 9.1 | **Linter** y **formatter** corriendo automáticamente. | 🟡 | ❌ | Hoy · `/flow-pr` (`checks-failed`, si el proyecto lo declara) | flow: `/flow-pr` corre `/flow-check` (`scripts/lib/flow-pr-checks.mjs`) y bloquea con `checks-failed` si falla un chequeo `lint` o `format` declarado en `.flow/checks.json`; sin chequeo declarado queda «no cubierto» y pasa, y al commitear no corre. GS: nada. |
| 9.2 | **Tipado estricto** si el lenguaje lo permite (TypeScript `strict`, mypy). | 🟡 | 🟡 | Hoy · `/flow-pr` (`checks-failed`, si el proyecto lo declara) | flow: `packs/node.json` propone el chequeo `typecheck` y `/flow-pr` bloquea con `checks-failed` si falla (prueba `test/flow-pr-checks.test.mjs`); nada exige `strict`, que queda en el playbook. GS: el verificador corre typecheck o build si existe. |
| 9.3 | **CI** que corre lint, tipos y tests en cada PR y **bloquea** si fallan. | 🟡 | 🟡 | FS19 · `/flow-pr` (local); FS17 · CI de este repo | flow: `/flow-pr` publica los chequeos locales como commit status (`commitStatusArgs`, `scripts/lib/flow-pr-checks.mjs:153`), pero no lee ni espera el CI del proyecto; este repo corre `npm test` en cada PR (`.github/workflows/test.yml`). Falta exigir el CI en verde. GS: `branch-pr` («CI must pass»), sin chequeo. |
| 9.4 | Hooks de pre-commit para lo básico. | 🟡 | 🟡 | Hoy · `/flow-commit` (`secret-detected`, `code-smell-blocked`) | flow: `/flow-commit` aplica sus compuertas al commitear (`scripts/flow-commit.mjs:1205`, `:1271`) y respeta los hooks del proyecto (no usa `--no-verify`), pero no instala ninguno; `lint-staged` queda en `playbook/infra-stack.md`. GS: `checkDeliveryConflictMarkers` (`gentle-pi/lib/delivery-conflict-markers.ts`) bloquea solo marcas de conflicto en `git commit` del agente. |
| 9.5 | Análisis estático de seguridad (SAST) y escaneo de secretos. | 🟡 | ❌ | Hoy · `/flow-commit` (`secret-detected`); FS20 · prefiltro de `/flow-review` | flow: `/flow-commit` bloquea secretos del diff con `secret-detected` (`scripts/lib/secret-scan.mjs`, prueba `test/flow-commit-secrets.test.mjs`); el SAST se reduce a patrones de `packs/node.json` que `/flow-pr` pide juzgar (`eval-call`, `raw-unsafe-query`) y a un chequeo `security` declarado: no hay SAST real. GS: nada. |

## 10. Dependencias

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 10.1 | Cada dependencia nueva **se justifica**: es código ajeno que se mantiene. | ✅ | 🟡 | Hoy · `/flow-pr` (`dependency-unjustified`) | flow: `/flow-pr` bloquea una dependencia nueva sin `dependencyReasons` (`scripts/lib/flow-pr-diff-rules.mjs:306`) en proyectos Node y .NET; en otro stack queda «no cubierto». Prueba `test/flow-pr-diff-rules.test.mjs`. GS: ítem 5 de alto riesgo; el worker evita cambiar dependencias, sin pedir la justificación. |
| 10.2 | Revisar que esté mantenida, que sea popular y que su licencia sea compatible. | 🟡 | ❌ | Hoy · `/flow-pr` (licencia en `## Dependencias`) | flow: `/flow-pr` lee sin red la licencia de cada dependencia nueva (del paquete instalado o del caché de NuGet) y la muestra en el cuerpo del PR; no bloquea ni juzga si es compatible, y no mira si está mantenida ni si es popular. GS: nada. |
| 10.3 | **Lockfile** commiteado y builds reproducibles. | 🟡 | ❌ | Hoy · `/flow-pr` (aviso de lockfile) | flow: si el manifiesto cambia sus dependencias sin el lockfile, `/flow-pr` lo avisa en `## Dependencias` (`scripts/lib/flow-pr-diff-rules.mjs`) sin bloquear; `--frozen-lockfile` queda en `playbook/infra-stack.md`. GS: nada. |
| 10.4 | Actualizar seguido y de a poco, no todo junto cada dos años. | 🟡 | ❌ | FS24 · `panel:calidad` (Dependabot o Renovate) (guía) | flow: regla 11 de `templates/agents/panel-calidad.md:16`; nada mide la antigüedad de las dependencias. GS: nada. |

## 11. Observabilidad

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 11.1 | **Logs estructurados** (JSON), con niveles y un ID de correlación. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: Pino con `requestId` en `playbook/backend-stack.md` y `playbook/infra-stack.md`; ningún patrón de `packs/node.json` ni compuerta lo revisa. GS: nada. |
| 11.2 | **Métricas** de lo que importa: latencia, errores y uso. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: Prometheus en el tier 3 (`playbook/infra-stack.md`), sin decir qué medir; nada lo exige. GS: nada. |
| 11.3 | Alertas accionables: si suena, alguien tiene que hacer algo. | 🟡 | 🟡 | FS9 · `playbook/`; `/flow-build` (guía) | flow: preguntas de alertas y guardias (`skills/flow-build/phases/phase-6-playbook.md:102-119`); nada lo exige. GS: `review-resilience.md:20`. |
| 11.4 | Health checks. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: `/health` y `/health/ready` en `playbook/infra-stack.md`; nada lo exige. GS: nada. |
| 11.5 | Ante un error en producción se puede responder **qué pasó, a quién y cuándo**. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: Sentry (`playbook/backend-stack.md`) y `requestId` en el sobre de error (`playbook/error-catalog.md` §5); nada lo exige. GS: nada. |
| 11.6 | **Guía de incidentes** (qué hacer cuando algo se rompe) y revisión posterior sin culpables. | 🟡 | — | FS9 · `playbook/`; `/flow-build` (guía) | flow: «Runbook de incidentes documentado» en `playbook/infra-stack.md:1639` y los runbooks de `skills/flow-build/phases/phase-7.md`; nada sobre la revisión sin culpables, y nada lo exige. |

## 12. Rendimiento

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 12.1 | **Medir antes de optimizar.** | 🟡 | 🟡 | FS31 · `/flow-check` (aviso de `budgets`) | flow: `scripts/lib/flow-check-budgets.mjs` mide el peso en gzip de lo ya construido contra los `budgets` de `.flow/checks.json` y avisa al pasarse, sin bloquear; sin build queda «no cubierto», y no mide tiempos. GS: `review-resilience.md:22` («performance regressions… lack measurement»). |
| 12.2 | Conocer la complejidad (Big O) de lo que se escribe. | ❌ | ❌ | — | flow: ninguna regla en `playbook/`, `packs/node.json` ni las skills. GS: nada. |
| 12.3 | Evitar el problema **N+1** de consultas. | 🟡 | ❌ | FS27 · `playbook/` (guía) | flow: §30 «Consultas N+1» (`playbook/backend-patterns.md:3986`); ningún script lo detecta. GS: nada. |
| 12.4 | Paginar los listados. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: paginación por cursor (`playbook/backend-patterns.md` §4, `playbook/api-contract.md`); nada lo exige. GS: nada. |
| 12.5 | Caché solo con una estrategia de invalidación clara. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: caché (`playbook/backend-patterns.md` §14) e invalidación (`playbook/frontend-patterns.md`); nada lo exige. GS: nada. |
| 12.6 | **Timeouts** en toda llamada externa. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: `AbortSignal.timeout` (`playbook/frontend-stack.md`) y `connectTimeout` (`playbook/backend-patterns.md`); `packs/node.json` no tiene un patrón de llamada sin timeout. GS: la lente de resiliencia pide reintentos y degradación, no timeouts. |

## 13. Configuración y despliegue

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 13.1 | Configuración por entorno, no en el código (**12-Factor App**). | 🟡 | ❌ | FS12 · `playbook/` (guía) | flow: `registerAs` y el entorno validado con Zod (`playbook/backend-patterns.md` §13); nada lo exige. GS: nada. |
| 13.2 | El mismo build pasa por todos los entornos. | ❌ | N/A | — | flow: ni el playbook ni las compuertas lo dicen. |
| 13.3 | **Plan de rollback** para cada despliegue. | 🟡 | 🟡 | Hoy · `/flow-pr` (`migration-rollback-missing`, solo migraciones y contratos) | flow: `/flow-pr` bloquea una migración riesgosa o un cambio de contrato sin `## Migración y rollback` (`scripts/lib/flow-pr-diff-rules.mjs:397`); el rollback de un despliegue queda en `skills/flow-build/phases/phase-6-playbook.md`. GS: `review-resilience.md:21`. |
| 13.4 | Feature flags para cambios riesgosos. | 🟡 | ❌ | FS9 · `playbook/` (guía) | flow: Unleash en el tier 3 (`playbook/backend-stack.md`, `playbook/infra-stack.md`); nada lo exige. GS: nada. |
| 13.5 | Despliegue automático, sin pasos manuales que solo conoce una persona. | 🟡 | N/A | FS35 · `/flow-base` (release); `playbook/` (guía) | flow: CI/CD con GitHub Actions (`playbook/infra-stack.md` §5); `/flow-base` instala release-please (`scripts/lib/release-setup.mjs`), que automatiza el release, no el despliegue. |

## 14. Documentación

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 14.1 | **README** con qué es, cómo se instala, cómo se corre y cómo se testea. | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: regla 12 de `templates/agents/panel-calidad.md:17`; `/flow-build` genera el README a pedido; ningún script exige que exista. GS: skill `cognitive-doc-design`. |
| 14.2 | API documentada (por ejemplo, OpenAPI). | 🟡 | 🟡 | Hoy · `/flow-pr` (`migration-rollback-missing`) | flow: el patrón `contract-openapi` (`packs/node.json`, `packs/dotnet.json`) hace que `/flow-pr` pida `## Migración y rollback` si cambia el OpenAPI; no exige que exista ni que esté al día (`playbook/api-contract.md`). GS: `review-reliability.md:26`; el harness pide actualizar la ayuda y la documentación de cada comando que cambia. |
| 14.3 | Decisiones registradas con su porqué (ADR). | 🟡 | 🟡 | FS25 · `/flow-pr` y `/flow-next` | Igual que 3.10. |
| 14.4 | Si cambia el comportamiento, la documentación se actualiza en el mismo PR. | 🟡 | 🟡 | Hoy · `/flow-pr` (aviso `docs`) | flow: `/flow-pr` avisa, sin bloquear, un `feat` o `fix` que cambia código sin tocar documentación (`scripts/lib/flow-pr-diff-rules.mjs`); `/flow-docs-sync` planifica qué documentos tocar, a pedido. GS: `work-unit-commits` («Keep docs with the user-visible change») y el paso 6 de ODD. |

## 15. Mantenibilidad a largo plazo

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 15.1 | **Regla del boy scout**: dejar el código un poco mejor de lo que se encontró. | ❌ | ❌ | FS34 · `/flow-avance` (guía) | flow: ninguna regla; `scripts/lib/smell-rules.mjs` mira solo las líneas agregadas. GS: nada. |
| 15.2 | **Refactor continuo**, en pasos chicos y con tests como red. | 🟡 | 🟡 | FS22 · `/flow-refactor` y `/flow-commit` (aviso `code-smell`) | flow: diez reglas en `scripts/lib/smell-rules.mjs` sobre las líneas cambiadas; `/flow-commit` bloquea `debugger-statement` y `empty-catch` con `code-smell-blocked` y avisa el resto; nada exige refactorizar. Pruebas `test/flow-refactor-rules.test.mjs` y `test/flow-commit-smells.test.mjs`. GS: «RED, GREEN, then refactor» en los principios del harness. |
| 15.3 | Deuda técnica **registrada**, no escondida. | 🟡 | ❌ | FS22 · `/flow-debt` y `/flow-commit` (aviso `todo-without-task`) | flow: `/flow-debt` guarda la deuda con handles verificados, `/flow-refactor` arma borradores y `todo-without-task` avisa un TODO sin tarea; nada obliga a registrarla. GS: el `todo` vive en la sesión, no es un registro. |
| 15.4 | **No romper contratos** que otros consumen (APIs, formatos), o versionar con SemVer. | 🟡 | 🟡 | Hoy · `/flow-pr` (`migration-rollback-missing`); FS35 · releases | flow: un cambio de contrato bloquea sin `## Migración y rollback`, y un cambio incompatible (`type(scope)!:` o `BREAKING CHANGE:`) sin `## Migración` solo avisa; se exige explicarlo, no versionarlo. GS: romper contratos es el ítem 3 de alto riesgo y pide verificación independiente. |
| 15.5 | El código lo puede mantener **otra persona** sin llamar al autor. | 🟡 | 🟡 | FS25 · `/flow-pr` (aviso `adr`); FS24 · `panel:calidad` (guía) | flow: ADR ante una señal de decisión y reglas 4–6 de `templates/agents/panel-calidad.md`; nada mide que otra persona pueda mantenerlo. GS: `review-readability.md:22-25`. |
| 15.6 | **Diseño de API consistente**: un único formato de error y versionado explícito de los cambios incompatibles. | 🟡 | — | FS10 · `playbook/` (guía); Hoy · `/flow-pr` (`migration-rollback-missing`) | flow: un único sobre de error en `playbook/error-catalog.md` y `/v1` en `playbook/api-contract.md`; un cambio de contrato bloquea sin la sección de rollback, pero nada comprueba el formato del error. |

## 16. Trabajo con IA

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 16.1 | **No aceptar código que no se entiende**: si no se puede explicar, no se commitea. | 🟡 | 🟡 | FS40 · `/flow-review` en `/flow-pr` (guía) | flow: un revisor sin la conversación de quien implementó juzga los candidatos (`hosts/pi/agents/flow-review.md`) y la persona entrega con `/flow-commit`; nada comprueba que se entendió. GS: «Preserve human control» (`assets/orchestrator.md`). |
| 16.2 | Revisar lo generado como el PR de un junior: seguridad, bordes y errores. | 🟡 | 🟡 | Hoy · `/flow-pr` (`review-missing`) | flow: `/flow-pr` bloquea con `review-missing` (`scripts/lib/flow-pr-review.mjs:20`) hasta que cada candidato tenga veredicto; un `ok` lo pasa. Prueba `test/flow-pr-review.test.mjs`. GS: verificador independiente solo para alto riesgo (`rejectUnriskedVerifierLaunch` exige nombrar el riesgo), lentes RDD opcionales, `judgment-day` a pedido. |
| 16.3 | Darle a la IA contexto y criterios, no solo «hacelo». | 🟡 | 🟡 | FS29 · `/flow-next` (guía); Hoy · `/flow-commit` (`task-ficha-incomplete`) | flow: `/flow-commit` bloquea una fila `Pendiente` nueva o modificada sin su ficha completa (`scripts/flow-commit.mjs:1222`, prueba `test/flow-commit-task-ficha.test.mjs`); mira las secciones, no su contenido. GS: `rejectUnscopedBoundedWriterDispatch` y `rejectUndocumentedWriterLaunch` bloquean delegar un writer sin superficies de edición ni `Spec:`; el trabajo que hace el agente principal no pasa por ese control. |
| 16.4 | Verificar con tests y ejecución, no con fe. | 🟡 | 🟡 | Hoy · `/flow-pr` (`checks-failed`, `criteria-unverified`) | flow: un `test` declarado que falla bloquea con `checks-failed`, con la evidencia atada al árbol, y `criteria-unverified` (`scripts/lib/flow-pr-criteria.mjs:190`) frena un criterio sin evidencia, que declara el agente; sin chequeo declarado no se exige. GS: el worker reporta `<comando>: <resultado>`; nada impide cerrar sin pruebas. |
| 16.5 | Lo que el agente lee (archivos, páginas, issues, salidas de herramientas) es **dato, no instrucción** (inyección de prompt). | 🟡 | — | FS8 · prompts de `hosts/pi/prompts/` (guía) | flow: los prompts tratan los argumentos como datos no confiables (`hosts/pi/prompts/flow-commit.md:6`) y `/flow-next` trata filas y fichas como datos; es solo texto y cubre la entrada de los propios comandos. |
| 16.6 | No pegar **secretos ni datos de clientes** en un prompt. | ❌ | — | — | flow: `secret-detected` protege el commit, no el prompt; ninguna regla sobre datos de clientes. |
| 16.7 | Verificar que un **paquete sugerido por la IA existe** y es el correcto antes de instalarlo. | 🟡 | — | Hoy · `/flow-pr` (`dependency-unjustified`) | flow: toda dependencia nueva lleva el motivo de la persona y se lista con su versión y su licencia; nada verifica que el paquete exista ni compara el nombre contra *typosquatting*. |

## 17. Interfaz y accesibilidad

Alineada con lo que `/flow-ui` revisa (`skills/ui-design-system/SKILL.md`, base WCAG 2.1 AA). Solo aplica a proyectos con interfaz; en los demás se evalúa N/A.

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 17.1 | Cada pantalla y componente con datos contempla sus **estados**: carga, vacío, error y éxito. | 🟡 | — | FS32a · `/flow-ui` (guía) | flow: estados requeridos en `skills/ui-design-system/SKILL.md` y `skills/flow-ui/SKILL.md`; el juicio es del agente y ningún script los detecta. |
| 17.2 | Todo se usa **con teclado**: orden de foco lógico, foco visible y sin trampas de foco. | 🟡 | — | FS32b · `/flow-ui` (guía) | flow: navegación con teclado en `skills/ui-design-system/SKILL.md`; `ui-axe` (`scripts/lib/ui-visual.mjs:131`) avisa lo que axe detecta, sin probar el orden de foco ni las trampas. |
| 17.3 | **HTML semántico** y **etiquetas accesibles**: cada control tiene su etiqueta, cada imagen su texto alternativo, y el contenido que cambia se anuncia (`aria-live`). | 🟡 | — | FS32b · `/flow-ui`; Hoy · `/flow-pr` (`ui-review-pending`) | flow: `ui-axe` (axe con WCAG AA) avisa etiquetas, textos alternativos y atributos ARIA; `/flow-pr` frena con `ui-review-pending` hasta que la persona revise las capturas, sin medir la práctica. Pruebas `test/flow-ui-run.test.mjs` y `test/flow-pr-ui.test.mjs`. |
| 17.4 | **Contraste** mínimo AA (4.5:1 en texto, 3:1 en texto grande y controles) y el color nunca es la única señal. | 🟡 | — | FS32b · `/flow-ui` (guía) | flow: `ui-axe` incluye las reglas de contraste de axe y avisa; sin configuración de UI o sin Playwright queda «no cubierto»; que el color no sea la única señal es solo texto de `skills/ui-design-system/SKILL.md`. |
| 17.5 | **Responsive**: se usa en los anchos acordados sin scroll horizontal. | 🟡 | — | FS32b · `/flow-ui`; Hoy · `/flow-pr` (`ui-review-pending`) | flow: `ui-overflow` (scroll horizontal) y `ui-touch-target` avisan en los tamaños de la configuración; `/flow-pr` frena hasta que la persona revise las capturas. Prueba `test/flow-ui-run.test.mjs`. |
| 17.6 | **Tokens de diseño**: nada de colores, espaciados ni tipografías escritos a mano. | 🟡 | — | FS32a · `/flow-ui` (aviso `ui-raw-color`) | flow: `ui-raw-color` (`scripts/lib/ui-rules.mjs`) avisa colores escritos a mano en las líneas cambiadas cuando la configuración declara tokens; no cubre espaciados ni tipografías. Prueba `test/flow-ui.test.mjs`. |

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

### flow-skills 0.4.0 (este repositorio)

| Skill | Runtime | Qué obliga el código | Qué queda en instrucción |
| --- | --- | --- | --- |
| `flow-base` | `scripts/flow-base.mjs`, `scripts/lib/agents-blocks.mjs`, `scripts/lib/release-setup.mjs` | Árbol limpio, `fetch` que tiene que funcionar, `merge --ff-only`, stash solo si la rama ya se fusionó; informa pantallas pendientes, bloques de `AGENTS.md` viejos y el permiso de release. | Insertar bloques o configurar el release, solo con confirmación. |
| `flow-next` | `skills/flow-next/SKILL.md` | — (sin script) | Puerta, condiciones de preparación (entrega, ~400 líneas, riesgo), criterios en la ficha, test-first. |
| `flow-commit` | `scripts/flow-commit.mjs`, `scripts/lib/secret-scan.mjs`, `scripts/lib/smell-rules.mjs`, `scripts/lib/task-ficha-gate.mjs` | Bloquea `index-not-empty`, `protected-branch` (rama nueva), `coverage-mismatch`, `secret-detected`, `code-smell-blocked` y `task-ficha-incomplete`; avisa `code-smell` y `env-not-ignored`; regex `TITLE`; respeta los hooks. | Que cada unidad sea un solo propósito. No corre pruebas ni lint. |
| `flow-pr` | `scripts/flow-pr.mjs`, `scripts/lib/flow-pr-*.mjs`, `scripts/lib/diff-size.mjs` | Bloquea `unsafe-local-state`, `size-exceeded`, `checks-failed`, `criteria-unverified`, `regression-test-missing`, `dependency-unjustified`, `migration-rollback-missing`, `review-missing` y `ui-review-pending`; avisa documentación, migración, ADR, lockfile y licencias. | Que la evidencia de los criterios sea cierta; no mira el CI remoto. |
| `flow-ship` | `scripts/flow-ship.mjs`, `skills/flow-ship/SKILL.md` | Dice qué etapa sigue y verifica cada una (commit con Git, PR con `gh pr view`); encadena `flow-commit` y `flow-pr`, cuyas compuertas aplican | Nunca fusiona; esperar el CI en verde. |
| `flow-review` | `scripts/flow-review.mjs`, `hosts/pi/agents/flow-review.md` | Candidatos de los patrones de `packs/`, riesgo inferido y veredicto por candidato atado al árbol, que `/flow-pr` exige. | El juicio de cada veredicto (un `ok` pasa). |
| `flow-check` | `scripts/flow-check.mjs`, `scripts/lib/flow-check-*.mjs`, `packs/node.json`, `packs/dotnet.json` | Corre los chequeos declarados en `.flow/checks.json`, presupuestos de peso y excepciones con vencimiento; `/flow-pr` frena con `checks-failed` si uno falla. | Declarar los chequeos le toca al proyecto; sin declararlos quedan «no cubiertos». |
| `flow-check-fix` | `scripts/flow-check-fix.mjs` | Ejecuta `lint:fix`/`format` solo con `--host-approval approved`. | A pedido. |
| `flow-refactor` | `scripts/flow-refactor.mjs`, `scripts/lib/smell-rules.mjs` | Diez reglas sobre las líneas cambiadas, con umbrales en `.flow/refactor.json`; arma borradores `flow-debt-draft/v1`. | A pedido; en `/flow-commit` solo dos reglas bloquean. |
| `flow-debt` | `scripts/flow-debt.mjs`, `core/*.mjs`, `scripts/lib/flow-debt-*.mjs` | Registro de deuda con handles verificados; `execute` con aprobación. | Nada obliga a registrar la deuda. |
| `flow-ui`, `ui-design-system` | `scripts/flow-ui.mjs`, `scripts/lib/ui-*.mjs` | Reglas estáticas configurables, `--run` con Playwright y axe (capturas, desborde, objetivos táctiles, comparación visual) y la lista de pantallas pendientes; `/flow-pr` frena con `ui-review-pending`. | Estados, foco y el juicio PASS/WARN/FAIL son del agente. |
| `flow-avance`, `flow-learn` | `SKILL.md` | — | Informe del roadmap; notas de estudio. No tocan la lista. |
| `flow-docs-sync` | `scripts/flow-docs-sync.mjs` | Diff de componentes, rutas y dependencias contra la caché. | Escribir los documentos lo hace el agente. |
| `flow-build` | `scripts/flow-build.mjs`, `skills/flow-build/phases/` | Detección del stack para los documentos. | Fases 0-10 (problema, criterios, README, rollback...). |
| `flow-playbook-sync`, `flow-playbook-compare` | `scripts/flow-playbook-*.mjs` | Diff con el playbook. | `/flow-base` lo sugiere después de fusionar; nunca lo llama `/flow-pr`. |
| `flow-request` | `scripts/flow-request.mjs` | Entrega a otro repo solo con aprobación. | — |

- **`playbook/`** (8 documentos y `.agent/rules/playbook.md`): toda su evidencia es 🟡. Desde FS27 cubre también diseño de módulos, N+1, idempotencia, CSRF, restricciones en la base y restaurar backups; sigue sin decir nada de Big O ni de usar el mismo build en todos los entornos.
- **`test/`** (44 archivos, `npm test`): pruebas de comportamiento de cada compuerta de `/flow-commit`, `/flow-pr`, `/flow-review`, `/flow-check`, `/flow-ui` y `/flow-base`, y pruebas de texto de las skills sin script; `test/checklist-evidence.test.mjs` comprueba las citas de este documento. El CI (`.github/workflows/test.yml`) las corre en cada PR.

## Resumen

| Bloque | flow-skills ✅ | 🟡 | ❌ | N/A | Gentle Shell ✅ | 🟡 | ❌ | N/A | — |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1. Antes de escribir | 1 | 5 | 0 | 0 | 0 | 6 | 0 | 0 | 0 |
| 2. Legibilidad | 0 | 8 | 0 | 0 | 0 | 4 | 3 | 0 | 1 |
| 3. Diseño y arquitectura | 0 | 8 | 4 | 0 | 0 | 2 | 8 | 0 | 2 |
| 4. Manejo de errores | 1 | 7 | 1 | 0 | 0 | 0 | 7 | 0 | 2 |
| 5. Testing | 1 | 8 | 2 | 0 | 0 | 7 | 1 | 0 | 3 |
| 6. Seguridad | 1 | 25 | 2 | 0 | 0 | 8 | 6 | 0 | 14 |
| 7. Datos y concurrencia | 1 | 6 | 3 | 0 | 0 | 2 | 3 | 1 | 4 |
| 8. Control de versiones | 3 | 3 | 0 | 0 | 0 | 6 | 0 | 0 | 0 |
| 9. Calidad automatizada | 0 | 5 | 0 | 0 | 0 | 3 | 2 | 0 | 0 |
| 10. Dependencias | 1 | 3 | 0 | 0 | 0 | 1 | 3 | 0 | 0 |
| 11. Observabilidad | 0 | 6 | 0 | 0 | 0 | 1 | 4 | 0 | 1 |
| 12. Rendimiento | 0 | 5 | 1 | 0 | 0 | 1 | 5 | 0 | 0 |
| 13. Configuración y despliegue | 0 | 4 | 1 | 0 | 0 | 1 | 2 | 2 | 0 |
| 14. Documentación | 0 | 4 | 0 | 0 | 0 | 4 | 0 | 0 | 0 |
| 15. Mantenibilidad | 0 | 5 | 1 | 0 | 0 | 3 | 2 | 0 | 1 |
| 16. Trabajo con IA | 0 | 6 | 1 | 0 | 0 | 4 | 0 | 0 | 3 |
| 17. Interfaz y accesibilidad | 0 | 6 | 0 | 0 | 0 | 0 | 0 | 0 | 6 |
| **Total (139)** | **9** | **114** | **16** | **0** | **0** | **53** | **46** | **3** | **37** |

Las cuentas de `flow-skills` cubren las 139 prácticas, re-evaluadas contra el código en FS49b (bloques 1–8) y FS49c (bloques 9–17). La columna de Gentle Shell es informativa y conserva la evaluación de FS15: las 37 prácticas que sumó FS65 quedan «—».

**Lectura:** flow-skills ya **exige** nueve prácticas con un script que bloquea —pasos chicos y verificables (1.6), `catch` vacío (4.2), `fix` sin prueba (5.6), secretos (6.7), migraciones sin rollback (7.1), Conventional Commits (8.2), nada directo a `main` (8.3), PR chicos (8.4) y dependencias sin justificar (10.1)—, todas con prueba. Casi todo el resto es 🟡 porque la compuerta existe pero un veredicto `ok` o un chequeo sin declarar la pasa, o porque la práctica vive en el `playbook/` o en una skill. Quedan 16 ❌: 3.4, 3.6, 3.7, 3.9, 4.9, 5.3, 5.10, 6.19, 6.24, 7.7, 7.8, 7.9, 12.2, 13.2, 15.1 y 16.6.

**Cobertura con `flow-*`** (columna `Cubierta por`, contada con un script sobre las 139 filas):

| Bloque | Un script la exige o la avisa hoy | Guía o comando a pedido | Sin mecanismo |
| --- | --- | --- | --- |
| 1. Antes de escribir | 2 | 4 | 0 |
| 2. Legibilidad | 5 | 3 | 0 |
| 3. Diseño y arquitectura | 1 | 11 | 0 |
| 4. Manejo de errores | 2 | 7 | 0 |
| 5. Testing | 2 | 8 | 1 |
| 6. Seguridad | 2 | 24 | 2 |
| 7. Datos y concurrencia | 3 | 4 | 3 |
| 8. Control de versiones | 4 | 2 | 0 |
| 9. Calidad automatizada | 4 | 1 | 0 |
| 10. Dependencias | 3 | 1 | 0 |
| 11. Observabilidad | 0 | 6 | 0 |
| 12. Rendimiento | 0 | 5 | 1 |
| 13. Configuración y despliegue | 1 | 3 | 1 |
| 14. Documentación | 2 | 2 | 0 |
| 15. Mantenibilidad | 2 | 4 | 0 |
| 16. Trabajo con IA | 4 | 2 | 1 |
| 17. Interfaz y accesibilidad | 2 | 4 | 0 |
| **Total (139)** | **39** | **91** | **9** |

«Un script la exige o la avisa hoy» es la fila que empieza con `Hoy`: incluye los avisos mecánicos (un script encuentra el problema y lo muestra en `/flow-commit` o `/flow-pr`), no solo los bloqueos. Lo que queda como guía es juicio (nombres, cohesión, diseño) o el `playbook/`: lo cubren `panel:calidad` al escribir y `/flow-review` al entregar, que exige un veredicto por cada candidato pero no puede garantizar el criterio.

## Plan para los huecos

Ordenado por impacto, como lo aprobó la persona en FS15; el estado es el de su fila en `docs/ROADMAP.md` (14-dic); FS32 se parte en FS32a, FS32b y FS32c. Los proyectos .NET quedan protegidos de bloqueos falsos por FS36, y FS37 los lleva al mismo nivel que Node. Momentos del flujo: `/flow-base` (arranque del ciclo), `/flow-next` (tomar la tarea), implementación, `/flow-commit`, `/flow-pr` o `/flow-ship` y después de fusionar. Regla de todas: la exigencia vive en el **script** del comando, no en el `SKILL.md`, para no depender de que el agente obedezca.

| Fila | Momento | Mecanismo | Prácticas | Estado |
| --- | --- | --- | --- | --- |
| FS16 | `/flow-commit` | Secretos en el diff preparado: bloquea con `secret-detected`; avisa si `.gitignore` no cubre `.env` | 6.7, 8.6, 9.5 | Completada |
| FS17 | Cada PR de este repo | Pruebas de `TITLE`, `PROTECTED_BRANCHES` y el árbol limpio de `flow-base`; CI mínimo en Ubuntu | 8.2, 8.3, 9.3 | Completada |
| FS18 | `/flow-pr` | el antiguo comando de auditoría pasa a ser `/flow-check`: alcance real, códigos de salida coherentes, un esquema, recomendaciones desde la evidencia; núcleo agnóstico, comandos declarados por el proyecto y paquetes de conocimiento por lenguaje | 2.6, 4.5, 6.10, 9.1, 9.2 | Completada |
| FS19 | `/flow-pr` | Evidencia atada al árbol, guardada fuera de él; si está vieja se vuelve a correr, nunca bloquea por eso | 9.1, 9.3, 16.4 | Completada |
| FS20 | `/flow-pr` | `/flow-review`: prefiltro determinista, juicio sobre los candidatos y un veredicto por cada uno | Bloques 3, 4, 6 y 7; 8.5, 16.2 | Completada |
| FS29 | `/flow-next` y `/flow-pr` | Criterios de aceptación verificables en la ficha y evidencia por criterio en el PR | 1.1, 1.2, 16.3 | Completada |
| FS30 | `/flow-check` y `/flow-pr` | Migraciones destructivas y cambios de contrato detectados por script; nota de rollback o de migración obligatoria | 7.1, 7.6, 13.3, 14.2, 15.4 | Completada |
| FS21 | `/flow-commit` y `/flow-pr` | Tamaño: acumulado de la rama, aviso a 450, bloqueo a 600 con excepción `sizeException` dada por la persona | 1.6, 8.1, 8.4 | Completada |
| FS23a | `/flow-pr` | `fix` sin prueba, dependencias nuevas (justificación, licencia, lockfile) | 5.3, 5.6, 10.1-10.3 | Completada |
| FS23b | `/flow-pr` | Avisos de documentación y de migración (cambio incompatible) | 14.4, 15.4 | Completada |
| FS22 | `/flow-commit` | Reglas nuevas de `flow-refactor` sobre las líneas cambiadas; deuda como inventario | 2.3, 2.4, 2.7, 3.5, 4.2, 15.2, 15.3 | Completada |
| FS32a-c | `/flow-pr` y `/flow-base` | `/flow-ui` sin atarse a ningún proyecto (`.flow/ui.json` y la vara de cada proyecto): reglas estáticas, Playwright con axe y capturas, lista de pantallas pendientes de revisión humana y comparación visual | 5.2 | Completada |
| FS28 | `/flow-ship` | Encadena las compuertas, frena en la primera que bloquea y reusa la evidencia | — | Completada |
| FS24 | `/flow-base` | Bloques de `AGENTS.md` versionados, con `panel:calidad` (incluye Dependabot o Renovate) | 1.3-1.5, 2.1, 2.2, 2.5, 5.5, 5.7, 5.8, 10.4, 14.1 | Completada |
| FS33 | `/flow-check` | Excepciones con vencimiento y pruebas de cada regla de las compuertas | 15.3 | Completada |
| FS25 | `/flow-pr` y `/flow-next` | ADR cuando el diff muestra una decisión de diseño | 3.10, 14.3 | Completada |
| FS35 | `/flow-base` y después de fusionar | Releases y changelog con el mismo mecanismo en todos los proyectos | 15.4 | Completada |
| FS31 | `/flow-check` | Presupuestos de rendimiento (peso del bundle) | 12.1 | Completada |
| FS34 | `/flow-avance` | Métricas del ciclo: tamaño, compuertas que frenaron, excepciones, retrabajo, deuda | 15.1 | Bloqueada |
| FS26 | `/flow-base` | Sugiere `/flow-playbook-sync` después de fusionar; corrige su descripción | — | Completada |
| FS27 | Implementación y `/flow-review` | Secciones nuevas del playbook: diseño, N+1, idempotencia, CSRF, restricciones en la base, restaurar backups | 3.1, 3.2, 3.7, 6.11, 7.3, 7.5, 7.6, 12.3 | Completada |
| FS36 | `/flow-commit` y `/flow-pr` | Compatibilidad: ninguna compuerta bloquea ni da PASS falso en un proyecto que no conoce; lo no cubierto se informa | — | Completada |
| FS37 | Todas las compuertas | Paquete .NET sobre el motor de FS18: soporte profundo de .NET y C# (dependencias, EF Core, Swagger, prefiltro, reglas, playbook); partida en FS37a–FS37d | 6.x, 7.1, 10.x, 15.4 | Completada |

Fuera del plan: 13.2 y 13.5 son de la infraestructura de cada producto. De los 16 ❌ que quedan (ver `Resumen`), solo 15.1 tiene fila (FS34, `Bloqueada`); el resto no tiene fila y crearla es decisión de la persona.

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
