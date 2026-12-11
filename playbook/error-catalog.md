# Error Catalog

> Fuente de verdad de los códigos de error de la API. El envelope de error está en `api-contract.md` §4.
> Sin versiones: cada librería usa la última estable al iniciar y la versión vive en el lockfile.
> Un proyecto que cambia un código o su status lo deja escrito en un ADR propio; sin ADR, vale este documento.
> En el backend, cada código se lanza con `DomainException` y lo serializa el `AllExceptionsFilter` global
> (ver `backend-stack.md` §Errores).

## Tabla de Contenidos
1. Convención de nomenclatura
2. Errores genéricos del sistema
3. Errores de autenticación (AUTH)
4. Errores de autorización (AUTHZ)
5. Errores de validación (VAL)
6. Errores de recursos (RESOURCE)
7. Errores de negocio (BIZ)
8. Errores de infraestructura (INFRA)
9. Cómo agregar nuevos códigos
10. Mapping en el Frontend

---

## §1 — Convención de nomenclatura

### Formato
```
{DOMAIN}_{NUMBER}
```

- **DOMAIN**: Dominio en mayúsculas, 3-8 caracteres
- **NUMBER**: 3 dígitos, empezando en 001

### Dominios reservados del sistema

| Dominio | Descripción |
|---------|-------------|
| `SYS` | Errores genéricos (internos, rate limit, request malformado) |
| `AUTH` | Autenticación (sesión) |
| `AUTHZ` | Autorización (tenant, permisos) |
| `VAL` | Validación de input |
| `RESOURCE` | Recursos no encontrados o en conflicto |
| `INFRA` | Infraestructura (DB, cache, servicios externos) |

### Dominios de negocio (ejemplos por proyecto)

| Dominio | Descripción |
|---------|-------------|
| `USER` | Dominio de usuarios |
| `PAYMENT` | Dominio de pagos |
| `ORDER` | Dominio de órdenes |
| `PRODUCT` | Dominio de productos |
| `NOTIF` | Notificaciones |

> 📌 Cada proyecto define sus dominios de negocio propios. El rango 001-099 es para errores comunes del dominio, 100+ para casos edge.
> Un código publicado no cambia de significado ni de status: hacerlo rompe el contrato (ver `api-contract.md` §13).

---

## §2 — Errores genéricos del sistema

| Código | HTTP | Mensaje | Cuándo |
|--------|------|---------|--------|
| `SYS_001` | 500 | Internal server error | Error no manejado — siempre loguearlo y reportarlo a Sentry |
| `SYS_002` | 503 | Service temporarily unavailable | App en shutdown o dependencia caída (con `Retry-After`) |
| `SYS_003` | 408 | Request timeout | Timeout en operación larga |
| `SYS_004` | 429 | Too many requests | Rate limit excedido (con `Retry-After`) |
| `SYS_005` | 400 | Bad request | Request malformado antes de validar (JSON inválido, u `Origin` no permitido en un método que cambia estado: `backend-patterns.md` §33) |

---

## §3 — Errores de autenticación (AUTH)

La autenticación es de la **librería madura** (hoy Better Auth). Hay dos fuentes de errores:

**1. Rutas de la librería (`/api/auth/*`):** login, registro, recuperación de contraseña y verificación de email
responden con la forma y los códigos **de la librería**, no con este catálogo. El frontend los recibe a través del
cliente de la librería y el formulario los traduce a mensajes propios (credenciales inválidas, email no verificado,
cuenta bloqueada por intentos). No se envuelven ni se reescriben en el backend.

**2. Nuestra API (`/api/v1/*`):** el guard global y los servicios propios usan estos códigos:

| Código | HTTP | Mensaje | Cuándo |
|--------|------|---------|--------|
| `AUTH_001` | 401 | Not authenticated | Sin cookie de sesión, o la librería no reconoce la sesión (vencida, cerrada) |
| `AUTH_002` | 403 | Fresh session required | Acción sensible y la sesión no es reciente (ver `backend-stack.md` §Sesión) |
| `AUTH_003` | 403 | Account disabled | La cuenta está deshabilitada por el producto |
| `AUTH_004` | 403 | Email not verified | El producto exige email verificado para esta acción |

### Implementación en NestJS

```typescript
// auth/domain/auth.errors.ts
import { HttpStatus } from '@nestjs/common';
import { DomainException } from '@common/exceptions/domain.exception';

export class NotAuthenticatedException extends DomainException {
  constructor() {
    super('AUTH_001', 'Not authenticated', HttpStatus.UNAUTHORIZED);
  }
}

export class FreshSessionRequiredException extends DomainException {
  constructor() {
    super('AUTH_002', 'Fresh session required', HttpStatus.FORBIDDEN);
  }
}
```

> Nunca se emiten ni se validan tokens a mano para producir estos errores: el guard le pide la sesión a la librería.

---

## §4 — Errores de autorización (AUTHZ)

Tenant y permisos son **propios del producto** (ver `backend-stack.md` §Multi-tenant y permisos).

| Código | HTTP | Mensaje | Cuándo |
|--------|------|---------|--------|
| `AUTHZ_001` | 403 | Insufficient permissions | El rol del usuario en el tenant activo no tiene el permiso (`@RequirePermission()`) |
| `AUTHZ_002` | 403 | Tenant access denied | El usuario no pertenece al tenant pedido |
| `AUTHZ_003` | 403 | Action not allowed in current state | Acción no permitida según el estado del recurso |

> Un recurso de otro tenant responde `RESOURCE_001` (404), no `AUTHZ_*`: no se revela que existe.

---

## §5 — Errores de validación (VAL)

| Código | HTTP | Mensaje | Cuándo |
|--------|------|---------|--------|
| `VAL_001` | 422 | Validation failed | El body, los query params o los params no cumplen el esquema Zod — ver `details.fields` |

Todos los problemas de forma (campo faltante, formato, rango, valor fuera de un enum) van en el mismo `VAL_001`,
uno por campo en `details.fields`. Las reglas de negocio que dependen del estado de los datos no son `VAL_*`:
usan el código de su dominio (§7).

### Estructura de `details` para VAL_001

```json
{
  "error": {
    "code": "VAL_001",
    "message": "Validation failed",
    "statusCode": 422,
    "details": {
      "fields": [
        { "field": "email", "message": "Invalid email address" },
        { "field": "address.zip", "message": "Invalid format" }
      ]
    },
    "timestamp": "2026-01-01T12:00:00.123Z",
    "requestId": "f47ac10b-...",
    "path": "/api/v1/users"
  }
}
```

- `field` es el path del issue de Zod unido con puntos.
- `details` **nunca** incluye el valor recibido: podría ser una contraseña o un dato personal.

### Implementación con Zod

El `ZodValidationPipe` global de `nestjs-zod` lanza `ZodValidationException`; el `AllExceptionsFilter` la traduce a `VAL_001`:

```typescript
// common/filters/all-exceptions.filter.ts (fragmento)
if (exception instanceof ZodValidationException) {
  const fields = exception.getZodError().issues.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  }));
  return this.reply(host, HttpStatus.UNPROCESSABLE_ENTITY, 'VAL_001', 'Validation failed', { fields });
}
```

**Desvío permitido:** en un proyecto que ya usa class-validator, el filtro traduce su `BadRequestException` al mismo
`VAL_001` con la misma forma de `details.fields`. El contrato con el frontend no cambia.

**Control:** prueba e2e de que un cuerpo inválido devuelve `422` con `VAL_001` y un elemento por campo.

---

## §6 — Errores de recursos (RESOURCE)

| Código | HTTP | Mensaje | Cuándo |
|--------|------|---------|--------|
| `RESOURCE_001` | 404 | Resource not found | El recurso no existe o es de otro tenant |
| `RESOURCE_002` | 409 | Resource already exists | Conflicto — email duplicado, slug duplicado |
| `RESOURCE_003` | 409 | Resource in use | No se puede eliminar porque tiene dependencias |
| `RESOURCE_004` | 410 | Resource deleted | El recurso existió pero fue eliminado (soft delete) |
| `RESOURCE_005` | 412 | Resource version conflict | Optimistic locking — alguien modificó el recurso antes |

---

## §7 — Errores de negocio (BIZ)

Los errores de negocio son domain-specific. Seguir la convención `{DOMAIN}_{NUMBER}`.

### Ejemplo: Dominio de Pagos

| Código | HTTP | Mensaje | Cuándo |
|--------|------|---------|--------|
| `PAYMENT_001` | 402 | Insufficient funds | Saldo insuficiente |
| `PAYMENT_002` | 422 | Payment method declined | Tarjeta rechazada |
| `PAYMENT_003` | 422 | Payment already processed | Idempotency key — pago ya procesado |
| `PAYMENT_004` | 422 | Invalid currency | Moneda no soportada |

### Ejemplo: Dominio de Órdenes

| Código | HTTP | Mensaje | Cuándo |
|--------|------|---------|--------|
| `ORDER_001` | 422 | Order already cancelled | No se puede cancelar una orden ya cancelada |
| `ORDER_002` | 422 | Order cannot be modified | La orden ya fue despachada |
| `ORDER_003` | 422 | Minimum order amount not met | Monto mínimo no alcanzado |

---

## §8 — Errores de infraestructura (INFRA)

> ⚠️ Estos errores no deben exponerse al cliente con detalles internos. El mensaje al cliente es siempre genérico; el detalle va al logger.

| Código | HTTP | Mensaje al cliente | Cuándo |
|--------|------|--------------------|--------|
| `INFRA_001` | 500 | Internal server error | Error de base de datos |
| `INFRA_002` | 500 | Internal server error | Error de conexión a Redis |
| `INFRA_003` | 502 | External service error | Error en un servicio externo (pagos, email, almacenamiento) |
| `INFRA_004` | 500 | Internal server error | Error en job/queue |

```typescript
// Loguear el detalle interno, exponer solo el código
logger.error({ code: 'INFRA_001', err: originalError }, 'Database connection failed');

// Responder al cliente sin detalles internos
throw new DomainException('INFRA_001', 'Internal server error', HttpStatus.INTERNAL_SERVER_ERROR);
```

---

## §9 — Cómo agregar nuevos códigos

1. **Elegí el dominio** — ¿es un error de sistema, auth, validación o negocio?
2. **Asigná el número** — siguiente disponible en el dominio
3. **Agregalo a este archivo** en la sección correcta
4. **Creá la exception class** en el módulo correspondiente
5. **Agregalo al contrato compartido** (`api-contract.md` §13) y al mapping del frontend (§10)
6. **Probalo**: una prueba e2e que provoque el error y verifique código y status

```typescript
// modules/orders/domain/order.errors.ts
export class OrderAlreadyCancelledException extends DomainException {
  constructor(orderId: string) {
    super(
      'ORDER_001',
      'Order already cancelled',
      HttpStatus.UNPROCESSABLE_ENTITY,
      { orderId }, // details: solo identificadores, nunca datos personales
    );
  }
}
```

---

## §10 — Mapping en el Frontend

El cliente HTTP convierte el envelope en un `ApiError` con `status`, `code`, `message`, `requestId` y `details`
(ver `api-contract.md` §11). El frontend decide qué hacer según el código.

### Estrategia de handling

```typescript
// lib/error-handler.ts
export type ErrorAction =
  | 'show-toast'      // Mostrar toast de error
  | 'show-inline'     // Mostrar error inline en el form
  | 'redirect-login'  // Redirigir a login
  | 'reauthenticate'  // Pedir la contraseña de nuevo (sesión reciente)
  | 'show-403'        // Estado de acceso denegado
  | 'show-404'        // Estado not found

export function getErrorAction(code: string): ErrorAction {
  if (code === 'AUTH_001') return 'redirect-login';   // el cliente HTTP ya llamó a onUnauthorized()
  if (code === 'AUTH_002') return 'reauthenticate';
  if (code.startsWith('AUTHZ_')) return 'show-403';
  if (code === 'RESOURCE_001') return 'show-404';
  if (code.startsWith('VAL_')) return 'show-inline';
  return 'show-toast';
}
```

### Mensajes para el usuario (i18n-ready)

```typescript
// lib/error-messages.ts
export const ERROR_MESSAGES: Record<string, string> = {
  // Auth y permisos
  AUTH_003: 'Tu cuenta está deshabilitada',
  AUTH_004: 'Necesitás verificar tu email antes de continuar',
  AUTHZ_001: 'No tenés permiso para hacer esto',

  // Recursos
  RESOURCE_001: 'El recurso que buscás no existe',
  RESOURCE_002: 'Ya existe un registro con esos datos',
  RESOURCE_003: 'No podés eliminar este elemento porque está siendo usado',

  // Sistema
  SYS_004: 'Demasiadas solicitudes. Esperá un momento e intentá de nuevo',

  // Default
  DEFAULT: 'Ocurrió un error inesperado. Intentá de nuevo',
};

export function getErrorMessage(code: string): string {
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.DEFAULT;
}
```

> Los errores del formulario de login vienen del cliente de la librería de auth (§3) y se traducen en ese formulario.

### Integración con TanStack Query

```typescript
// src/lib/query-client.ts — manejo centralizado de las mutaciones
import { MutationCache, QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  mutationCache: new MutationCache({
    onError: (error, _vars, _ctx, mutation) => {
      if (mutation.options.onError) return; // la mutación lo maneja (por ejemplo, un formulario)
      if (!(error instanceof ApiError)) return toast.error(getErrorMessage('DEFAULT'));
      if (getErrorAction(error.code) === 'show-toast') {
        toast.error(getErrorMessage(error.code), {
          description: error.requestId ? `ID: ${error.requestId}` : undefined,
        });
      }
    },
  }),
});
```

### Validación inline con React Hook Form

```typescript
// Cuando el backend retorna VAL_001, mapear los errores por campo al form
type FieldIssue = { field: string; message: string };

function handleApiError<T extends FieldValues>(error: unknown, setError: UseFormSetError<T>) {
  if (error instanceof ApiError && error.code === 'VAL_001') {
    const fields = (error.details?.fields ?? []) as FieldIssue[];
    fields.forEach(({ field, message }) => setError(field as Path<T>, { message }));
    return;
  }

  const code = error instanceof ApiError ? error.code : 'DEFAULT';
  setError('root', { message: getErrorMessage(code) });
}
```

> El esquema Zod compartido valida el formulario antes de enviarlo (`zodResolver`); `VAL_001` cubre lo que solo
> el servidor puede saber y los clientes desactualizados.

---

*Para el contrato completo del envelope de error, ver `api-contract.md` §4. Para las exception classes del backend, ver `backend-patterns.md` §5.*
