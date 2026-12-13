# playbook-principios — principles and default choices instead of pinned versions

Rewrite `playbook/` so every stack layer states problem, default, allowed deviation and control; no pinned versions; project deviations live in the project's own ADR.
Route: inline, one roadmap row and one PR per task (FS9-FS13). Verification: structural greps (no versions, no contradictions) per file; no deterministic test applies to prose.

## Specs

- S1 Four parts per layer: "Cada capa del stack dice cuatro cosas: qué problema resuelve, cuál es la elección por defecto, cuándo se permite desviarse y cómo se controla (regla de lint, prueba o revisión)."
- S2 No versions: "Sin versiones fijas: se usa la última estable al iniciar el proyecto y la versión vive en el lockfile. Sacá las versiones de todos los archivos."
- S3 Deviations: "Desvíos: si un proyecto difiere del playbook, gana el proyecto, pero lo deja escrito en un ADR propio. Sin ADR, vale el playbook."
- S4 Defaults (verbatim):
  - "Autenticación: una librería madura (hoy Better Auth), nunca escrita a mano desde cero. Multi-tenant y permisos, propios. Desvío: proveedor externo (Keycloak u otro) solo con varios productos que compartan el login o con clientes corporativos."
  - "Datos del servidor: TanStack Query; los componentes no llaman al servidor directo (regla de lint)."
  - "Cliente HTTP: un solo cliente fetch tipado, con manejo de errores y de sesión, con pruebas. Desvío: Axios si el proyecto lo justifica."
  - "Formularios: React Hook Form con zodResolver."
  - "Validación: Zod compartido entre frontend y backend dentro de un monorepo. Entre repos distintos se comparte un contrato (paquete versionado u OpenAPI) y cada lado valida lo que recibe. Desvío: class-validator solo en proyectos que ya lo usan."
  - "Interfaz: shadcn (código propio) pintado con los tokens de la marca, con componentes de producto encima; nada de librerías cerradas tipo MUI. Desvío: sitios de contenido (Astro u otro) sin framework de interfaz."
  - "Estado del cliente, en escalera: useState (una pantalla) → URL (filtros, página, pestaña) → TanStack Query (datos del servidor, siempre) → Context (global y que cambia poco) → Zustand (compartido entre pantallas, que cambia seguido o tiene que persistir). Nunca datos del servidor en Zustand; nada de Redux."
  - "Pruebas: Vitest, Testing Library y MSW; Playwright en los flujos críticos."
  - "Calidad: ESLint estricto (con el plugin de TanStack Query), monitoreo de errores y alertas de dependencias desde el primer día; parches de seguridad de la librería de autenticación dentro de los 7 días."
- S5 No contradictions: "Revisá también backend-patterns, frontend-patterns, testing-strategy e infra-stack, para que no contradigan lo anterior (por ejemplo Jest → Vitest, class-validator → Zod, auth con @nestjs/jwt/passport → librería madura)."
- S6 Generic: "Que el playbook sea genérico: sin nombres de clientes ni razones de negocio de ningún proyecto."
- S7 Language: "Mantené el idioma que ya usa el playbook."
- S8 Approved decisions: patterns change only where they contradict; flow-build phase references fixed in FS13; five tasks/PRs.

## Tasks

- T1 FS9 — S1-S4, S6-S7: `.agent/rules/playbook.md`, `frontend-stack.md`, `backend-stack.md`. inline. done; delivered in PR #83
- T2 FS10 — S2, S4, S5: `api-contract.md`, `error-catalog.md`. inline. done (structural checks passed); commit: pending, the person runs /flow-commit
- T3 FS11 — S2, S5: `frontend-patterns.md`. inline. done (structural checks passed); commit: pending, the person runs /flow-commit
- T4 FS12 — S2, S5: `backend-patterns.md`. inline (header, §1, §2) + one bounded writer for the rest (context backstop); plan in L7. done (structural checks passed, npm test green); commit: pending, the person runs /flow-commit
- T5 FS13 — S2, S5, S8: `testing-strategy.md`, `infra-stack.md`, `skills/flow-build/phases/*-playbook.md` references. inline.

## Log

- L1 (user, verbatim request): "Reescribí el playbook (carpeta playbook/) para que diga principios y elecciones por defecto, no versiones. Primero mandame una propuesta escrita (qué cambia en cada archivo y por qué) y esperá mi aprobación antes de editar." + rules 1-7 (quoted in S1-S7).
- L2 Proposal sent; findings: file names fixed in scripts/flow-playbook-sync.mjs:29-38; flow-build phases pin versions and cite §anchors (infra-stack §16 does not exist); no client names found.
- L3 (user): "aprobadas todas" — patterns only where they contradict; fix flow-build phases; five tasks/PRs.
- L4 FS9 done: rules (ADR precedence, lockfile versions), frontend-stack and backend-stack rewritten per layer; also fixed NestJS decorators (legacy + emitDecoratorMetadata) and moved Sentry and dependency alerts to Base. Diff: 757+/1209-.
- L5 FS10 done: api-contract keeps sections 1-13 (6 session cookie, 7 `/api/auth/*` via the library client, 11 typed fetch client with Axios as deviation, 13 shared contract: Zod in monorepo, versioned package or OpenAPI across repos); error-catalog aligned with backend-stack (`VAL_001` 422 with `details.fields` and no echoed values, `DomainException(code, message, status)`, `AUTH_001` not authenticated, `SYS_004` rate limit, library-owned login errors); `frontend-stack.md` §8 `ApiError` gains `details`. Person approved starting despite size (start_task). Diff: 357+/574-.
- L6 FS11 done: frontend-patterns aligned with frontend-stack (wins on conflict): header without versions or dated "verified" sources; §1 `src/stores/` without auth store, `auth-client.ts`, `search-params.ts`; §4 `api` client, `ApiError` class (`status`, `instanceof`), global toast skips `VAL_001`; §5 Zustand as last rung, ui store only, `resetClientState()`; §6 `VAL_001` `details.fields` → `setError`; §7 typed fetch client patterns, Axios as deviation; §10 `instanceof ApiError` guard; §13 `authClient` session + `GET /api/v1/me` (`useMe`), `ProtectedRoute` shows access denied, login via the library, logout and `onUnauthorized()`; §19 SSE/socket.io with the session cookie, events into the TanStack Query cache; §20 permissions from `/api/v1/me`, no client-side role matrix; checklist adds the lint rule and Playwright. Person approved starting despite size (start_task). Diff: 326+/419-.
- L7 FS12 started (person chose start_task despite size >400). Source of truth: `backend-stack.md` (wins), `error-catalog.md` §3-§6, `api-contract.md` §7 (`GET /api/v1/me` → `{ user, tenant, permissions }`). Done inline: header (stack by default, no versions), §1 tree (`permissions.ts`, `session.guard.ts`, `permissions.guard.ts`, `auth/`, `tenant/`, `env.schema.ts`) and controller `@Auth('items:read' | 'items:write')`, §2 rewritten with Zod (`AppValidationPipe extends ZodValidationPipe` as `APP_PIPE`, `createZodDto`, `ZodSerializerDto`, shared `packages/schemas`, class-validator only as deviation). File normalized to LF (working copy was CRLF). Plan for the rest, only where it contradicts:
  - §3: drop the `class-transformer` `@Type` from `PaginatedResponseDto`; `@SkipResponseTransform()` example is a fixed-format endpoint (webhook), not `auth/token`; gotcha about OAuth2/login endpoints goes (the auth library handler lives outside Nest at `/api/auth/*`).
  - §4: `PaginationDto`, filters and cursor DTO become Zod schemas (`z.coerce.number().int().min(1).max(100).default(10)`, etc.) + `createZodDto`; gotchas say `.max(100)`.
  - §5: `ErrorCodes` aligned with `error-catalog.md` (AUTH_001-004 with catalog meanings, AUTHZ_001-003, VAL_001, RESOURCE_001-005, SYS_001/SYS_004; no JWT/refresh codes; ITEM_* replaced by RESOURCE_001); filter gains the `ZodValidationException` → 422 `VAL_001` `details.fields` branch (path joined with dots, never the value); service pattern uses `RESOURCE_001`.
  - §6: replace JwtAuthGuard, RolesGuard hierarchy, JwtStrategy and the Passport note with: auth library instance (`betterAuth` with Prisma adapter, `AUTH_SECRET`, `AUTH_BASE_URL`, trusted origins = CORS origins) mounted on Fastify at `/api/auth/*`; `SessionGuard` (as in `backend-stack.md` §Patrones Clave, throws `AUTH_001`); `PermissionsGuard` reading `@RequirePermission()` against the role of the active tenant (`ROLE_PERMISSIONS` in `permissions.ts`, throws `AUTHZ_001`); `MeController` `GET /api/v1/me`; registration order Session → Tenant → Permissions → Throttler; keep `CustomThrottlerGuard`; gotchas updated.
  - §7: logging/audit read `user.id`, not `sub`.
  - §8: `Public`, `RequirePermission`, `CurrentUser` typed as the session user, `TenantId` from the guard; `@Auth(...permissions)` composes `RequirePermission` + `ApiCookieAuth` + 401/403 responses (no Bearer, no guards in `UseGuards`).
  - §9: `ITEM_001` → `RESOURCE_001`; Patrón 3 example no longer a hand-written login returning tokens.
  - §13: `jwt` block → `auth: { secret, baseUrl }`; Joi → Zod `envSchema` with `validate` (as in `backend-stack.md` §Validación de Variables de Entorno).
  - §15: drop refresh-token cookie utils (the library sets the session cookie); gotcha says so.
  - §18: Base = own membership table (user, tenant, role), active tenant resolved server-side (never chosen by an unverified client header), `TenantGuard` sets `request.tenant`, every query filters by `tenantId`, other-tenant resource → `RESOURCE_001`; schema-per-tenant (`TenantService`, `TenantInterceptor`) stays as a deviation with ADR.
  - §20: Vitest (`vi`, `vitest-mock-extended` `mockDeep`), e2e with Fastify adapter and a session cookie instead of Bearer, no `ValidationPipe`, fake timers with `vi`, coverage thresholds in `vitest.config.ts`.
  - §21: no `ValidationPipe` (APP_PIPE), Swagger `addCookieAuth`, CORS `allowedHeaders` as in `backend-stack.md`, mount the auth handler.
  - §22: error examples use `VAL_001` with `details.fields` objects and `RESOURCE_001`.
  - §23: checklist for auth, validation, config, security, testing aligned with the above.
  - §25: SSE and WebSocket authenticated with the session cookie (no token in the handshake or URL), `user.id`.
  - §26: no ROOT/OWNER/ADMIN hierarchy; ownership in the service with tenant filter + permissions; `AUTHZ_001` for missing permission, `RESOURCE_001` for other tenant; CASL/Casbin only with ADR.
  - §28: `UpdateOrderDto` with Zod (`version: z.number().int().min(1)`).
- L8 FS12 done: L7 plan applied; beyond it, §21 Helmet as in backend-stack §Seguridad HTTP, §21 shutdown hook returns `SYS_002` with `Retry-After`, §27 seed creates users through the auth library with a tenant and memberships (no hand-written hash, no role on the user), §25 TOC anchor fixed. Left as is: §5 HttpException branch keeps `HTTP_${status}` codes for framework exceptions.
