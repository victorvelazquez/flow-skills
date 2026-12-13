# API Contract — Backend ↔ Frontend

> **Propósito:** fuente de verdad del contrato entre el backend NestJS y el frontend React: envelopes,
> errores, sesión, paginación, headers y cómo se comparte el contrato entre los dos lados.
> Cualquier cambio en el backend que afecte este contrato se escribe aquí primero.
> Sin versiones: cada librería usa la última estable al iniciar y la versión vive en el lockfile.
> Un proyecto que se aparta de este contrato lo deja escrito en un ADR propio; sin ADR, vale este documento
> (ver `.agent/rules/playbook.md`).
> Ver `backend-stack.md` y `frontend-stack.md` para las elecciones por defecto de cada lado y
> `error-catalog.md` para los códigos de error.

---

## Tabla de Contenidos

1. [Base URL y Versionado](#1-base-url-y-versionado)
2. [Envelope de Respuesta Exitosa](#2-envelope-de-respuesta-exitosa)
3. [Paginación](#3-paginación)
4. [Estructura de Errores](#4-estructura-de-errores)
5. [Códigos de Error](#5-códigos-de-error)
6. [Sesión — Cookie de la librería de autenticación](#6-sesión--cookie-de-la-librería-de-autenticación)
7. [Rutas de autenticación — `/api/auth/*`](#7-rutas-de-autenticación--apiauth)
8. [Headers](#8-headers)
9. [HTTP Status Codes usados](#9-http-status-codes-usados)
10. [Flujo de Sesión Completo](#10-flujo-de-sesión-completo)
11. [Cliente HTTP — fetch tipado](#11-cliente-http--fetch-tipado)
12. [Configuración de TanStack Query](#12-configuración-de-tanstack-query)
13. [Contrato compartido](#13-contrato-compartido)
14. [.NET — contrato desde el Swagger exportado](#14-net--contrato-desde-el-swagger-exportado)

---

## 1. Base URL y Versionado

```
Base URL:    https://api.example.com
Prefijo:     /api
Versión:     /v1  (en el path del controller — no URI versioning global de NestJS)

URL final:   https://api.example.com/api/v1/{recurso}

Ejemplos:
  GET  /api/v1/items
  POST /api/v1/items
  GET  /api/v1/items/:id
  *    /api/auth/*        ← handler de la librería de autenticación, sin versión (§7)
  GET  /api/health        ← sin versión
  GET  /api/docs          ← Swagger UI (solo fuera de producción)
```

> Nunca hardcodear la base URL en el cliente. Usar `VITE_API_BASE_URL` como variable de entorno.

---

## 2. Envelope de Respuesta Exitosa

Todas las respuestas exitosas de `/api/v1/*` (2xx con body) siguen el mismo envelope `{ data, meta }`.

### Recurso único (GET /:id, POST, PATCH)

```json
{
  "data": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "name": "My Item",
    "status": "active",
    "createdAt": "2026-01-01T12:00:00.000Z"
  },
  "meta": {
    "timestamp": "2026-01-01T12:00:00.123Z",
    "requestId": "f47ac10b-58cc-4372-a567-0e02b2c3d479"
  }
}
```

### Colección sin paginación (GET / sin query params de página)

```json
{
  "data": [ { "id": "...", "name": "..." }, { "..." } ],
  "meta": {
    "total": 5,
    "timestamp": "2026-01-01T12:00:00.123Z",
    "requestId": "f47ac10b-..."
  }
}
```

### Colección paginada (GET / con ?page=&limit=)

```json
{
  "data": [{ "id": "...", "name": "..." }],
  "meta": {
    "total": 142,
    "page": 2,
    "limit": 10,
    "totalPages": 15,
    "hasNextPage": true,
    "hasPreviousPage": true,
    "timestamp": "2026-01-01T12:00:00.123Z",
    "requestId": "f47ac10b-..."
  }
}
```

### DELETE exitoso

```
HTTP 204 No Content — sin body
```

> El envelope de éxito nunca lleva `error`, y el de error nunca lleva `data`: el status HTTP decide cuál llega.
> Las respuestas se arman con forma explícita; nunca se devuelve la entidad completa de la base (ver `backend-stack.md` §Validación).

---

## 3. Paginación

### Query params del request

| Param           | Tipo            | Default     | Máximo | Descripción               |
| --------------- | --------------- | ----------- | ------ | ------------------------- |
| `page`          | integer         | 1           | —      | Número de página (base 1) |
| `limit`         | integer         | 10          | 100    | Items por página          |
| `sortBy`        | string          | `createdAt` | —      | Campo de ordenamiento     |
| `sortDirection` | `asc` \| `desc` | `desc`      | —      | Dirección de ordenamiento |

```
GET /api/v1/items?page=2&limit=20&sortBy=name&sortDirection=asc
```

Los query params se validan con un esquema Zod como cualquier input; un valor fuera de rango devuelve `VAL_001`.

### Campos de meta de paginación

| Campo             | Tipo    | Descripción                                |
| ----------------- | ------- | ------------------------------------------ |
| `total`           | integer | Total de registros que cumplen los filtros |
| `page`            | integer | Página actual                              |
| `limit`           | integer | Items por página solicitados               |
| `totalPages`      | integer | `Math.ceil(total / limit)`                 |
| `hasNextPage`     | boolean | `page < totalPages`                        |
| `hasPreviousPage` | boolean | `page > 1`                                 |

> `hasNextPage` y `hasPreviousPage` ya están calculados por el backend — no recalcular en el frontend.

---

## 4. Estructura de Errores

Todos los errores de `/api/v1/*` siguen el mismo envelope `{ error: { ... } }`:

```json
{
  "error": {
    "code": "RESOURCE_001",
    "message": "Item not found",
    "statusCode": 404,
    "details": null,
    "timestamp": "2026-01-01T12:00:00.123Z",
    "requestId": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "path": "/api/v1/items/invalid-id"
  }
}
```

### Error de validación (422)

```json
{
  "error": {
    "code": "VAL_001",
    "message": "Validation failed",
    "statusCode": 422,
    "details": {
      "fields": [
        { "field": "name", "message": "Must not be empty" },
        { "field": "address.zip", "message": "Invalid format" }
      ]
    },
    "timestamp": "2026-01-01T12:00:00.123Z",
    "requestId": "f47ac10b-...",
    "path": "/api/v1/items"
  }
}
```

- `field` es el path del issue de Zod unido con puntos; el frontend lo pasa a `form.setError`.
- `details` nunca repite el valor recibido: podría ser una contraseña o un dato personal.

### Error interno (500)

```json
{
  "error": {
    "code": "SYS_001",
    "message": "Internal server error",
    "statusCode": 500,
    "details": null,
    "timestamp": "2026-01-01T12:00:00.123Z",
    "requestId": "f47ac10b-...",
    "path": "/api/v1/items"
  }
}
```

> Los errores 5xx **nunca** exponen el stack trace ni el mensaje interno, y su `details` es siempre `null`.
> El detalle va al logger y a Sentry, correlacionado por `requestId`.

### Tipos del contrato

```typescript
export interface PaginatedMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  timestamp: string;
  requestId: string;
}

export interface Envelope<T, M = { timestamp: string; requestId: string }> {
  data: T;
  meta: M;
}

export interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    statusCode: number;
    details: Record<string, unknown> | null;
    timestamp: string;
    requestId: string;
    path: string;
  };
}
```

Estos tipos viven en el contrato compartido (§13), no copiados a mano en cada repo.

---

## 5. Códigos de Error

Formato: `{DOMINIO}_{NNN}` — el frontend identifica el dominio sin inspeccionar el mensaje.
La lista completa, el status HTTP de cada código y la acción del frontend están en `error-catalog.md`.
Los más usados en el contrato:

| Código         | Status | Significado                         |
| -------------- | ------ | ----------------------------------- |
| `VAL_001`      | 422    | Error de validación (ver `details`) |
| `AUTH_001`     | 401    | Sin sesión válida                   |
| `AUTHZ_001`    | 403    | Sin permiso para la acción          |
| `RESOURCE_001` | 404    | Recurso no encontrado               |
| `SYS_004`      | 429    | Rate limit excedido                 |
| `SYS_001`      | 500    | Error interno                       |

---

## 6. Sesión — Cookie de la librería de autenticación

La autenticación la resuelve una **librería madura** (hoy Better Auth, ver `backend-stack.md` §Autenticación).
El contrato con el frontend es una **cookie de sesión**, no un token:

```
Set-Cookie: <cookie de sesión de la librería>; HttpOnly; Secure; SameSite=Lax; Path=/
```

| Aspecto     | Contrato                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------- |
| Transporte  | Cookie `httpOnly` + `Secure` + `SameSite` (valores en `backend-stack.md` §Sesión)            |
| Frontend    | **No guarda tokens**: ni en `localStorage`, ni en memoria, ni en Zustand                     |
| Envío       | El navegador la manda sola; el cliente HTTP usa `credentials: 'include'`                     |
| Renovación  | La librería la renueva con el uso; no hay endpoint de refresh ni lógica de refresh en el cliente |
| Validación  | Un guard global propio pide la sesión a la librería en cada request de `/api/v1/*`            |
| Sin sesión  | `401` con `AUTH_001`                                                                         |
| Tenant y permisos | Propios del producto: los resuelve nuestra API, no la librería (§13 y `backend-stack.md`) |

> Nunca `Authorization: Bearer` desde el navegador, ni un JWT emitido a mano. Si el proyecto adopta un
> proveedor externo (Keycloak u otro), el contrato de sesión lo define su ADR.

---

## 7. Rutas de autenticación — `/api/auth/*`

Las rutas de autenticación (registro, login, logout, recuperación de contraseña, verificación de email,
sesión actual) son **del handler de la librería**, montado en `/api/auth/*`:

- **No se reimplementan** como controllers propios, ni se envuelven en el envelope `{ data, meta }`.
- El frontend las consume **solo con el cliente de la librería** (`authClient.signIn.email(...)`,
  `authClient.signOut()`, `authClient.useSession()`; ver `frontend-stack.md` §11), nunca con el cliente HTTP de §11.
- Sus errores llegan con la forma y los códigos de la librería; el formulario de login los traduce a
  mensajes propios (ver `error-catalog.md` §3).
- Rate limit: el de la librería más el de `backend-stack.md` §Rate Limiting.

Lo que es del producto (perfil, tenant activo, permisos del usuario) se expone en `/api/v1/*` con el contrato normal:

```
GET /api/v1/me   → 200 { data: { user, tenant, permissions }, meta }
```

---

## 8. Headers

### Headers que el frontend envía

| Header         | Valor                           | Cuándo                                |
| -------------- | ------------------------------- | ------------------------------------- |
| `Cookie`       | Sesión de la librería           | Lo pone el navegador (`credentials: 'include'`) |
| `Content-Type` | `application/json`              | Requests con body (POST, PUT, PATCH)  |
| `X-Request-ID` | UUID v4 generado por el cliente | Opcional — mejora la correlación      |

### Headers que el backend retorna

| Header         | Valor                             | Significado                                       |
| -------------- | --------------------------------- | ------------------------------------------------- |
| `X-Request-ID` | UUID v4                           | ID de este request — también va en `meta`/`error` |
| `Content-Type` | `application/json; charset=utf-8` | —                                                 |
| `Retry-After`  | Segundos                          | Con `429` y `503`                                 |

> **CORS con credenciales:** el backend responde con el origen exacto (nunca `*`) y
> `Access-Control-Allow-Credentials: true`; la lista de orígenes es la misma que la de orígenes confiables
> de la librería de auth (ver `backend-stack.md` §CORS). En desarrollo, el proxy de Vite evita el CORS.

---

## 9. HTTP Status Codes usados

| Status                      | Cuándo                                             |
| --------------------------- | -------------------------------------------------- |
| `200 OK`                    | GET, PATCH, PUT exitosos                           |
| `201 Created`               | POST exitoso que crea un recurso                   |
| `204 No Content`            | DELETE exitoso — sin body                          |
| `400 Bad Request`           | Request malformado u `Origin` no permitido (`SYS_005`) |
| `401 Unauthorized`          | Sin sesión o sesión vencida (`AUTH_001`)           |
| `403 Forbidden`             | Sesión válida pero sin permiso (`AUTHZ_*`)         |
| `404 Not Found`             | Recurso no encontrado (`RESOURCE_001`)             |
| `409 Conflict`              | Recurso duplicado o en uso (`RESOURCE_002/003`)    |
| `422 Unprocessable Entity`  | Error de validación (`VAL_001`) o de negocio       |
| `429 Too Many Requests`     | Rate limit excedido (`SYS_004`)                    |
| `500 Internal Server Error` | Error inesperado del servidor                      |
| `503 Service Unavailable`   | App en shutdown o dependencia caída (`SYS_002`)    |

---

## 10. Flujo de Sesión Completo

```
┌─────────────────────────────────────────────────────────────────┐
│ Login                                                           │
│                                                                 │
│  1. authClient.signIn.email({ email, password })               │
│     → POST /api/auth/... (handler de la librería)              │
│     ← Set-Cookie: sesión (HttpOnly)                            │
│  2. authClient.useSession() pasa a tener usuario               │
│  3. GET /api/v1/me → tenant activo y permisos                  │
│  4. Redirigir al inicio                                        │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│ Request autenticado                                             │
│                                                                 │
│  1. El navegador envía la cookie (credentials: 'include')      │
│  2. GET /api/v1/items → 200 { data: [...], meta: {...} }       │
│  3. El hook del feature hace select: { items, meta }           │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│ Sesión vencida o cerrada en otro lado                           │
│                                                                 │
│  1. Request → 401 AUTH_001                                      │
│  2. El cliente HTTP llama a onUnauthorized():                  │
│     limpia la caché de TanStack Query y la sesión del cliente  │
│  3. Redirigir a /login?reason=session_expired                  │
└─────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│ Logout                                                          │
│                                                                 │
│  1. authClient.signOut()                                        │
│     La librería invalida la sesión en la base y borra la cookie│
│  2. queryClient.clear()                                         │
│  3. Redirigir a /login                                         │
└─────────────────────────────────────────────────────────────────┘
```

---

## 11. Cliente HTTP — fetch tipado

**Por defecto:** **un solo cliente `fetch` tipado** en `src/lib/api-client.ts`, sin dependencias.
El esqueleto está en `frontend-stack.md` §8; este es el contrato que cumple:

| Caso                     | Comportamiento                                                                |
| ------------------------ | ----------------------------------------------------------------------------- |
| Todo request             | Base URL de `VITE_API_BASE_URL`, `credentials: 'include'`, timeout con `AbortSignal` |
| `2xx` con body           | Devuelve el envelope tipado; opcionalmente lo valida con el esquema del contrato (§13) |
| `204`                    | Devuelve `undefined` sin leer el body                                         |
| Error con envelope       | Lanza `ApiError` con `status`, `code`, `message`, `requestId` y `details`     |
| Error sin envelope (proxy) | Lanza `ApiError` con `code: 'SYS_001'` y el `statusText` como mensaje       |
| Sin respuesta (red, timeout) | Deja pasar el error de `fetch`; TanStack Query decide si reintenta (§12)   |
| `401`                    | Llama a `onUnauthorized()` (§10) y además lanza el `ApiError`                 |
| Error 5xx                | Adjunta `requestId` al evento de Sentry (ver `frontend-stack.md` §15)         |

```typescript
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: Record<string, unknown> | null,
  ) {
    super(message);
  }
}
```

- Los componentes **nunca** usan el cliente ni `fetch`: lo hacen las funciones `api/` de cada feature, a través de los hooks (regla de lint, ver `frontend-stack.md` §7 y §14).
- El cliente no reintenta: los reintentos son de TanStack Query (§12).

**Desvío permitido:** **Axios**, si el proyecto lo justifica (progreso de subida de archivos, interceptores de un
proyecto heredado), con ADR. Cumple la misma tabla: una sola instancia con `withCredentials: true`, un interceptor
de respuesta que convierte el envelope en `ApiError` y llama a `onUnauthorized()` en `401`. Sigue sin manejar tokens.

**Control:** pruebas del cliente con MSW, una por fila de la tabla (éxito, `204`, error con envelope, error sin
envelope, sin respuesta, `401`, timeout); lint que impide importar `axios` sin ADR.

---

## 12. Configuración de TanStack Query

```typescript
// src/lib/query-client.ts
import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/lib/api-client';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      // No reintentar errores del cliente (4xx); sí red y 5xx, hasta 2 veces
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status < 500) && failureCount < 2,
      refetchOnWindowFocus: false,
    },
    mutations: {
      retry: 0, // Las mutaciones nunca se reintentan automáticamente
    },
  },
});
```

### Patrón de hook con unwrap

```typescript
// features/items/api/items.api.ts
export const getItems = (params: { page: number; limit: number }) =>
  api.get<Envelope<Item[], PaginatedMeta>>(`/api/v1/items?${new URLSearchParams(toQuery(params))}`);

// features/items/hooks/useItems.ts
export function useItems(params: { page: number; limit: number }) {
  return useQuery({
    queryKey: itemKeys.list(params),
    queryFn: () => getItems(params),
    select: (envelope) => ({ items: envelope.data, meta: envelope.meta }),
  });
}

// En el componente:
// const { data, isPending, error } = useItems({ page: 1, limit: 20 });
// data.items            → Item[]
// data.meta.hasNextPage → boolean
// error.code            → 'RESOURCE_001' | 'VAL_001' | ...
```

> La sesión se lee con `authClient.useSession()`; los datos del servidor, siempre con TanStack Query.
> Nunca se copian a Zustand.

---

## 13. Contrato compartido

**Problema:** que frontend y backend no difieran en la forma de un request o de una respuesta sin que nadie se entere.

**Por defecto, según cómo esté organizado el código:**

| Organización    | Cómo se comparte                                                                         | Quién valida                                       |
| --------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **Monorepo**    | Esquemas **Zod** en un paquete compartido (`packages/schemas`); los tipos salen de `z.infer` | El backend valida cada request con el esquema (`createZodDto`); el frontend usa el mismo esquema en sus formularios (`zodResolver`) |
| **Repos distintos** | Un **contrato versionado**: un paquete con los esquemas Zod publicado con semver, **o** la spec **OpenAPI** que genera el backend, con tipos generados en el frontend | **Cada lado valida lo que recibe**: el backend, el cuerpo y los params de cada request; el frontend, lo que necesita de las respuestas |

```typescript
// packages/schemas/src/item.ts
import { z } from 'zod';

export const createItemSchema = z.object({
  name: z.string().min(1).max(100),
  status: z.enum(['active', 'archived']),
});
export type CreateItemInput = z.infer<typeof createItemSchema>;

export const itemSchema = createItemSchema.extend({
  id: z.uuid(),
  createdAt: z.iso.datetime(),
});
export type Item = z.infer<typeof itemSchema>;
```

- El contrato incluye también los tipos de §4 (`Envelope`, `PaginatedMeta`, `ErrorEnvelope`).
- Un cambio que rompe el contrato (quitar un campo, cambiar un tipo, cambiar un código de error) es un **cambio mayor**:
  en monorepo se hace en el mismo PR para los dos lados; entre repos, con una versión mayor del paquete o de la spec,
  y el backend mantiene la versión anterior de la ruta (`/v1`) mientras haya clientes que la usan.
- Agregar un campo opcional o un código nuevo no rompe el contrato.

**Desvío permitido:** class-validator en un backend que ya lo usa; entonces el contrato entre los dos lados es la spec
OpenAPI, con tipos generados en el frontend.

**Control:**
- Monorepo: el typecheck de los dos lados rompe si el esquema cambia.
- Repos distintos: en CI, el backend genera la spec y se compara con la publicada (un cambio que rompe sin versión
  mayor falla); el frontend regenera los tipos y corre el typecheck.
- Pruebas de los esquemas con casos válidos e inválidos, y pruebas e2e de que un cuerpo inválido devuelve `422` con `VAL_001`.

---

## 14. .NET — contrato desde el Swagger exportado

**Problema:** en una API ASP.NET Core el contrato son los controladores, pero Swashbuckle arma el Swagger en runtime
(`/swagger/{doc}/swagger.json`) y nadie ve en el PR que una ruta o un campo cambió.

**Por defecto:** el Swagger se **exporta a un archivo y se commitea**, uno por documento, con un nombre que empiece con
`openapi` o `swagger` en minúsculas (`.json`, `.yaml` o `.yml`), fuera de `bin/` y `obj/`. Por ejemplo, `docs/openapi/openapi-<doc>.json`.

- Con la CLI de Swashbuckle (herramienta local `Swashbuckle.AspNetCore.Cli`, en `.config/dotnet-tools.json`), después del build:
  `dotnet swagger tofile --output docs/openapi/openapi-<doc>.json <ruta al .dll de la API> <doc>`.
- Con `Microsoft.Extensions.ApiDescription.Server`, que lo genera en cada build: `OpenApiDocumentsDirectory` apunta a
  `docs/openapi/`, y el nombre se cambia para que empiece con `openapi` (en .NET 9 o más,
  `<OpenApiGenerateDocumentsOptions>--file-name openapi</OpenApiGenerateDocumentsOptions>`). Los nombres por defecto
  (`<Proyecto>.json` y `<Proyecto>_<doc>.json`) no los ve ninguna compuerta.

**Qué hacen las compuertas de `flow-*` en un proyecto .NET** (paquete `packs/dotnet.json`):

- `/flow-pr` bloquea con `migration-rollback-missing` si la rama **borra o cambia** una línea del Swagger exportado sin
  `## Migración y rollback` en el cuerpo. Agregar rutas o campos no rompe el contrato y no pide nada.
- Lo mismo para las migraciones de EF Core que borran, renombran o alteran columnas o tablas.
- Las dependencias nuevas de `*.csproj` y `Directory.Packages.props` piden un motivo; la licencia sale del caché de NuGet.
- `/flow-review` marca `FromSqlRaw` con interpolación, `[AllowAnonymous]`, `catch` vacío, `BinaryFormatter` y secretos en
  `appsettings*.json`.

**Desvío permitido:** no commitear el export, por ejemplo en una API que nadie más consume. Entonces la compuerta no ve
los cambios de contrato: el riesgo lo explica la persona en el PR.

**Control:** en CI, volver a exportar el Swagger y fallar si difiere del commiteado o si aparece un documento nuevo sin
commitear (`git status --porcelain docs/openapi/` vacío), para que el archivo nunca quede atrás del código.

---

_Mantener actualizado cuando el backend cambie el formato de respuestas, los códigos de error o el flujo de sesión._
