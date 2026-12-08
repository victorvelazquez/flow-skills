# NestJS Backend Stack — Principios y elecciones por defecto

> Documento de referencia para proyectos NestJS backend.
> **Audiencia**: IA y desarrolladores que inician un proyecto nuevo.
> Cada capa dice cuatro cosas: **problema**, **por defecto**, **desvío permitido** y **control**.
> Sin versiones: se instala la última estable al iniciar y la versión vive en el lockfile.
> Un proyecto que se aparta de una capa lo deja escrito en un ADR propio; sin ADR, vale este documento
> (ver `.agent/rules/playbook.md`).
> Ver `backend-patterns.md` para el código de cada patrón, `api-contract.md` para el contrato con el
> frontend e `infra-stack.md` para Docker, CI/CD y despliegue.

---

## Resumen

| Capa | Por defecto | Desvío permitido | Control | Tier mínimo |
| --- | --- | --- | --- | --- |
| Runtime | Node.js LTS vigente al iniciar | — | `.nvmrc` + `engines` | Base |
| Framework | NestJS + Fastify + TypeScript `strict` | — | Revisión | Base |
| ORM / base de datos | Prisma + PostgreSQL | Otro ORM (ADR) | Migraciones versionadas en CI | Base |
| Validación | Zod (`nestjs-zod`), compartido con el frontend | class-validator solo en proyectos que ya lo usan | Pruebas de esquemas + pipe global | Base |
| Autenticación | Librería madura (hoy Better Auth), nunca escrita a mano | Keycloak u otro proveedor: varios productos con un login común, o clientes corporativos | Pruebas del guard + parches en 7 días | Base |
| Multi-tenant y permisos | Propios del producto | — | Pruebas de aislamiento entre tenants | Base |
| Config / env | `@nestjs/config` validado con Zod | — | La app no arranca si falta una variable | Base |
| Errores | `AllExceptionsFilter` + `DomainException` + `error-catalog.md` | — | Pruebas del filtro | Base |
| Documentación API | `@nestjs/swagger` (OpenAPI) | — | Spec generada en CI | Base |
| Seguridad HTTP | Helmet + CORS con lista blanca + throttler | — | Pruebas e2e de headers | Base |
| Pruebas | Vitest (con SWC) + `supertest`; Testcontainers en Tier 2 | — | CI | Base |
| Calidad | ESLint estricto + Prettier + Husky/lint-staged + commitlint | — | CI + hooks | Base |
| Monitoreo de errores | Sentry (`@sentry/nestjs`), desde el día 1 | Otro servicio equivalente (ADR) | Revisión del setup | Base |
| Dependencias | pnpm + alertas (Dependabot o Renovate) desde el día 1 | npm o yarn (ADR) | Bot activo + `pnpm audit` en CI | Base |
| Logging | Pino + `pino-http` + AsyncLocalStorage | — | Revisión | Tier 1 |
| Caché y colas | Redis + BullMQ | — | Pruebas con Testcontainers | Tier 2 |
| Observabilidad | OpenTelemetry + Prometheus | — | Dashboards y alertas de SLO | Tier 3 |
| Resiliencia | Circuit breaker (Opossum) en integraciones externas | — | Pruebas de falla de la dependencia | Tier 3 |

---

## Capas

### Runtime y framework

**Problema:** una base estructurada para APIs, con inyección de dependencias y módulos.

**Por defecto:** NestJS sobre **Fastify** (`@nestjs/platform-fastify`), TypeScript `strict`, ESM con `module: NodeNext`. Node.js en la LTS vigente al iniciar el proyecto, fijada en `.nvmrc` y en `engines`.

> **Decoradores:** NestJS usa los decoradores **legacy** de TypeScript. `experimentalDecorators` y
> `emitDecoratorMetadata` van en `true`; sin `emitDecoratorMetadata` la inyección de dependencias
> por tipo deja de funcionar.

**Desvío permitido:** Express como adapter solo si una dependencia indispensable no soporta Fastify, con ADR.

**Control:** revisión al crear el proyecto; `tsc --noEmit` en CI.

### ORM y base de datos

**Problema:** acceso tipado a datos y un historial de cambios de esquema reproducible.

**Por defecto:** **Prisma** con el adapter de PostgreSQL (`@prisma/adapter-pg`) y **PostgreSQL**. Migraciones versionadas desde el primer commit; en CI y producción solo `prisma migrate deploy` (ver `infra-stack.md`).

**Desvío permitido:** otro ORM o query builder, con ADR que explique qué no resuelve Prisma.

**Control:** CI aplica las migraciones sobre una base limpia; `prisma db push` nunca fuera de desarrollo.

### Validación

**Problema:** rechazar en el borde todo lo que no cumple el contrato, con una sola definición de cada forma.

**Por defecto:** **Zod**, con `nestjs-zod`:
- **Monorepo:** los esquemas viven en un paquete compartido (`packages/schemas`) que usan frontend y backend.
- **Repos distintos:** se comparte un **contrato** (paquete versionado o la spec OpenAPI) y **cada lado valida lo que recibe**.
- Los DTO se crean con `createZodDto(schema)`; un `ZodValidationPipe` global valida cada request y traduce el error a `VAL_001` (ver `error-catalog.md`).
- Las respuestas se arman con forma explícita (`select` de Prisma o un esquema de salida con `ZodSerializerInterceptor`); nunca se devuelve la entidad completa de la base.

```typescript
import { createZodDto } from 'nestjs-zod';
import { createItemSchema } from '@repo/schemas';

export class CreateItemDto extends createZodDto(createItemSchema) {}
```

**Desvío permitido:** class-validator + class-transformer solo en proyectos que ya lo usan.

**Control:** pruebas de los esquemas (casos válidos e inválidos); prueba e2e de que un cuerpo inválido devuelve `422` con `VAL_001`.

### Autenticación

**Problema:** registro, login, sesiones, recuperación de contraseña y verificación de email, sin errores de seguridad propios.

**Por defecto:** una **librería madura**, hoy **Better Auth**. **Nunca** se escribe la autenticación a mano desde cero (ni hashing propio, ni emisión de tokens propia, ni flujos de recuperación propios).
- La librería guarda sus tablas en nuestra base con su adapter de Prisma y maneja el hashing de contraseñas.
- La sesión viaja en una cookie `httpOnly` + `Secure` + `SameSite`; el frontend no maneja tokens (ver `api-contract.md`).
- Su handler se monta en `/api/auth/*`; el resto de la API se protege con un **guard global propio** que pide la sesión a la librería (ver `backend-patterns.md`).

**Desvío permitido:** un proveedor de identidad externo (Keycloak u otro) **solo** si:
- varios productos comparten el mismo login, o
- hay clientes corporativos que exigen su propio proveedor (SSO con SAML u OIDC).

**Control:**
- Pruebas del guard: sin sesión → `401`; ruta `@Public()` → pasa.
- **Parches de seguridad de la librería de autenticación dentro de los 7 días**: el bot de dependencias tiene una regla propia para ese paquete y el PR de seguridad se revisa con prioridad.

### Multi-tenant y permisos

**Problema:** que cada cliente del producto vea solo sus datos y que cada usuario haga solo lo que su rol permite.

**Por defecto:** **propios del producto**, no de la librería de auth:
- Una tabla de pertenencia (usuario, tenant, rol) y el tenant activo resuelto en cada request.
- Permisos como strings (`items:write`) asignados a roles en código; un guard `@RequirePermission()` los verifica.
- Toda consulta filtra por tenant (ver `backend-patterns.md` §18 y §26).

**Desvío permitido:** ninguno; si el proyecto adopta un proveedor externo, los roles del producto siguen siendo propios.

**Control:** pruebas de aislamiento (un usuario del tenant A no lee ni escribe datos del tenant B) y de permisos por rol.

### Configuración y variables de entorno

**Problema:** que una variable faltante o mal escrita frene el arranque, no un request en producción.

**Por defecto:** `@nestjs/config` con un esquema Zod en `validate` (ver [Validación de Variables de Entorno](#validación-de-variables-de-entorno)).

**Desvío permitido:** ninguno.

**Control:** la app no arranca si la validación falla; `.env.example` completo.

### Errores

**Problema:** respuestas de error con la misma forma siempre, sin filtrar detalles internos.

**Por defecto:** `DomainException` con código del catálogo + `AllExceptionsFilter` global + `X-Request-ID` (ver `error-catalog.md`).

**Desvío permitido:** ninguno.

**Control:** pruebas del filtro (error de dominio, `HttpException`, error inesperado → `500` sin stack).

### Documentación API

**Problema:** que el contrato esté publicado y no se desvíe del código.

**Por defecto:** `@nestjs/swagger` desde el primer endpoint; con `nestjs-zod`, los DTO se documentan desde los esquemas. Swagger UI desactivado en producción.

**Desvío permitido:** ninguno.

**Control:** CI genera la spec OpenAPI; entre repos distintos, la spec es el contrato publicado.

### Seguridad HTTP

**Problema:** las protecciones HTTP básicas que todo servicio expuesto necesita.

**Por defecto:** `@fastify/helmet`, CORS con lista blanca desde env y `@nestjs/throttler` (ver [Estándares de Proyecto por Tier](#estándares-de-proyecto-por-tier)).

**Desvío permitido:** ninguno.

**Control:** prueba e2e de headers de seguridad y de CORS; revisión de los límites por endpoint.

### Pruebas

**Problema:** cambiar código con confianza, desde la unidad hasta el endpoint.

**Por defecto:**
- **Vitest** con el plugin de SWC (`unplugin-swc`): esbuild no emite la metadata de decoradores que necesita NestJS, SWC sí.
- `vitest-mock-extended` para dobles tipados (por ejemplo, de `PrismaService`).
- `supertest` para e2e; **Testcontainers** (PostgreSQL y Redis reales) desde Tier 2.

```typescript
// vitest.config.ts
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: { globals: true, root: './', coverage: { provider: 'v8' } },
});
```

Ver `testing-strategy.md` para la estrategia completa.

**Desvío permitido:** ninguno.

**Control:** CI corre pruebas y cobertura en cada PR.

### Calidad, monitoreo y dependencias

**Problema:** que las reglas se cumplan solas y que los errores y vulnerabilidades se vean el mismo día.

**Por defecto, desde el día 1:**
- **ESLint estricto** (`typescript-eslint` `strictTypeChecked`) + Prettier + Husky/lint-staged + commitlint.
- **Sentry** (`@sentry/nestjs`) con alerta por error nuevo.
- **Alertas de dependencias** (Dependabot o Renovate) y `pnpm audit` en CI.
- **Parches de seguridad de la librería de autenticación dentro de los 7 días.**

**Desvío permitido:** otro servicio de monitoreo equivalente, con ADR.

**Control:** `eslint --max-warnings 0` en CI; bot de dependencias activo; checklist de setup.

---

## Tiers de Implementación

Elegí el tier según la naturaleza del proyecto. Cada tier incluye todo lo del tier anterior.

---

### 🟢 Base — Todo proyecto sin excepción

**Cuándo**: Cualquier proyecto NestJS, desde un script hasta un enterprise.
**Criterio**: Costo de setup mínimo, valor máximo desde el día 1. Omitir cualquiera de estas genera deuda técnica inmediata.

- NestJS + Fastify + TypeScript strict + ESM, con decoradores legacy
- Prisma + PostgreSQL, migraciones versionadas
- Zod (`nestjs-zod`) con `ZodValidationPipe` global
- Autenticación con librería madura (hoy Better Auth) + guard global propio
- Multi-tenant y permisos propios (si el producto tiene más de un cliente)
- `@nestjs/config` validado con Zod (fail-fast en el arranque)
- `AllExceptionsFilter` + `DomainException` + X-Request-ID
- Helmet + CORS + `ThrottlerModule` (seguridad HTTP mínima)

> ⚠️ **Multi-pod / K8s**: El throttler por defecto usa almacenamiento en memoria — cada pod tiene su
> propio contador. Con más de 1 pod, usá un storage en Redis (`@nest-lab/throttler-storage-redis`).

- `@nestjs/swagger` (documentar desde el inicio cuesta poco; retro-documentar cuesta mucho)
- `@nestjs/terminus` en `GET /health`
- Versionado de API en el path (`/v1/`)
- Vitest unit + `vitest-mock-extended`
- ESLint estricto + Prettier + Husky + `lint-staged` + `commitlint`
- Sentry + alertas de dependencias (Dependabot o Renovate)
- Docker multi-stage (imagen sin devDependencies, non-root user)
- `app.enableShutdownHooks()`

---

### 🟡 Tier 1 — MVP / Side Project

**Cuándo**: Equipo 1-3 personas. Sin SLA formal. Iteración rápida. Tráfico bajo o impredecible.
**Criterio**: Lo mínimo para tener logs estructurados y tests E2E básicos sin overhead de infraestructura extra.

Agregar sobre Base:

- **Pino + `pino-http` + AsyncLocalStorage** — JSON estructurado, casi zero-config
- **`supertest`** para E2E (sin Testcontainers — fixtures o una base local alcanzan en este tier)

❌ **No incluir en Tier 1**: Redis, BullMQ, OpenTelemetry, Prometheus, Testcontainers, Opossum.

---

### 🟠 Tier 2 — Producto en Crecimiento / Early SaaS

**Cuándo**: Equipo 3-10 personas. Usuarios reales con expectativas de disponibilidad. Jobs background necesarios. Primer on-call informal.
**Criterio**: La infraestructura extra (Redis, colas) ya se justifica porque los casos de uso lo demandan.

Agregar sobre Tier 1:

- **Redis** (DB0 colas + DB1 caché) — introducir cuando el primer caso de uso lo demande
- **BullMQ + `@nestjs/bullmq`** — emails, webhooks, procesos async
- **Testcontainers** (E2E contra PostgreSQL/Redis reales)
- **Semantic Release** — con equipo > 3, el versionado manual se rompe
- **GitHub Actions**: `lint → test:cov → audit → build → deploy`
- **Email transaccional** — ver `backend-patterns.md §24`

❌ **No incluir en Tier 2**: OpenTelemetry/Tempo, Prometheus/Grafana, Nginx propio, Opossum (salvo integraciones externas críticas).

---

### 🔴 Tier 3 — SaaS Enterprise / Alta Disponibilidad

**Cuándo**: Equipo 10+ personas. SLA formal (99.9%+). Múltiples servicios. Equipo de plataforma/SRE.
**Criterio**: Observabilidad completa, resiliencia ante fallas de dependencias, infraestructura propia controlada.

Agregar sobre Tier 2:

- **OpenTelemetry → OTLP → Grafana Tempo** — tracing distribuido con varios servicios o colas
- **`@willsoto/nestjs-prometheus` + `/metrics`** — los SLO requieren métricas propias
- **Opossum circuit breaker** — integraciones externas con SLA distinto al propio
- **AWS Secrets Manager / HashiCorp Vault** — rotación automática, sin secretos en disco
- **Unleash (self-hosted)** — feature flags sin redeploy
- **Kubernetes** — HPA, rolling deploys, probes, Init Containers para migraciones
- **Pact** — contract testing con clientes frontend/mobile
- **Spectral** — lint de la spec OpenAPI contra OWASP en CI
- **Paginación por cursor** — cuando las tablas superen 100k registros

---

### Resumen visual

```
BASE         NestJS · Prisma · PG · Zod · Auth (librería) · Tenants y permisos propios
             Config · Seguridad HTTP · Swagger · Vitest · Errores · Health checks
             ESLint · Prettier · Husky · commitlint · Sentry · Alertas de dependencias

TIER 1       + Pino logging
(MVP)        + supertest E2E básico

TIER 2       + Redis (colas + caché) · BullMQ
(SaaS)       + Testcontainers · Semantic Release · GitHub Actions

TIER 3       + OpenTelemetry/Tempo · Prometheus/Grafana
(Enterprise) + Opossum · Secrets Manager · Unleash · Kubernetes · Pact
```

---

## Configuración Base (`main.ts`)

```typescript
// main.ts
import './instrumentation'; // Sentry (y OTel en Tier 3) antes que cualquier módulo

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: false }), // Pino maneja el logging
  );

  await app.register(helmet, { /* ver Seguridad HTTP — Headers Estándar */ });
  app.enableCors({ /* ver CORS — Política por Defecto */ });

  app.setGlobalPrefix('api', { exclude: ['/'] });

  // Errores globales — HttpAdapterHost requerido con Fastify
  const httpAdapterHost = app.get(HttpAdapterHost);
  app.useGlobalFilters(new AllExceptionsFilter(httpAdapterHost));

  app.enableShutdownHooks();

  if (process.env.NODE_ENV !== 'production') {
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
}
void bootstrap();
```

```typescript
// app.module.ts — pipes, serialización y guards globales
providers: [
  { provide: APP_PIPE, useClass: AppValidationPipe },          // ZodValidationPipe → VAL_001
  { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  { provide: APP_GUARD, useClass: SessionGuard },               // sesión de la librería de auth
  { provide: APP_GUARD, useClass: TenantGuard },                // tenant activo (propio)
  { provide: APP_GUARD, useClass: PermissionsGuard },           // @RequirePermission (propio)
  { provide: APP_GUARD, useClass: ThrottlerGuard },
],
```

El handler de la librería de autenticación se monta en `/api/auth/*` y queda fuera del `SessionGuard`. El código de los guards está en `backend-patterns.md` §6.

---

## `tsconfig.json` base

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "experimentalDecorators": true,
    "emitDecoratorMetadata": true,
    "paths": {
      "@core/*": ["src/core/*"],
      "@modules/*": ["src/modules/*"],
      "@common/*": ["src/common/*"]
    }
  }
}
```

---

## Validación de Variables de Entorno

```typescript
// config/env.schema.ts
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']),
  DATABASE_URL: z.url(),
  REDIS_URL: z.url().optional(),
  AUTH_SECRET: z.string().min(32),
  AUTH_BASE_URL: z.url(),
  CORS_ORIGINS: z.string().min(1),
  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  SENTRY_DSN: z.string().optional(),
});

// app.module.ts
ConfigModule.forRoot({ isGlobal: true, validate: (config) => envSchema.parse(config) });
```

---

## Patrones Clave

### Autenticación y Autorización

```typescript
// Guard global: pide la sesión a la librería; @Public() lo saltea
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, @Inject(AUTH) private readonly auth: Auth) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) throw new DomainException('AUTH_001', 'Not authenticated', HttpStatus.UNAUTHORIZED);
    req.user = session.user;
    return true;
  }
}

export const Public = () => SetMetadata(IS_PUBLIC, true);
export const RequirePermission = (...permissions: Permission[]) => SetMetadata(PERMISSIONS, permissions);
```

La librería resuelve **quién es** el usuario; el producto resuelve **en qué tenant está** y **qué puede hacer** (tabla de pertenencia + roles + permisos propios). ABAC (por ejemplo Casbin) solo cuando hacen falta permisos por recurso, con ADR.

---

### DomainException + AllExceptionsFilter

```typescript
export class DomainException extends HttpException {
  constructor(
    readonly code: string,
    message: string,
    readonly statusCode: number = HttpStatus.BAD_REQUEST,
    readonly details?: Record<string, unknown>,
  ) {
    super(message, statusCode);
  }
}

// Filter global — respuesta JSON consistente siempre
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    // Normaliza DomainException, HttpException y errores inesperados
    // Incluye X-Request-ID del AsyncLocalStorage en body y response header
    // warn para 4xx, error para 5xx
  }
}
```

---

### Request Context (X-Request-ID)

```typescript
const asyncLocalStorage = new AsyncLocalStorage<{ requestId: string }>();

// Middleware: genera un UUID y lo guarda en AsyncLocalStorage
// AllExceptionsFilter y LoggingInterceptor lo leen para correlación
// X-Request-ID se devuelve en los headers de respuesta
```

---

### Redis: separar DBs por uso

```typescript
// BullMQ usa Redis DB 0 (colas)
BullModule.forRoot({ connection: { host, port, db: 0 } });

// Caché usa Redis DB 1 (evita colisiones de keys con las colas)
CacheModule.registerAsync({ useFactory: () => ({ store: redisStore, host, port, db: 1, ttl: 60 * 5 }) });
// Mantener esta asignación consistente con backend-patterns.md §19
```

---

### BullMQ: retry con exponential backoff

```typescript
await queue.add('send-email', payload, {
  attempts: 5,
  backoff: { type: 'exponential', delay: 1000 },
  removeOnComplete: 100,
  removeOnFail: 500, // retención para análisis post-mortem
});
```

---

## Checklist de Setup

### 🟢 Base — Todo proyecto

- [ ] Node.js LTS vigente + `.nvmrc` + `engines` en `package.json`; lockfile commiteado
- [ ] `nest new` con `@nestjs/platform-fastify`
- [ ] TypeScript strict + ESM `NodeNext` + decoradores legacy + path aliases
- [ ] ESLint estricto (`strictTypeChecked`) + Prettier
- [ ] Husky + `lint-staged` + `commitlint` — ver `infra-stack.md` para repo simple vs monorepo
- [ ] `@nestjs/config` con esquema Zod — fail-fast en el arranque
- [ ] `ZodValidationPipe` global (error → `VAL_001`) + `ZodSerializerInterceptor`
- [ ] Librería de autenticación montada en `/api/auth/*` + `SessionGuard` global + `@Public()`
- [ ] Tabla de pertenencia (usuario, tenant, rol) + `TenantGuard` + `PermissionsGuard`
- [ ] `AllExceptionsFilter` global + `DomainException` + X-Request-ID
- [ ] Helmet + CORS con lista blanca desde env + `ThrottlerModule` global
- [ ] `@Throttle()` en endpoints sensibles (login, OTP, reset)
- [ ] `@nestjs/swagger` + `@nestjs/terminus` en `GET /health` (público)
- [ ] Versionado `/v1/` en el path del controller — NO `enableVersioning` global
- [ ] `app.setGlobalPrefix('api', { exclude: ['/'] })` + `app.enableShutdownHooks()`
- [ ] Prisma + `@prisma/adapter-pg` + migraciones versionadas desde el primer commit
- [ ] Vitest (con `unplugin-swc`) + `vitest-mock-extended`
- [ ] Sentry + Dependabot o Renovate (con regla de prioridad para la librería de auth)
- [ ] Docker multi-stage (non-root user) + Docker Compose local con PostgreSQL

### 🟡 Tier 1 — MVP / Side Project

- [ ] Pino + `pino-http` + AsyncLocalStorage para X-Request-ID en logs
- [ ] `supertest` E2E básico (sin Testcontainers)

### 🟠 Tier 2 — Early SaaS / Producto en crecimiento

- [ ] Redis DB0 (colas) + DB1 (caché) en Docker Compose
- [ ] BullMQ + `@nestjs/bullmq` + exponential backoff + DLQ
- [ ] Bull Board en ruta protegida (`/admin/queues`)
- [ ] `@nestjs/schedule` para cron jobs
- [ ] Alertas de Sentry por umbral de error rate
- [ ] Testcontainers (PostgreSQL + Redis reales en E2E)
- [ ] Semantic Release + CHANGELOG automático
- [ ] GitHub Actions: `lint → test:cov → audit → build → deploy`

### 🔴 Tier 3 — Enterprise / Alta disponibilidad

- [ ] OpenTelemetry inicializado ANTES de cualquier import NestJS (`instrumentation.ts`)
- [ ] `@willsoto/nestjs-prometheus` + endpoint `/metrics`
- [ ] Opossum circuit breaker en todas las integraciones con APIs externas
- [ ] AWS Secrets Manager / HashiCorp Vault (cargar antes de `NestFactory.create()`)
- [ ] Unleash (self-hosted) para feature flags
- [ ] Kubernetes: HPA + liveness/readiness probes + Init Container para migraciones
- [ ] Spectral en CI para la spec OpenAPI + Pact para contract testing
- [ ] Paginación por cursor cuando las tablas superen 100k registros

El Dockerfile multi-stage y el pipeline de CI están en `infra-stack.md`.

---

## Anti-Patterns a Evitar

### ❌ 1. Pool DB con conexión única para multi-tenant

Con schema-per-tenant (`SET search_path = tenant_X`), usar una sola conexión "dedicada" por tenant destruye el throughput.

**Solución con Prisma**: fijar el `search_path` por request dentro del interceptor de tenant, validando antes el identificador:

```typescript
// TenantService — ver backend-patterns.md §18
async setSearchPath(tenantId: string): Promise<void> {
  // Validar el formato ANTES de ejecutar SQL crudo (previene SQL injection)
  if (!UUID_REGEX.test(tenantId)) throw new Error(`Invalid tenant ID: ${tenantId}`);
  const schema = `tenant_${tenantId.replace(/-/g, '_')}`;
  await this.prisma.$executeRawUnsafe(`SET search_path TO "${schema}", public`);
}
```

---

### ❌ 2. Autenticación escrita a mano

Hashing propio, emisión y rotación de tokens propias, flujos de recuperación propios: cada uno es un lugar donde equivocarse en seguridad. Se usa la librería de autenticación; lo propio es el multi-tenant y los permisos.

---

### ❌ 3. Validar seguridad sin bloquear

```typescript
// ❌ Loguea pero no protege — bug activo, no deuda técnica
if (!hasMfa) {
  this.logger.warn('Operation without MFA', { userId });
  // throw new ForbiddenException('MFA required'); // TODO: activar luego
}

// ✅ Siempre bloquear
if (!hasMfa) {
  throw new ForbiddenException('Multi-Factor Authentication is required');
}
```

**Regla**: Un `throw` comentado en código de seguridad es un bug activo.

---

### ❌ 4. Correr migraciones dentro de `onModuleInit` o al arrancar la app

Con varios pods, cada uno intenta migrar a la vez. Las migraciones son un paso separado antes del deploy (Init Container en K8s o paso de CI); ver `infra-stack.md`.

---

### ❌ 5. Secrets en variables de entorno planas en producción

Variables de entorno son accesibles por cualquier proceso hijo. En caso de RCE, todos los secretos quedan expuestos sin auditoría ni rotación.

**Solución**: AWS Secrets Manager o HashiCorp Vault, cargados **antes** de `NestFactory.create()` (Tier 3); Kubernetes Secrets como mínimo en Tier 2.

---

### ❌ 6. Swagger UI público en producción

Expone toda la superficie de ataque (endpoints, modelos, esquemas de auth, códigos de error). Se desactiva en producción o se protege.

---

## Estándares de Proyecto por Tier

> Esta sección define los valores por defecto que aplica `/flow-build` al usar el playbook.
> No necesitás tomar estas decisiones en cada proyecto — ya están tomadas.

### Sesión — Valores por Defecto

> El contrato que ve el frontend está en `api-contract.md`.

| Aspecto | Valor por defecto |
|---------|-------------------|
| Mecanismo | Sesión de la librería de autenticación, guardada en la base |
| Transporte | Cookie `httpOnly` + `Secure` + `SameSite=Lax` (`Strict` si el frontend comparte dominio) |
| Duración | 7 días, renovada con el uso; las acciones sensibles piden sesión reciente |
| Secreto | `AUTH_SECRET` desde el gestor de secretos, nunca en el repo |
| Cierre | Cerrar sesión invalida la sesión en la base; cambiar la contraseña cierra las demás |

> ⚠️ Nunca guardar tokens en `localStorage`: cualquier XSS los lee.

---

### Política de Contraseñas

| Tier | Mínimo | Reglas extra |
|------|--------|--------------|
| Base | 8 chars | Rechazar contraseñas filtradas conocidas si la librería lo soporta |
| Tier 2 (Producto) | 10 chars | Ídem + MFA opcional |
| Tier 3 (Enterprise) | 12 chars | Ídem + MFA obligatorio para roles administrativos |

> El hashing lo hace la librería de autenticación con su algoritmo por defecto; no se reemplaza ni se reimplementa.
> Nunca fijar un máximo bajo de caracteres. Nunca truncar contraseñas.

---

### Rate Limiting por Tipo de Endpoint

Configuración base con `@nestjs/throttler` (y los límites propios de la librería de auth en `/api/auth/*`). Ajustar según tráfico real.

| Endpoint | Límite | Ventana | Notas |
|----------|--------|---------|-------|
| Auth (login, register, reset) | 5 req | 15 min | Protección anti-brute force |
| Endpoints públicos (GET sin auth) | 100 req | 1 min | Ajustar si hay bots legítimos |
| Endpoints autenticados (write) | 30 req | 1 min | POST/PATCH/DELETE |
| Endpoints admin | 200 req | 1 min | Usuarios internos, más permisivo |
| Webhooks entrantes | 50 req | 1 min | Por IP de origen |

> Multi-pod: storage del throttler en Redis (ver nota en §Base). Sin Redis, el límite es por instancia.

---

### CORS — Política por Defecto

```typescript
app.enableCors({
  origin: process.env.CORS_ORIGINS?.split(',') ?? [],  // Lista blanca explícita
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Request-ID'],
  credentials: true,   // Necesario para la cookie de sesión
  maxAge: 86400,       // 24h — cachea el preflight
});
```

> Nunca usar `origin: '*'` con `credentials: true`. La lista de orígenes de CORS y la de orígenes confiables de la librería de auth son la misma.

---

### Graceful Shutdown

```typescript
app.enableShutdownHooks(); // Maneja SIGTERM/SIGINT
// 1. onApplicationShutdown() en cada módulo
// 2. Cierre de conexiones DB y Redis
// 3. Exit del proceso
```

> En K8s: `terminationGracePeriodSeconds: 30` y `preStop: sleep 5` para drenar conexiones antes de SIGTERM.

---

### Seguridad HTTP — Headers Estándar

```typescript
await app.register(helmet, {
  contentSecurityPolicy: false,  // La API no sirve HTML; el CSP va en el frontend
  hsts: { maxAge: 31536000, includeSubDomains: true },
  frameguard: { action: 'deny' },
  noSniff: true,
});
```

> Swagger UI desactivado en producción siempre (`NODE_ENV !== 'production'`).

---

### Encriptación en Tránsito y en Reposo

| Aspecto | Estándar |
|---------|----------|
| TLS en tránsito | TLS 1.2+ obligatorio. Nunca HTTP en producción. |
| Campos sensibles en DB | Encriptar a nivel aplicación con AES-256-GCM: tokens de terceros, secretos de integraciones, datos personales críticos. |
| Variables de entorno | Nunca commitear `.env`. Gestor de secretos en producción. |
| Sesión | Cookie `httpOnly` + `Secure`; nunca tokens en el body ni en `localStorage`. |

> Qué campos del dominio se encriptan es decisión de cada proyecto.

---

### Referencia rápida de estándares por documento

| Decisión | Documento fuente |
|----------|-----------------|
| Capas del stack (por defecto, desvío, control) | `backend-stack.md` §Capas y tiers Base/Tier 1/Tier 2/Tier 3 |
| Sesión y contraseñas | `backend-stack.md` §Sesión y §Política de Contraseñas + `api-contract.md` |
| Rate limiting por endpoint | `backend-stack.md` §Rate Limiting |
| CORS, headers, Helmet | `backend-stack.md` §CORS + §Seguridad HTTP |
| Patrones de código (repos, guards, etc.) | `backend-patterns.md` |
| Contrato API (envelope, errores, paginación) | `api-contract.md` |
| Testing (cobertura, frameworks) | `testing-strategy.md` |
| CI/CD, Docker, K8s, environments | `infra-stack.md` |
| Desvíos del proyecto | ADR propios (ver `.agent/rules/playbook.md`) |
