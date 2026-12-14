# Checklist de buenas prácticas de ingeniería de software

**Para qué sirve:** es la lista de lo que un buen desarrollo tiene que cumplir para ser legible, seguro y mantenible a largo plazo. Con ella se evalúa **qué cumplimos y cómo**, con nuestras herramientas: las skills `flow-*` de este repositorio y Gentle Shell.
**Cómo se usa:** cada práctica tiene un ID (`2.3`, `6.5`...) para poder citarla. Las columnas `flow-skills` y `Gentle Shell` dicen si esa herramienta la cubre hoy; `Cubierta por` dice con qué mecanismo `flow-*` queda cubierta y en qué momento del flujo (el de hoy o la fila del roadmap que lo va a hacer); `Cómo / qué falta` deja la evidencia (skill, script, regla o prueba) o el hueco.
**Estado:** evaluada en FS15 (flow-skills 0.3.1 y Gentle Shell 5.2.1-1.6.0); el plan para los huecos está al final. FS65 agregó 37 prácticas al final de cada sección (y la sección 17) sin cambiar ningún ID: quedan sin evaluar («—») hasta FS49.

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
| 1.1 | Entender **qué problema** se resuelve y **para quién**. | 🟡 | 🟡 | FS29 · `/flow-next` (guía) | flow: `/flow-next` exige que la fila tenga `Entrega` y `Resultado visible` (`skills/flow-next/SKILL.md`, condición 1); `flow-build/phases/phase-1.md` relevan problema y usuarios. GS: paso 1 y 3 de ODD (`gentle-pi/assets/orchestrator.md`, disparador «Ask»). Ninguno valida que el problema esté entendido. |
| 1.2 | Tener **criterios de aceptación**: saber cómo se ve el «terminado». | 🟡 | 🟡 | FS29 · `/flow-next` y `/flow-pr` | flow: campo `Resultado visible` de `AGENTS.md` (panel:tareas); escenarios Gherkin de `flow-build/phases/phase-10.md`; `acceptanceCriteria` en los borradores de `flow-debt`. GS: `## Specs` con `S#` textuales en la ficha ODD (`orchestrator-memory.md`); `rejectUndocumentedWriterLaunch` (`gentle-pi/lib/bounded-writer-admission.ts`) exige la línea `Spec:` al delegar, pero no revisa su contenido. |
| 1.3 | Revisar el código existente antes de agregar algo nuevo, para no duplicar. | ❌ | 🟡 | FS24 · `panel:calidad`; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: nada; `flow-build/phases/phase-0.md` analiza el código para documentarlo, no para evitar duplicar. GS: paso 2 de ODD «Explore»; `assets/agents/gentle-ai-worker.md` «reuse it»; lente de legibilidad (lógica duplicada). |
| 1.4 | Elegir la solución **más simple que funcione** (KISS). | ❌ | 🟡 | FS24 · `panel:calidad`; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: nada. GS: `orchestrator-verification.md` (avisos de sobreingeniería) y `orchestrator-tracking.md` («no gratuitous abstractions»). |
| 1.5 | No construir cosas «por si acaso» (YAGNI). | ❌ | 🟡 | FS24 · `panel:calidad`; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: nada. GS: `orchestrator-memory.md` («never adding unrequested requirements»); el verificador marca cambios fuera de alcance. |
| 1.6 | Partir el trabajo en pasos chicos, cada uno verificable. | 🟡 | 🟡 | FS21 · `/flow-commit` y `/flow-pr` | flow: `/flow-next` condición 4 («unas 400 líneas, un área»), `AGENTS.md` (ciclo: tope 450/600 líneas), una tarea = un PR. Ningún script mide el tamaño. GS: skill `work-unit-commits`; `commitSliceReport` (`gentle-pi/lib/commit-slice-signal.ts`, `SLICE_LINES = 400`) solo informa. |

## 2. Legibilidad

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 2.1 | **Nombres que dicen la intención** (`diasHastaVencimiento`, no `d` ni `data2`). | ❌ | 🟡 | FS24 · `panel:calidad`; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: nada. GS: lente de legibilidad, `review-readability.md:22` («naming that hides intent»). |
| 2.2 | Cada función hace **una sola cosa** y su nombre la describe. | ❌ | 🟡 | FS24 · `panel:calidad`; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: nada. GS: solo «too complex» y listas largas de parámetros (`review-readability.md:19`). |
| 2.3 | Funciones cortas y con poco anidamiento; *early return* en lugar de escaleras de `if`. | ❌ | ❌ | FS22 · `/flow-commit` | flow: `RULES` de `scripts/lib/smell-rules.mjs` tiene `long-function` y `deep-nesting` (anidamiento por indentación, umbrales en `.flow/refactor.json`), que `/flow-commit` avisa en las líneas cambiadas sin bloquear. Marca sin re-evaluar: FS49a corrigió la cita y FS49b la re-evalúa. GS: ninguna regla. |
| 2.4 | Nada de **números ni strings mágicos**: constantes con nombre. | ❌ | 🟡 | FS22 · `/flow-commit` | flow: `flow-refactor` no los detecta. GS: `review-readability.md:18` («Flag magic numbers»). |
| 2.5 | Los comentarios explican el **porqué**, no el qué. | ❌ | ❌ | FS24 · `panel:calidad`; FS20 · `/flow-review` en `/flow-pr` (guía) | Ninguna regla en ninguno de los dos (`comment-writer` de GS es para comentarios de PR e issues, no de código). |
| 2.6 | Estilo consistente con el proyecto, aplicado con formatter automático. | 🟡 | ❌ | FS18 · `/flow-check` en `/flow-pr` | flow: el chequeo `format` se declara en `.flow/checks.json` (`--detect` lo propone desde `packs/node.json` o la detección anterior) y `/flow-check --run format` lo corre a pedido; `/flow-check-fix` lo aplica con aprobación. No se dispara al commitear. GS: los writers tienen prohibido correr formatters de todo el repo (`orchestrator-full-delegation.md:25`). |
| 2.7 | Sin código muerto ni comentado (para eso está git). | ❌ | 🟡 | FS22 · `/flow-commit` | flow: `flow-refactor` detecta `console.log`/`debugger` y `TODO`, no código comentado ni sin uso. GS: `review-readability.md:21` («commented-out blocks, unused imports»). |
| 2.8 | **Límite de complejidad** por función (ciclomática o cognitiva), medido con una herramienta y con un umbral acordado. | — | — | — | — |

## 3. Diseño y arquitectura

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 3.1 | **Alta cohesión**: lo que cambia junto vive junto. | ❌ | ❌ | FS20 · `/flow-review` en `/flow-pr`; FS27 · playbook (guía) | Ninguna regla en ninguno de los dos. |
| 3.2 | **Bajo acoplamiento**: depender de interfaces, no de detalles internos. | ❌ | ❌ | FS20 · `/flow-review` en `/flow-pr`; FS27 · playbook (guía) | Ninguna regla en ninguno de los dos. |
| 3.3 | Separar responsabilidades: negocio por un lado; base de datos, HTTP y UI por otro. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `playbook/backend-patterns.md` §9-§11 (repositorios, `PrismaService`). GS: nada. |
| 3.4 | **SOLID** aplicado con criterio, no como religión. | ❌ | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | Ninguna regla en ninguno de los dos. |
| 3.5 | **DRY con cuidado**: abstraer a la tercera repetición (regla de tres); una abstracción equivocada cuesta más que la duplicación. | ❌ | 🟡 | FS22 · `/flow-commit` (bloques duplicados); FS20 | flow: nada. GS: `review-readability.md:20` marca lógica duplicada, pero sin regla de tres. |
| 3.6 | **Composición sobre herencia.** | ❌ | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: solo «Composición de esquemas» de Zod (`backend-patterns.md:325`), no es esta práctica. GS: nada. |
| 3.7 | **Inmutabilidad** y **funciones puras**; los efectos (I/O, red, base de datos) en los bordes. | ❌ | ❌ | FS20 · `/flow-review` en `/flow-pr`; FS27 · playbook (guía) | Ninguna regla; en el playbook solo hay `readonly` sueltos en ejemplos. |
| 3.8 | **Estados inválidos irrepresentables**: tipos que hacen que el error no compile. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: esquemas Zod estrictos (`backend-patterns.md`) y tipos *branded* (`frontend-patterns.md:1652`). GS: nada. |
| 3.9 | **Interfaces chicas y profundas**: poca superficie pública que esconde mucha complejidad. | ❌ | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | Ninguna regla en ninguno de los dos. |
| 3.10 | Decisiones importantes registradas con su porqué (ADR). | 🟡 | 🟡 | FS25 · `/flow-pr` y `/flow-next` | flow: formato de ADR en `playbook/.agent/rules/playbook.md`; `flow-build` no tiene paso de ADR. GS: el `## Log` de la ficha ODD guarda decisiones de la tarea (`orchestrator-memory.md`), no ADR del proyecto. |
| 3.11 | **Patrones de diseño** solo donde el problema calza (estrategia, adaptador, fábrica...), nunca por moda. | — | — | — | — |
| 3.12 | Dependencias entre módulos **en una sola dirección** (de los bordes hacia el dominio) y **sin ciclos**, comprobado con una herramienta. | — | — | — | — |

## 4. Manejo de errores

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 4.1 | **Fallar rápido y fuerte**: un error escondido es peor que un crash. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: validación global con Zod que corta el request (`backend-patterns.md:223`). GS: nada. |
| 4.2 | Nunca tragar excepciones (nada de `catch {}` vacío). | 🟡 | ❌ | FS22 · `/flow-commit` (bloquea) | flow: solo un ejemplo que registra y relanza (`backend-patterns.md:854-856`); ni regla ni detección en `flow-refactor`. GS: nada. |
| 4.3 | Mensajes de error útiles: qué pasó, con qué dato y qué hacer. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr`; FS24 · `panel:calidad` (guía) | flow: `playbook/error-catalog.md` §1-§2 (código, mensaje, `requestId`). GS: nada. |
| 4.4 | Validar **en los bordes** (input de usuario, APIs, archivos) y confiar en los tipos adentro. | 🟡 | ❌ | FS20 · prefiltro de `/flow-review` en `/flow-pr` (`JSON.parse` sin validar) | flow: pipe global de Zod (`backend-patterns.md:223`), `VAL_001` (`error-catalog.md` §5). GS: nada. |
| 4.5 | Manejar `null`/`undefined` de forma explícita. | ❌ | ❌ | FS18 · `/flow-check` en `/flow-pr` (tipos) | Ninguna regla en ninguno de los dos. |
| 4.6 | Distinguir errores esperables (input inválido) de bugs (estado imposible). | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `DomainException` frente a `SYS_001`/`INFRA_*` (`error-catalog.md`). GS: nada. |
| 4.7 | Liberar siempre los recursos: archivos, conexiones, locks (`finally`, `using`, `with`). | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `backend-patterns.md:2046` y apagado ordenado (`backend-stack.md:675`). GS: nada. |
| 4.8 | **Resiliencia** ante fallas externas: reintentos con espera creciente y tope (solo en operaciones idempotentes), corte de circuito, degradación ordenada y apagado ordenado (dejar de aceptar trabajo, terminar lo que está en curso). | — | — | — | — |
| 4.9 | Las condiciones excepcionales **fallan cerradas**: un error al verificar un permiso, una firma o un input niega; nunca deja pasar. | — | — | — | — |

## 5. Testing

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 5.1 | Tests automáticos del **comportamiento**, no de la implementación interna. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `playbook/testing-strategy.md` §1 y §12. GS: `review-reliability.md:18-19`; el worker pide pruebas por la interfaz pública. |
| 5.2 | **Pirámide**: muchos unitarios, menos de integración, pocos end-to-end. | 🟡 | 🟡 | FS32 · `/flow-pr` (pruebas de navegador); FS20 | flow: `testing-strategy.md` §2 y §13 (60/30/10). GS: `review-reliability.md:22`. |
| 5.3 | **Casos borde**: vacío, cero, negativo, límites, duplicados, errores. | ❌ | 🟡 | FS23a · `/flow-pr` (`fix` pide prueba) | flow: solo estados borde de UI en `skills/ui-design-system`. GS: `review-reliability.md:20`; principios del harness («covers the cases the rule itself names»). |
| 5.4 | Tests **deterministas**: sin depender de la hora, del azar ni del orden. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `testing-strategy.md` §1. GS: `review-reliability.md:23`; `evaluateDeliveredTestTool` (`gentle-pi/lib/delivered-test-lint.ts`) bloquea solo pruebas que leen un commit fijo o ponen `TMPDIR` dentro del repo. |
| 5.5 | Estructura **Arrange / Act / Assert**, legible como documentación. | 🟡 | ❌ | FS24 · `panel:calidad` (guía) | flow: los ejemplos de `backend-patterns.md` siguen AAA, sin regla. GS: nada. |
| 5.6 | Cada bug arreglado trae **su test de regresión**. | ❌ | 🟡 | FS23a · `/flow-pr` (`fix` pide prueba) | flow: nada; `/flow-commit` acepta un `fix(...)` sin pruebas. GS: worker «pin with a test», `orchestrator-tracking.md` (reproducir el fallo reportado). |
| 5.7 | **TDD** donde aplica: rojo, verde, refactor. | 🟡 | 🟡 | FS24 · `panel:calidad` (guía) | flow: `/flow-next` paso 3 («test first when it applies»). GS: «test-first by default» en los principios del harness y `assets/support/strict-tdd.md`; no hay switch que lo exija. |
| 5.8 | Ver fallar cada test al menos una vez (un test que nunca falla no prueba nada). | ❌ | 🟡 | FS24 · `panel:calidad` (guía) | flow: nada. GS: el worker debe reportar el RED observado y el verificador lo evalúa; ningún código lo comprueba. |
| 5.9 | **Pruebas negativas de seguridad**: acceder a un recurso ajeno, mandar input malicioso o abusar de un límite se prueba y se ve rechazado. | — | — | — | — |
| 5.10 | **Pruebas de contrato** para lo que otros consumen (API, formato de archivo, CLI). | — | — | — | — |
| 5.11 | Sin **datos reales** ni secretos en fixtures y datos de prueba. | — | — | — | — |

## 6. Seguridad

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 6.1 | Cada categoría del **OWASP Top 10** vigente (2025) tiene al menos una práctica concreta en esta lista (mapa debajo de la tabla). | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `backend-stack.md` §Seguridad HTTP y `flow-build/phases/phase-4.md`, sin lista OWASP. GS: lente de riesgo (`review-risk.md`), sin lista OWASP. Evaluada con el texto anterior («Conocer el OWASP Top 10»); el texto cambió en FS65 y la re-evalúa FS49. |
| 6.2 | **Nunca confiar en el input**: validar por lista blanca, con tipo, largo y formato. | 🟡 | ❌ | FS20 · prefiltro de `/flow-review` en `/flow-pr` | flow: esquemas Zod estrictos (`backend-patterns.md:642`). GS: nada. |
| 6.3 | **Consultas parametrizadas** siempre; concatenar SQL es inyección. | 🟡 | 🟡 | FS20 · prefiltro de `/flow-review` en `/flow-pr` (SQL concatenado) | flow: Prisma por defecto y validación del UUID antes de `$executeRawUnsafe` (`backend-patterns.md:2345-2392`). GS: `review-risk.md` («SQL… built by concatenation»). |
| 6.4 | **Escapar la salida** según el contexto (HTML, JS, URL) para evitar XSS. | ❌ | 🟡 | FS20 · prefiltro de `/flow-review` en `/flow-pr` (`innerHTML`, `eval`) | flow: solo se menciona CSP (`backend-patterns.md:1984`). GS: `review-risk.md` («HTML/DOM sinks without escaping»). |
| 6.5 | Autenticación y **autorización en el servidor**, en cada request. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr`, completa en alto riesgo (guía) | flow: guards Session→Tenant→Permissions (`backend-patterns.md` §6). GS: `review-risk.md` («authz enforced only in the frontend»). |
| 6.6 | **Denegar por defecto** y **mínimo privilegio** para usuarios, servicios y tokens. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: guards (`backend-patterns.md` §6) y `error-catalog.md` §4. GS: `review-risk.md` (límites de privilegio). Los guards de Gentle Shell (`child-safety.ts`) limitan al agente, no al código. |
| 6.7 | **Secretos fuera del código**: variables de entorno o gestor de secretos, nunca en git. | 🟡 | 🟡 | FS16 · `/flow-commit` (bloquea) | flow: `backend-stack.md:709` («Nunca commitear .env»), `infra-stack.md` §9; `/flow-commit` y `/flow-pr` no buscan secretos. GS: `evaluateSensitivePathTool` (`gentle-pi/runtime/sensitive-paths.mjs`) impide que el agente lea o escriba `.env`, claves o `auth.json`, pero no revisa el diff. |
| 6.8 | Contraseñas con hash lento (**argon2 / bcrypt**); nunca MD5 ni SHA sin sal. | 🟡 | ❌ | FS20 · prefiltro de `/flow-review` en `/flow-pr` (MD5, SHA sin sal) | flow: el hash lo guarda la librería de auth, nunca a mano (`backend-patterns.md:3571`). GS: nada. |
| 6.9 | **No inventar criptografía**: librerías probadas. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `error-catalog.md` §3 («Nunca se emiten ni se validan tokens a mano»), AES-256-GCM (`backend-stack.md:708`). GS: nada. |
| 6.10 | Dependencias auditadas y actualizadas (`npm audit`, Dependabot). | 🟡 | 🟡 | FS18 · `/flow-check` en `/flow-pr` (auditoría de dependencias) | flow: `/flow-check` corre el chequeo `security` declarado en `.flow/checks.json` (`npm audit --audit-level=moderate` propuesto por `packs/node.json`; `pip-audit`, `govulncheck`... por la detección anterior) a pedido; el resultado no bloquea nada. GS: `review-risk.md` pide citar el escaneo, no lo corre. |
| 6.11 | HTTPS, cookies `HttpOnly` / `Secure` / `SameSite` y protección CSRF. | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr`; FS27 · playbook (CSRF) (guía) | flow: cookies en `api-contract.md:269-274`; CSRF no aparece. GS: `review-risk.md` (atributos de cookies); ni HTTPS ni CSRF. |
| 6.12 | Rate limiting y timeouts contra abusos. | 🟡 | ❌ | FS20 · prefiltro de `/flow-review` en `/flow-pr` (llamada externa sin timeout) | flow: rate limiting por endpoint (`backend-stack.md:643`). GS: nada. |
| 6.13 | Los logs **no guardan datos sensibles** (contraseñas, tokens, tarjetas). | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `[REDACTED]` y `sanitizeData` (`backend-patterns.md:1198-1202`, `:1965-1986`). GS: nada. |
| 6.14 | Los errores no muestran stack traces ni detalles internos al usuario. | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: un 5xx nunca expone el stack (`api-contract.md:207`, `backend-patterns.md:866`). GS: nada. |
| 6.15 | Autorización **por objeto**, no solo por ruta: cada acceso comprueba que ese usuario puede tocar ese recurso (IDOR / BOLA). | — | — | — | — |
| 6.16 | **Aislamiento entre clientes** (multi-tenant): toda consulta se filtra por cliente y un cliente nunca ve datos de otro. | — | — | — | — |
| 6.17 | **Inyección más allá de SQL**: nada de armar comandos del sistema, rutas de archivo, plantillas, consultas NoSQL ni expresiones con input sin validar. | — | — | — | — |
| 6.18 | No **deserializar datos no confiables** con formatos que ejecutan código (`pickle`, `yaml.load`, serialización nativa); validar contra un esquema. | — | — | — | — |
| 6.19 | **SSRF**: una URL que llega de afuera se valida contra una lista blanca de destinos; nunca se piden direcciones internas ni de metadatos. | — | — | — | — |
| 6.20 | **Subida de archivos**: tipo comprobado por contenido, tamaño máximo, nombre generado, guardado fuera de la raíz pública y sin permiso de ejecución. | — | — | — | — |
| 6.21 | Sin **asignación masiva** ni **respuestas con campos de más**: se acepta y se devuelve solo una lista explícita de campos. | — | — | — | — |
| 6.22 | **Configuración segura por defecto**: cabeceras de seguridad, CORS restringido, debug apagado, sin cuentas ni credenciales por defecto y nada expuesto que no haga falta. | — | — | — | — |
| 6.23 | **Sesiones y login**: vencimiento, rotación al iniciar sesión o cambiar privilegios, cierre que invalida en el servidor, límite de intentos contra la fuerza bruta y segundo factor para cuentas con privilegios. | — | — | — | — |
| 6.24 | **Modelado de amenazas** al diseñar lo sensible: qué se protege, de quién y cómo podría fallar. | — | — | — | — |
| 6.25 | **Registro de eventos de seguridad** (logins, permisos negados, cambios de privilegio) con alerta, sin datos sensibles. | — | — | — | — |
| 6.26 | **Cadena de suministro**: acciones de CI fijadas por hash, scripts de instalación revisados, nombres de paquetes comprobados contra el *typosquatting* y artefactos con integridad verificada. | — | — | — | — |
| 6.27 | **Datos personales**: recolectar el mínimo, cifrar en reposo lo sensible y tener definidos la retención y el borrado. | — | — | — | — |
| 6.28 | **Rotación de secretos**: cada secreto se puede rotar sin cambiar el código, y se rota ante cualquier sospecha de fuga. | — | — | — | — |

**Mapa OWASP Top 10:2025 → prácticas** (lo exige la 6.1): A01 Broken Access Control → 6.5, 6.6, 6.15, 6.16, 6.19, 6.21 · A02 Security Misconfiguration → 6.22 · A03 Software Supply Chain Failures → 6.10, 6.26, 16.7 · A04 Cryptographic Failures → 6.8, 6.9, 6.11, 6.27 · A05 Injection → 6.3, 6.4, 6.17 · A06 Insecure Design → 6.24 · A07 Authentication Failures → 6.23 · A08 Software or Data Integrity Failures → 6.18, 6.26 · A09 Security Logging and Alerting Failures → 6.13, 6.25 · A10 Mishandling of Exceptional Conditions → 4.9, 6.14.

## 7. Datos y concurrencia

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 7.1 | **Migraciones** versionadas y, si se puede, reversibles. | 🟡 | 🟡 | FS30 · `/flow-check` y `/flow-pr` | flow: migraciones versionadas (`backend-stack.md:59`), `migrate deploy` aparte (`infra-stack.md:1045`); nada sobre revertirlas. GS: las migraciones son el ítem 1 de alto riesgo (`assets/orchestrator.md`) y piden verificación independiente, que la persona puede no correr. |
| 7.2 | **Transacciones** para operaciones «todo o nada». | 🟡 | ❌ | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: `$transaction` y rollback manual (`backend-patterns.md:1387-1451`). GS: nada. |
| 7.3 | Operaciones **idempotentes** donde puede haber reintentos (pagos, webhooks). | ❌ | ❌ | FS27 · playbook; FS20 · `/flow-review` en `/flow-pr` (guía) | flow: solo el código `PAYMENT_003` (`error-catalog.md:205`) y una mención en `infra-stack.md:1566`, sin patrón. GS: nada. |
| 7.4 | **Condiciones de carrera** pensadas: ¿qué pasa si llegan dos requests a la vez? | 🟡 | 🟡 | FS20 · `/flow-review` en `/flow-pr` (guía) | flow: bloqueo optimista (`backend-patterns.md` §28). GS: concurrencia es el ítem 4 de alto riesgo y pide verificación independiente. |
| 7.5 | **Backups probados**: un backup nunca restaurado no es un backup. | 🟡 | N/A | FS27 · playbook (guía) | flow: CronJob de `pg_dump` a S3 (`infra-stack.md:632-639`), sin prueba de restauración. |
| 7.6 | Restricciones en la base (únicos, foráneas, `NOT NULL`), no solo en el código. | ❌ | ❌ | FS30 · `/flow-check` (`NOT NULL` sin default); FS27 | flow: solo un `@@unique` en un ejemplo. GS: nada. |
| 7.7 | **Fechas** en UTC y con zona horaria explícita; se muestran en la zona del usuario. | — | — | — | — |
| 7.8 | **Dinero** en enteros (centavos) o decimal exacto, nunca en punto flotante, con redondeo explícito. | — | — | — | — |
| 7.9 | **Texto** en UTF-8 de punta a punta, normalizado antes de comparar. | — | — | — | — |
| 7.10 | **Migraciones sin corte** (expandir y después contraer) e **índices** para las consultas frecuentes. | — | — | — | — |

## 8. Control de versiones y colaboración

| ID | Práctica | flow-skills | Gentle Shell (informativa) | Cubierta por (`flow-*`) | Cómo / qué falta |
| --- | --- | --- | --- | --- | --- |
| 8.1 | **Commits chicos y atómicos**, uno por propósito. | 🟡 | 🟡 | FS21 · `/flow-commit` | flow: `/flow-commit` exige que cada archivo preparado caiga en una sola unidad (`coverage-mismatch`, hasta `MAX_UNITS = 100`); que la unidad sea un solo propósito queda en `skills/flow-commit/SKILL.md`. GS: skill `work-unit-commits`. |
| 8.2 | Mensajes claros (Conventional Commits: `fix:`, `feat:`). | ✅ | 🟡 | Hoy · `/flow-commit` (`TITLE`); FS17 la prueba | flow: regex `TITLE` (`scripts/flow-commit.mjs:21`, aplicada en `:896-905`) bloquea títulos sin `type(scope): resultado`; el scope es obligatorio y el tipo no se compara con una lista, y ninguna prueba de `test/` lo cubre. GS: regex en el texto de la skill `branch-pr`, sin chequeo en código. |
| 8.3 | Trabajo en ramas; **nunca commitear directo a `main`**. | ✅ | 🟡 | Hoy · `/flow-commit` (`PROTECTED_BRANCHES`); FS17 la prueba | flow: `PROTECTED_BRANCHES` (`flow-commit.mjs:10`) obliga a dar `branchName` (`:852-858`, `protected-branch`) y el commit va a una rama nueva (`git switch -c`); `/flow-pr` corta con `unsafe-local-state`. Ninguna prueba lo cubre. GS: solo texto de `branch-pr` y «never commit unless the user asks». |
| 8.4 | **PRs chicos** (menos de ~400 líneas), que se revisan de verdad. | 🟡 | 🟡 | FS21 · `/flow-pr` | flow: `/flow-next` condición 4 y los topes 450/600 de `AGENTS.md`; `/flow-pr` no mide el diff. GS: `commitSliceReport` solo informa; skill `chained-pr`. |
| 8.5 | **Code review**: revisar y ser revisado, con respeto y con argumentos. | 🟡 | 🟡 | FS20 · `/flow-pr` exige un veredicto por candidato | flow: `/flow-ship` y `/flow-pr` nunca fusionan; revisar queda en manos de la persona. GS: RDD es opcional; `warnUnreviewedDelivery` (`extensions/gentle-ai.ts:1054`) solo avisa («RDD never denies a delivery»); `judgment-day` corre a pedido. |
| 8.6 | `.gitignore` bien configurado y ningún secreto commiteado. | ❌ | 🟡 | FS16 · `/flow-commit` | flow: nada revisa el `.gitignore` ni el diff (el de este repo no tiene `.env`). GS: el guard de rutas sensibles evita que el agente toque secretos, pero no revisa lo que se commitea. |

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
