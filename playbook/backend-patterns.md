# Backend Patterns Reference — NestJS

> **Propósito:** Referencia única de patrones arquitectónicos para proyectos NestJS profesionales.
> Agnóstica al dominio — los ejemplos usan `Item`/`Entity` como placeholder.
> Cada patrón incluye implementación lista para copiar, justificación y gotchas.
> Stack por defecto: Fastify · Prisma · Pino · Zod (`nestjs-zod`) · librería de autenticación madura (hoy Better Auth)
> con tenant y permisos propios · Vitest. Sin versiones: viven en el lockfile.
> Ver `backend-stack.md` para el stack completo con tiers; si este documento lo contradice, gana `backend-stack.md`.
> Ver `api-contract.md` para el contrato de API entre frontend y backend.

---

## Tabla de Contenidos

1. [Estructura de Módulos](#1-estructura-de-módulos)
2. [DTOs y Validación](#2-dtos-y-validación)
3. [Respuestas HTTP — Envelope Pattern](#3-respuestas-http--envelope-pattern)
4. [Paginación](#4-paginación)
5. [Manejo de Errores y Excepciones](#5-manejo-de-errores-y-excepciones)
6. [Autenticación y Guards](#6-autenticación-y-guards)
7. [Interceptors](#7-interceptors)
8. [Decoradores Personalizados](#8-decoradores-personalizados)
9. [Servicios — Patrones Comunes](#9-servicios--patrones-comunes)
10. [Repository Pattern](#10-repository-pattern)
11. [PrismaService — Patrón Wrapper](#11-prismaservice--patrón-wrapper)
12. [Logging y Request Tracing](#12-logging-y-request-tracing)
13. [Configuración — registerAs](#13-configuración--registeras)
14. [Caché](#14-caché)
15. [Seguridad](#15-seguridad)
16. [Health Checks](#16-health-checks)
17. [File Upload y Storage](#17-file-upload-y-storage)
18. [Multi-tenant](#18-multi-tenant)
19. [BullMQ — Jobs y Workers](#19-bullmq--jobs-y-workers)
20. [Testing Patterns](#20-testing-patterns)
21. [Bootstrap — main.ts](#21-bootstrap--maints)
22. [OpenAPI / Swagger](#22-openapi--swagger)
23. [Checklist de Setup Inicial](#23-checklist-de-setup-inicial)
24. [Email Transaccional](#24-email-transaccional)
25. [WebSockets y Server-Sent Events (SSE)](#25-websockets-y-server-sent-events-sse-tier-2)
26. [RBAC Granular: Autorización a nivel de recurso](#26-rbac-granular-autorización-a-nivel-de-recurso-tier-2)
27. [Database Seeding](#27--database-seeding-base)
28. [Optimistic Locking con Prisma](#28--optimistic-locking-tier-2)
29. [Bull Board: Monitoreo de Queues](#29--bull-board-monitoreo-de-queues-tier-2)
30. [Consultas N+1](#30--consultas-n1-base)
31. [Restricciones en la base](#31--restricciones-en-la-base-base)
32. [Idempotencia](#32--idempotencia-tier-2)
33. [CSRF](#33--csrf-base)
34. [Diseño de módulos y servicios](#34--diseño-de-módulos-y-servicios-base)

---

## 1. Estructura de Módulos

`[Base]` — Aplicar en todo proyecto.

### Estructura de directorios

```
src/
├── common/
│   ├── constants/         # error-codes.ts, permissions.ts
│   ├── decorators/        # @Public, @RequirePermission, @CurrentUser, @Auth, @AuditAction, @SkipResponseTransform
│   ├── dto/               # pagination.dto.ts, api-response.dto.ts
│   ├── exceptions/        # domain.exception.ts
│   ├── filters/           # all-exceptions.filter.ts
│   ├── guards/            # session.guard.ts, permissions.guard.ts, throttler.guard.ts
│   ├── interceptors/      # response.interceptor.ts, request-logging.interceptor.ts, audit-log.interceptor.ts
│   ├── middleware/        # request-id.middleware.ts
│   ├── pipes/             # app-validation.pipe.ts
│   ├── services/          # pino-logger.service.ts, request-context.service.ts
│   └── utils/             # sanitize.utils.ts, security.utils.ts
├── auth/                  # auth.ts (instancia de la librería), auth.module.ts, me.controller.ts
├── tenant/                # tenant.guard.ts, memberships.service.ts
├── config/                # app.config.ts, env.schema.ts
├── health/                # health.controller.ts, prisma-health.indicator.ts
├── prisma/                # prisma.service.ts, prisma.module.ts
└── modules/
    └── items/
        ├── __tests__/
        │   ├── items.controller.spec.ts
        │   └── items.service.spec.ts
        ├── dto/           # createZodDto(...) sobre los esquemas compartidos
        │   ├── create-item.dto.ts
        │   ├── update-item.dto.ts
        │   ├── item-filters.dto.ts
        │   └── item-response.dto.ts
        ├── interfaces/
        │   └── item.types.ts
        ├── items.controller.ts
        ├── items.service.ts
        └── items.module.ts
```

### Convenciones de nomenclatura

| Elemento          | Convención               | Ejemplo                 |
| ----------------- | ------------------------ | ----------------------- |
| Módulo            | `{name}.module.ts`       | `items.module.ts`       |
| Controller        | `{name}.controller.ts`   | `items.controller.ts`   |
| Service           | `{name}.service.ts`      | `items.service.ts`      |
| Repository        | `{name}.repository.ts`   | `items.repository.ts`   |
| DTO creación      | `create-{name}.dto.ts`   | `create-item.dto.ts`    |
| DTO actualización | `update-{name}.dto.ts`   | `update-item.dto.ts`    |
| DTO filtros       | `{name}-filters.dto.ts`  | `item-filters.dto.ts`   |
| DTO respuesta     | `{name}-response.dto.ts` | `item-response.dto.ts`  |
| Interfaces/types  | `{name}.types.ts`        | `item.types.ts`         |
| Tests             | `{name}.spec.ts`         | `items.service.spec.ts` |
| Clases            | PascalCase               | `ItemsService`          |
| Métodos/variables | camelCase                | `findById`              |
| Constantes        | UPPER_SNAKE_CASE         | `MAX_PAGE_SIZE`         |
| Enums             | PascalCase               | `ItemStatus`            |

### Template de módulo

```typescript
// items.module.ts
import { Module } from '@nestjs/common';
import { ItemsController } from './items.controller';
import { ItemsService } from './items.service';

@Module({
  controllers: [ItemsController],
  providers: [ItemsService],
  exports: [ItemsService], // solo si otros módulos lo necesitan
})
export class ItemsModule {}
```

### Template de controller

```typescript
// items.controller.ts
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  ParseUUIDPipe,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { ItemsService } from './items.service';
import { CreateItemDto } from './dto/create-item.dto';
import { UpdateItemDto } from './dto/update-item.dto';
import { ItemFiltersDto } from './dto/item-filters.dto';
import { Auth } from '@/common/decorators/auth.decorator';
import { AuditAction } from '@/common/decorators/audit-action.decorator';

@ApiTags('Items')
@Controller('v1/items')
export class ItemsController {
  constructor(private readonly itemsService: ItemsService) {}

  @Post()
  @Auth('items:write')
  @AuditAction('ITEM_CREATE')
  @ApiOperation({ summary: 'Create a new item' })
  async create(@Body() dto: CreateItemDto) {
    return this.itemsService.create(dto);
  }

  @Get()
  @Auth('items:read')
  @ApiOperation({ summary: 'List items with pagination' })
  async findAll(@Query() filters: ItemFiltersDto) {
    return this.itemsService.findAll(filters);
  }

  @Get(':id')
  @Auth('items:read')
  @ApiOperation({ summary: 'Get item by ID' })
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.itemsService.findById(id);
  }

  @Patch(':id')
  @Auth('items:write')
  @AuditAction('ITEM_UPDATE')
  @ApiOperation({ summary: 'Update item' })
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateItemDto) {
    return this.itemsService.update(id, dto);
  }

  @Delete(':id')
  @Auth('items:write')
  @AuditAction('ITEM_DELETE')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete item' })
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.itemsService.remove(id);
  }
}
```

### Módulo con forwardRef (dependencias circulares)

```typescript
// cats.module.ts
import { Module, forwardRef } from '@nestjs/common';
import { DogsModule } from '../dogs/dogs.module';

@Module({
  imports: [forwardRef(() => DogsModule)],
  exports: [CatsService],
})
export class CatsModule {}

// En el service que usa la dependencia circular:
// constructor(@Inject(forwardRef(() => DogsService)) private dogsService: DogsService) {}
```

> **Gotchas**
>
> - `ParseUUIDPipe` en todos los `:id` params — valida antes de llegar al service.
> - Versioning `/v1/` en el path del controller, no en el global prefix, para permitir versiones mixtas.
> - `@HttpCode(HttpStatus.NO_CONTENT)` en endpoints DELETE sin body.
> - `forwardRef` es último recurso — suele indicar módulos que deberían refactorizarse.

---

## 2. DTOs y Validación

`[Base]` — Aplicar en todo proyecto. Zod con `nestjs-zod` (ver `backend-stack.md` §Validación).

Cada forma se define **una sola vez** como esquema Zod. En un monorepo, el esquema vive en el paquete compartido
(`packages/schemas`) y lo usan frontend y backend; entre repos distintos se comparte el contrato (paquete versionado
u OpenAPI) y cada lado valida lo que recibe. El DTO de NestJS se deriva del esquema con `createZodDto`.

### Pipe global

```typescript
// src/common/pipes/app-validation.pipe.ts
import { ZodValidationPipe } from 'nestjs-zod';

// Valida body, query y params contra el esquema del DTO y lanza ZodValidationException;
// el AllExceptionsFilter la traduce a VAL_001 con details.fields (§5 y error-catalog.md §5).
export class AppValidationPipe extends ZodValidationPipe {}

// app.module.ts
providers: [
  { provide: APP_PIPE, useClass: AppValidationPipe },
  { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor }, // respuestas con forma explícita
],
```

### Esquema y DTO de creación

```typescript
// packages/schemas/src/items.ts — compartido con el frontend
import { z } from 'zod';

export const itemStatusSchema = z.enum(['active', 'archived']);

export const createItemSchema = z.strictObject({
  name: z.string().trim().min(2).max(120),
  email: z.email().trim().toLowerCase(), // normaliza antes de guardar
  status: itemStatusSchema.default('active'),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;
```

```typescript
// src/modules/items/dto/create-item.dto.ts
import { createZodDto } from 'nestjs-zod';
import { createItemSchema } from '@repo/schemas';

export class CreateItemDto extends createZodDto(createItemSchema) {}
```

> Las contraseñas no pasan por nuestros DTOs: registro, login y cambio de contraseña son rutas de la librería de
> autenticación (`/api/auth/*`), con sus propias reglas (ver `backend-stack.md` §Política de Contraseñas).

### DTO de actualización

```typescript
// packages/schemas/src/items.ts
// .omit() excluye campos que no se actualizan; .partial() hace el resto opcional
export const updateItemSchema = createItemSchema.omit({ email: true }).partial();

// src/modules/items/dto/update-item.dto.ts
export class UpdateItemDto extends createZodDto(updateItemSchema) {}
```

### DTO de respuesta

```typescript
// packages/schemas/src/items.ts
export const itemResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  status: itemStatusSchema,
  createdAt: z.date(),
  // NUNCA incluir: contraseñas, tokens, datos sensibles
});

// src/modules/items/dto/item-response.dto.ts
export class ItemResponseDto extends createZodDto(itemResponseSchema) {}

// En el controller: el ZodSerializerInterceptor recorta la respuesta al esquema
@ZodSerializerDto(ItemResponseDto)
@Get(':id')
findOne(@Param('id', ParseUUIDPipe) id: string) { ... }
```

### Validaciones condicionales y anidadas

```typescript
// packages/schemas/src/orders.ts
const cardDetailsSchema = z.object({
  cardNumber: z.string(),
  expiryDate: z.string(),
});

// cardDetails solo existe (y es obligatorio) cuando paymentMethod === 'card'
export const createOrderSchema = z.discriminatedUnion('paymentMethod', [
  z.object({ paymentMethod: z.literal('card'), cardDetails: cardDetailsSchema, notes: z.string().optional() }),
  z.object({ paymentMethod: z.literal('transfer'), notes: z.string().optional() }),
]);

export class CreateOrderDto extends createZodDto(createOrderSchema) {}
```

### Composición de esquemas

```typescript
// Solo campos específicos
export const itemSummarySchema = createItemSchema.pick({ name: true, email: true });

// Todos excepto algunos
export const publicItemSchema = createItemSchema.omit({ email: true });

// Combinación de dos esquemas
export const filterItemsSchema = createItemSchema.partial().extend(paginationSchema.shape);
```

### Reglas reutilizables

```typescript
// packages/schemas/src/common.ts
const SAFE_STRING_PATTERN = /^[a-zA-Z0-9\s\-_.@]+$/;

export const safeString = z.string().regex(SAFE_STRING_PATTERN, 'Contains invalid characters');

// Teléfono en formato E.164 (por ejemplo +5491112345678)
export const phoneE164 = z.string().regex(/^\+[1-9]\d{7,14}$/, 'Phone must be in E.164 format');

// Booleans en query params: 'true' / 'false' llegan como string
export const queryBoolean = z.stringbool();
```

> **Gotchas**
>
> - `z.strictObject` rechaza campos no declarados; `z.object` los descarta en silencio. Usar `strictObject` en las entradas.
> - Los query params llegan como string: `z.coerce.number()` para números y `z.stringbool()` para booleans.
> - Normalizar en el esquema (`.trim()`, `.toLowerCase()`) — el dato llega limpio al service.
> - El mensaje de cada issue viaja en `details.fields`, pero **nunca** el valor recibido (ver `error-catalog.md` §5).
> - **Desvío:** class-validator + class-transformer solo en proyectos que ya lo usan; el filtro traduce su error al
>   mismo `VAL_001` con la misma forma de `details.fields`.

---

## 3. Respuestas HTTP — Envelope Pattern

`[Base]` — Aplicar en todo proyecto.

Todas las respuestas se envuelven en `{ data, meta }` mediante `ResponseInterceptor` global. El campo `meta` lleva `timestamp`, `requestId` y — en respuestas paginadas — campos de navegación.

```
// Recurso único
{ "data": { "id": "uuid", "name": "..." }, "meta": { "timestamp": "...", "requestId": "..." } }

// Colección paginada
{ "data": [...], "meta": { "total": 100, "page": 1, "limit": 10, "totalPages": 10, "hasNextPage": true, "hasPreviousPage": false, "timestamp": "...", "requestId": "..." } }

// DELETE → HTTP 204, sin body
```

### DTOs de respuesta

```typescript
// src/common/dto/api-response.dto.ts
export class BaseMetaDto {
  timestamp: string;
  requestId?: string;
}

export class CollectionMetaDto extends BaseMetaDto {
  total: number;
}

export class PaginationMetaDto extends CollectionMetaDto {
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export class ApiResponseDto<T> {
  data: T;
  meta: BaseMetaDto | CollectionMetaDto | PaginationMetaDto;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    timestamp: string;
    requestId?: string;
  };
}
```

### PaginatedResponseDto con factory estático

```typescript
// src/common/dto/paginated-response.dto.ts
import { ApiProperty } from '@nestjs/swagger';

export class PaginatedResponseDto<T> {
  @ApiProperty({ isArray: true })
  data: T[];

  @ApiProperty({ type: PaginationMetaDto })
  meta: PaginationMetaDto;

  constructor(data: T[], meta: PaginationMetaDto) {
    this.data = data;
    this.meta = meta;
  }

  static create<T>(data: T[], page: number, limit: number, total: number): PaginatedResponseDto<T> {
    const totalPages = Math.ceil(total / limit);
    return new PaginatedResponseDto(data, {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
      timestamp: new Date().toISOString(),
    } as PaginationMetaDto);
  }

  static empty<T>(page: number, limit: number): PaginatedResponseDto<T> {
    return PaginatedResponseDto.create<T>([], page, limit, 0);
  }

  map<U>(mapper: (item: T) => U): PaginatedResponseDto<U> {
    return new PaginatedResponseDto(this.data.map(mapper), this.meta);
  }
}
```

### ResponseInterceptor

```typescript
// src/common/interceptors/response.interceptor.ts
import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { Reflector } from '@nestjs/core';
import { SKIP_RESPONSE_TRANSFORM_KEY } from '@/common/decorators/skip-response-transform.decorator';
import { RequestContextService } from '@/common/services/request-context.service';

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly requestContext: RequestContextService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_RESPONSE_TRANSFORM_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (skip) return next.handle();

    const requestId = this.requestContext.getRequestId();

    return next.handle().pipe(
      map((data: unknown) => {
        if (this.isEnvelopedResponse(data)) {
          const enveloped = data as { data: unknown; meta: Record<string, unknown> };
          return {
            data: enveloped.data,
            meta: { ...enveloped.meta, timestamp: new Date().toISOString(), requestId },
          };
        }
        return { data, meta: { timestamp: new Date().toISOString(), requestId } };
      }),
    );
  }

  private isEnvelopedResponse(data: unknown): boolean {
    return typeof data === 'object' && data !== null && 'data' in data && 'meta' in data;
  }
}
```

### Registro global y decorator de bypass

```typescript
// app.module.ts
providers: [
  { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
],

// src/common/decorators/skip-response-transform.decorator.ts
import { SetMetadata } from '@nestjs/common';
export const SKIP_RESPONSE_TRANSFORM_KEY = 'skipResponseTransform';
export const SkipResponseTransform = () => SetMetadata(SKIP_RESPONSE_TRANSFORM_KEY, true);

// Uso en endpoints de formato fijo (por ejemplo, un webhook cuyo proveedor exige una respuesta exacta):
@SkipResponseTransform()
@Public()
@Post('v1/webhooks/payments')
async handlePaymentWebhook() { ... }
```

> **Gotchas**
>
> - El interceptor detecta `{ data, meta }` existente para no doble-envolver.
> - HTTP 204 (DELETE): usar `@HttpCode(HttpStatus.NO_CONTENT)` — el interceptor no se aplica.
> - Las rutas de autenticación (`/api/auth/*`) son del handler de la librería, montado en Fastify fuera del
>   pipeline de Nest (§6): no pasan por este interceptor ni se envuelven (ver `api-contract.md` §7).

---

## 4. Paginación

`[Base]`

### PaginationDto base

```typescript
// packages/schemas/src/pagination.ts — compartido con el frontend
import { z } from 'zod';

export const sortDirectionSchema = z.enum(['asc', 'desc']);

// Los query params llegan como string: z.coerce.number() los convierte antes de validar
export const paginationSchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  sortBy: z.string().optional(),
  sortDirection: sortDirectionSchema.default('desc'),
});
```

```typescript
// src/common/dto/pagination.dto.ts
import { createZodDto } from 'nestjs-zod';
import { paginationSchema } from '@repo/schemas';

export class PaginationDto extends createZodDto(paginationSchema) {}
```

### PaginationHelper

```typescript
// src/common/dto/pagination.dto.ts (continuación)
export class PaginationHelper {
  static getSkipTake(page: number, limit: number): { skip: number; take: number } {
    return { skip: (page - 1) * limit, take: limit };
  }
}
```

### DTO de filtros extendido

```typescript
// packages/schemas/src/items.ts
export const itemFiltersSchema = paginationSchema.extend({
  search: z.string().trim().min(1).optional(),
  status: itemStatusSchema.optional(),
});

// src/modules/items/dto/item-filters.dto.ts
import { createZodDto } from 'nestjs-zod';
import { itemFiltersSchema } from '@repo/schemas';

export class ItemFiltersDto extends createZodDto(itemFiltersSchema) {}
```

### Service con paginación (Prisma)

```typescript
async findAll(filters: ItemFiltersDto): Promise<PaginatedResponse<ItemResponseDto>> {
  const { page, limit, sortBy = 'createdAt', sortDirection = 'desc', search, status } = filters;
  const { skip } = PaginationHelper.getSkipTake(page, limit);

  const where = {
    deletedAt: null,
    ...(status && { status }),
    ...(search && {
      OR: [
        { name: { contains: search, mode: 'insensitive' as const } },
        { email: { contains: search, mode: 'insensitive' as const } },
      ],
    }),
  };

  // count y findMany en paralelo — nunca en secuencia
  const [total, items] = await Promise.all([
    this.prisma.item.count({ where }),
    this.prisma.item.findMany({ where, skip, take: limit, orderBy: { [sortBy]: sortDirection } }),
  ]);

  const totalPages = Math.ceil(total / limit);
  return {
    data: items.map(this.mapToResponseDto),
    meta: {
      total,
      page,
      limit,
      totalPages,
      hasNextPage: page < totalPages,
      hasPreviousPage: page > 1,
    },
  };
}
```

### Cursor-based pagination `[Tier 2]`

El offset pagination tiene problemas de consistencia en listas que cambian frecuentemente (items duplicados o saltados en la siguiente página). Recomendado desde que la tabla supere los 10k registros o cuando los datos se actualizan frecuentemente.

```typescript
// Cursor-based pagination con Prisma [Tier 2]
// Usar cuando: tabla > 10k registros O datos se actualizan frecuentemente

// Esquema y DTO
export const cursorPaginationSchema = z.strictObject({
  cursor: z.string().optional(), // ID del último item visto (base64 encoded)
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export class CursorPaginationDto extends createZodDto(cursorPaginationSchema) {}

// Repository
async findAllWithCursor(dto: CursorPaginationDto) {
  const { cursor, limit = 20 } = dto;

  const items = await this.prisma.item.findMany({
    take: limit + 1, // traer uno extra para saber si hay nextPage
    ...(cursor && {
      cursor: { id: Buffer.from(cursor, 'base64').toString('utf-8') },
      skip: 1, // skip el cursor item
    }),
    orderBy: { createdAt: 'desc' },
  });

  const hasNextPage = items.length > limit;
  const data = hasNextPage ? items.slice(0, -1) : items;
  const nextCursor = hasNextPage
    ? Buffer.from(data[data.length - 1].id).toString('base64')
    : null;

  return {
    data,
    meta: {
      nextCursor,
      hasNextPage,
      limit,
    },
  };
}
```

> ⚠️ **Offset vs Cursor**: Con offset pagination, si se inserta un item mientras el usuario pagina, verá items duplicados o saltará items. Con cursor pagination esto no ocurre. Desventaja: no se puede saltar a una página arbitraria (no hay "ir a página 5").

> **Gotchas**
>
> - `Promise.all([count, findMany])` — ejecutarlos en secuencia duplica la latencia.
> - `skip = (page - 1) * limit`, nunca `page * limit`.
> - `.max(100)` en `limit` — evita queries que traigan miles de registros.
> - Validar `sortBy` contra campos permitidos si se expone al usuario.

---

## 5. Manejo de Errores y Excepciones

`[Base]`

### DomainException

```typescript
// src/common/exceptions/domain.exception.ts
import { HttpException, HttpStatus } from '@nestjs/common';

export class DomainException extends HttpException {
  constructor(
    public readonly code: string,
    message: string,
    status: HttpStatus = HttpStatus.BAD_REQUEST,
    public readonly details?: Record<string, unknown>,
  ) {
    super({ code, message, statusCode: status, details }, status);
  }
}
```

### Error codes

```typescript
// src/common/constants/error-codes.ts
// Alineado con error-catalog.md. Las rutas /api/auth/* responden con los códigos de la librería, no con estos.
export const ErrorCodes = {
  // Autenticación (error-catalog.md §3)
  AUTH_001: 'AUTH_001', // Not authenticated
  AUTH_002: 'AUTH_002', // Fresh session required
  AUTH_003: 'AUTH_003', // Account disabled
  AUTH_004: 'AUTH_004', // Email not verified
  // Autorización (§4)
  AUTHZ_001: 'AUTHZ_001', // Insufficient permissions
  AUTHZ_002: 'AUTHZ_002', // Tenant access denied
  AUTHZ_003: 'AUTHZ_003', // Action not allowed in current state
  // Validación (§5)
  VAL_001: 'VAL_001', // Validation failed — details.fields
  // Recursos (§6)
  RESOURCE_001: 'RESOURCE_001', // Not found (o de otro tenant)
  RESOURCE_002: 'RESOURCE_002', // Already exists
  RESOURCE_003: 'RESOURCE_003', // In use
  RESOURCE_004: 'RESOURCE_004', // Deleted
  RESOURCE_005: 'RESOURCE_005', // Version conflict
  // Sistema (§2)
  SYS_001: 'SYS_001', // Internal server error
  SYS_004: 'SYS_004', // Too many requests
  SYS_005: 'SYS_005', // Bad request — JSON inválido u origen no permitido (§33)
  // Negocio: {DOMINIO}_{NNN} propios del proyecto (§7)
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
```

### AllExceptionsFilter — con HttpAdapterHost (Fastify-safe)

```typescript
// src/common/filters/all-exceptions.filter.ts
import { randomUUID } from 'node:crypto';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ZodValidationException } from 'nestjs-zod';
import { DomainException } from '@/common/exceptions/domain.exception';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<{ requestId?: string }>();
    const requestId = request.requestId ?? randomUUID();
    const isProd = process.env.NODE_ENV === 'production';

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let code = 'SYS_001';
    let details: unknown = null;

    if (exception instanceof DomainException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse() as { message: string; code: string; details?: unknown };
      message = res.message;
      code = res.code;
      details = res.details ?? null;
      if (statusCode >= 500) {
        this.logger.error({ message, code, requestId });
      } else {
        this.logger.warn({ message, code, requestId });
      }
    } else if (exception instanceof ZodValidationException) {
      // Error del AppValidationPipe (§2) → VAL_001 (error-catalog.md §5). Nunca se devuelve el valor recibido.
      statusCode = HttpStatus.UNPROCESSABLE_ENTITY;
      message = 'Validation failed';
      code = 'VAL_001';
      details = {
        fields: exception.getZodError().issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      };
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const res = exception.getResponse() as Record<string, unknown>;
      message = (res.message as string) ?? 'Exception';
      code = `HTTP_${statusCode}`;
    } else {
      this.logger.error(
        `[${requestId}] Unexpected error`,
        exception instanceof Error ? exception.stack : String(exception),
      );
      if (!isProd) message = String(exception);
    }

    const body = {
      error: {
        code,
        message,
        statusCode,
        details: isProd && statusCode >= 500 ? null : details,
        timestamp: new Date().toISOString(),
        requestId,
        path: String(httpAdapter.getRequestUrl(ctx.getRequest())),
      },
    };

    httpAdapter.reply(ctx.getResponse(), body, statusCode);
  }
}
```

### Registro

```typescript
// main.ts — registrar con HttpAdapterHost (Fastify-safe)
const httpAdapterHost = app.get(HttpAdapterHost);
app.useGlobalFilters(new AllExceptionsFilter(httpAdapterHost));
```

### Patrón de uso en services

```typescript
async findById(id: string): Promise<ItemResponseDto> {
  const item = await this.prisma.item.findFirst({ where: { id, deletedAt: null } });
  if (!item) {
    throw new DomainException(ErrorCodes.RESOURCE_001, 'Item not found', HttpStatus.NOT_FOUND);
  }
  return this.mapToResponseDto(item);
}

// Siempre re-throw DomainException antes de envolver
async someOperation(id: string): Promise<void> {
  try {
    // ...
  } catch (error) {
    if (error instanceof DomainException) throw error;
    this.logger.error('Unexpected error', { error, id });
    throw new DomainException(ErrorCodes.SYS_001, 'Internal server error', HttpStatus.INTERNAL_SERVER_ERROR);
  }
}
```

> **Gotchas**
>
> - `HttpAdapterHost` hace el filter agnóstico al HTTP adapter (Express/Fastify).
> - Registrar con `useGlobalFilters` en `main.ts` — no como `APP_FILTER` si usa `HttpAdapterHost`.
> - En prod, los errores 500 nunca exponen el stack ni el mensaje interno.
> - Re-throw `DomainException` siempre — evita perder el código original.
> - La rama de `ZodValidationException` va antes que la de `HttpException`: la extiende.
> - Un recurso de otro tenant responde `RESOURCE_001` (404), no `AUTHZ_*`: no se revela que existe.

---

## 6. Autenticación y Guards

`[Base]` — Librería de autenticación madura (hoy Better Auth); tenant y permisos propios (ver `backend-stack.md`
§Autenticación y §Multi-tenant y permisos).

La librería resuelve **quién es** el usuario (registro, login, sesión, recuperación de contraseña, verificación de
email). El producto resuelve **en qué tenant está** (§18) y **qué puede hacer** (permisos propios). Nunca se emiten
ni se validan tokens a mano.

### Instancia de la librería y handler

```typescript
// src/auth/auth.ts
import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import type { PrismaClient } from '@prisma/client';

export const AUTH = Symbol('AUTH');

export function createAuth(prisma: PrismaClient, env: { secret: string; baseUrl: string; corsOrigins: string[] }) {
  return betterAuth({
    database: prismaAdapter(prisma, { provider: 'postgresql' }), // tablas de la librería en nuestra base
    secret: env.secret, // AUTH_SECRET
    baseURL: env.baseUrl, // AUTH_BASE_URL
    basePath: '/api/auth',
    trustedOrigins: env.corsOrigins, // la misma lista que CORS (backend-stack.md §CORS)
    emailAndPassword: { enabled: true, requireEmailVerification: true },
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type SessionUser = Auth['$Infer']['Session']['user'];
```

```typescript
// src/auth/auth.handler.ts — el handler se monta en Fastify, fuera del pipeline de Nest
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { AUTH, type Auth } from './auth';

export function mountAuthHandler(app: NestFastifyApplication): void {
  const auth = app.get<Auth>(AUTH);
  app.getHttpAdapter().getInstance().route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(request, reply) {
      const url = new URL(request.url, `${request.protocol}://${request.headers.host}`);
      const response = await auth.handler(
        new Request(url, {
          method: request.method,
          headers: fromNodeHeaders(request.headers),
          body: request.body ? JSON.stringify(request.body) : undefined,
        }),
      );
      reply.status(response.status);
      response.headers.forEach((value, key) => reply.header(key, value));
      return reply.send(response.body ? await response.text() : null);
    },
  });
}
```

```typescript
// src/auth/request.d.ts — lo que los guards dejan en el request
import type { SessionUser } from './auth';
import type { TenantRole } from '@/common/constants/permissions';

export interface ActiveTenant {
  id: string;
  name: string;
  role: TenantRole;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: SessionUser; // SessionGuard
    tenant?: ActiveTenant; // TenantGuard (§18)
  }
}
```

### SessionGuard

```typescript
// src/common/guards/session.guard.ts
import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import { AUTH, type Auth } from '@/auth/auth';
import { IS_PUBLIC } from '@/common/decorators/public.decorator';
import { DomainException } from '@/common/exceptions/domain.exception';
import { ErrorCodes } from '@/common/constants/error-codes';

// Guard global: pide la sesión a la librería; @Public() lo saltea
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(AUTH) private readonly auth: Auth,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!session) {
      throw new DomainException(ErrorCodes.AUTH_001, 'Not authenticated', HttpStatus.UNAUTHORIZED);
    }
    req.user = session.user;
    return true;
  }
}
```

### PermissionsGuard

```typescript
// src/common/constants/permissions.ts — roles y permisos en código, revisados en cada PR
export const ALL_PERMISSIONS = [
  'items:read',
  'items:write',
  'orders:read',
  'orders:manage',
  'members:manage',
] as const;
export type Permission = (typeof ALL_PERMISSIONS)[number];

export type TenantRole = 'owner' | 'admin' | 'member';

// Rol del usuario en el tenant activo → permisos. Sin jerarquía numérica: cada rol lista lo que puede hacer.
export const ROLE_PERMISSIONS: Record<TenantRole, readonly Permission[]> = {
  owner: ALL_PERMISSIONS,
  admin: ['items:read', 'items:write', 'orders:read', 'orders:manage'],
  member: ['items:read', 'orders:read'],
};

export const hasPermission = (role: TenantRole, permission: Permission): boolean =>
  ROLE_PERMISSIONS[role].includes(permission);
```

```typescript
// src/common/guards/permissions.guard.ts
import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { PERMISSIONS } from '@/common/decorators/require-permission.decorator';
import { hasPermission, type Permission } from '@/common/constants/permissions';
import { DomainException } from '@/common/exceptions/domain.exception';
import { ErrorCodes } from '@/common/constants/error-codes';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<Permission[]>(PERMISSIONS, [ctx.getHandler(), ctx.getClass()]);
    if (!required?.length) return true;

    // TenantGuard (§18) ya resolvió el tenant activo y el rol del usuario en ese tenant
    const { tenant } = ctx.switchToHttp().getRequest<FastifyRequest>();
    if (!tenant || !required.every((permission) => hasPermission(tenant.role, permission))) {
      throw new DomainException(ErrorCodes.AUTHZ_001, 'Insufficient permissions', HttpStatus.FORBIDDEN);
    }
    return true;
  }
}
```

### Registro global de guards

```typescript
// app.module.ts — el orden importa: cada guard usa lo que dejó el anterior
providers: [
  { provide: APP_GUARD, useClass: OriginGuard }, // 0. origen en métodos que cambian estado (§33, SYS_005)
  { provide: APP_GUARD, useClass: SessionGuard }, // 1. sesión de la librería (AUTH_001)
  { provide: APP_GUARD, useClass: TenantGuard }, // 2. tenant activo y rol (§18, AUTHZ_002)
  { provide: APP_GUARD, useClass: PermissionsGuard }, // 3. @RequirePermission (AUTHZ_001)
  { provide: APP_GUARD, useClass: CustomThrottlerGuard }, // 4. rate limit (SYS_004)
],

// auth.module.ts
providers: [
  {
    provide: AUTH,
    inject: [PrismaService, ConfigService],
    // El adapter recibe el PrismaClient que envuelve PrismaService (§11), expuesto con `get client()`
    useFactory: (prisma: PrismaService, config: ConfigService<AppConfig, true>) =>
      createAuth(prisma.client, {
        ...config.get('app.auth', { infer: true }),
        corsOrigins: config.get('app.cors.origins', { infer: true }),
      }),
  },
],
exports: [AUTH],
```

### GET /api/v1/me

El perfil, el tenant activo y los permisos del usuario son del producto: se exponen en `/api/v1/*` con el
contrato normal (ver `api-contract.md` §7). El frontend no arma su propia matriz de roles.

```typescript
// src/auth/me.controller.ts
@ApiTags('Me')
@ApiCookieAuth()
@Controller('v1/me')
export class MeController {
  @Get()
  me(@CurrentUser() user: SessionUser, @CurrentTenant() tenant: ActiveTenant) {
    // El ResponseInterceptor lo envuelve: { data: { user, tenant, permissions }, meta }
    return {
      user: { id: user.id, name: user.name, email: user.email },
      tenant,
      permissions: ROLE_PERMISSIONS[tenant.role],
    };
  }
}
```

### CustomThrottlerGuard

```typescript
// src/common/guards/throttler.guard.ts
import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { DomainException } from '@/common/exceptions/domain.exception';
import { ErrorCodes } from '@/common/constants/error-codes';
import { HttpStatus } from '@nestjs/common';

@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  protected throwThrottlingException(): never {
    throw new DomainException(
      ErrorCodes.SYS_004,
      'Too many requests. Please try again later.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
```

> **Gotchas**
>
> - Los guards globales corren en orden: sesión → tenant → permisos → throttler. Si uno falla, los siguientes no corren.
> - `@Public()` saltea `SessionGuard` y `TenantGuard`; una ruta pública no lleva `@RequirePermission()`.
> - Nunca se reimplementan login, registro ni recuperación como controllers propios: son del handler de
>   `/api/auth/*`, con sus propios errores y límites (ver `error-catalog.md` §3).
> - Los permisos salen del rol en el **tenant activo**, no de un campo global del usuario.
> - Parches de seguridad de la librería de autenticación dentro de los 7 días (ver `backend-stack.md`).
> - `@SkipThrottle()` en health checks y endpoints internos.

---

## 7. Interceptors

`[Base]`

### RequestLoggingInterceptor — con slow-request detection y sanitización

```typescript
// src/common/interceptors/request-logging.interceptor.ts
import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

const SLOW_REQUEST_THRESHOLD_MS = 1000;
const SENSITIVE_FIELDS = ['password', 'token', 'secret', 'authorization', 'apiKey', 'privateKey'];

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(RequestLoggingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{
      method: string;
      url: string;
      body: Record<string, unknown>;
      user?: { id: string };
      requestId?: string;
    }>();
    const { method, url, body, requestId } = req;
    const userId = req.user?.id ?? 'anonymous';
    const start = Date.now();

    this.logger.log({
      message: 'HTTP Request',
      method,
      url,
      userId,
      requestId,
      body: this.sanitize(body),
    });

    return next.handle().pipe(
      tap({
        next: () => {
          const duration = Date.now() - start;
          const statusCode = context
            .switchToHttp()
            .getResponse<{ statusCode: number }>().statusCode;
          const logData = { method, url, statusCode, duration, requestId };

          if (duration > SLOW_REQUEST_THRESHOLD_MS) {
            this.logger.warn({ ...logData, slow: true });
          } else {
            this.logger.log({ message: 'HTTP Response', ...logData });
          }
        },
        error: (err: { message?: string; status?: number }) => {
          this.logger.error({
            message: 'HTTP Error',
            method,
            url,
            requestId,
            error: err.message ?? 'Unknown',
            statusCode: err.status ?? 500,
            duration: Date.now() - start,
          });
        },
      }),
    );
  }

  private sanitize(body: Record<string, unknown>): Record<string, unknown> | null {
    if (!body || Object.keys(body).length === 0) return null;
    const copy = { ...body };
    for (const field of SENSITIVE_FIELDS) {
      if (field in copy) copy[field] = '[REDACTED]';
    }
    return copy;
  }
}
```

### AuditLogInterceptor

```typescript
// src/common/interceptors/audit-log.interceptor.ts
import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { AUDIT_ACTION_KEY } from '@/common/decorators/audit-action.decorator';

@Injectable()
export class AuditLogInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditLogInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly auditLogsService: AuditLogsService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const action = this.reflector.get<string>(AUDIT_ACTION_KEY, context.getHandler());
    if (!action) return next.handle();

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    return next.handle().pipe(
      tap({
        next: () => {
          // Fire-and-forget — nunca lanzar excepciones
          this.auditLogsService
            .create({
              action,
              userId: user?.id,
              ipAddress: request.ip,
              userAgent: request.headers['user-agent'],
            })
            .catch((err: unknown) => this.logger.error('Audit log failed', err));
        },
      }),
    );
  }
}
```

> **Gotchas**
>
> - Orden de interceptors en `app.module.ts` importa (onion model).
> - Audit log nunca debe lanzar excepciones — un fallo de auditoría no interrumpe la operación.
> - Para operaciones muy costosas, mover el audit log a una queue.

---

## 8. Decoradores Personalizados

`[Base]`

```typescript
// src/common/decorators/public.decorator.ts
import { SetMetadata } from '@nestjs/common';
export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

// src/common/decorators/require-permission.decorator.ts
import { SetMetadata } from '@nestjs/common';
import type { Permission } from '@/common/constants/permissions';
export const PERMISSIONS = 'permissions';
export const RequirePermission = (...permissions: Permission[]) => SetMetadata(PERMISSIONS, permissions);

// src/common/decorators/audit-action.decorator.ts
import { SetMetadata } from '@nestjs/common';
export const AUDIT_ACTION_KEY = 'audit_action';
export const AuditAction = (action: string) => SetMetadata(AUDIT_ACTION_KEY, action);

// src/common/decorators/current-user.decorator.ts
import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { SessionUser } from '@/auth/auth';

// El usuario de la sesión que dejó SessionGuard (§6)
export const CurrentUser = createParamDecorator(
  (field: keyof SessionUser | undefined, ctx: ExecutionContext) => {
    const user = ctx.switchToHttp().getRequest<FastifyRequest>().user;
    return field ? user?.[field] : user;
  },
);
// @CurrentUser() user: SessionUser
// @CurrentUser('id') userId: string

// src/common/decorators/auth-user.decorator.ts (alias)
export const AuthUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) =>
    ctx.switchToHttp().getRequest<{ user: unknown }>().user,
);

// src/common/decorators/tenant.decorator.ts — el tenant activo que resolvió TenantGuard (§18)
import type { ActiveTenant } from '@/auth/request';

export const CurrentTenant = createParamDecorator((_data: unknown, ctx: ExecutionContext): ActiveTenant => {
  const { tenant } = ctx.switchToHttp().getRequest<FastifyRequest>();
  if (!tenant) throw new Error('No active tenant: TenantGuard must run first');
  return tenant;
});

export const TenantId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const { tenant } = ctx.switchToHttp().getRequest<FastifyRequest>();
    if (!tenant) throw new Error('No active tenant: TenantGuard must run first');
    return tenant.id;
  },
);
// @CurrentTenant() tenant: ActiveTenant
// @TenantId() tenantId: string — nunca leído de un header ni del body
```

### @Auth() — Decorador compuesto

Combina `@RequirePermission()`, la cookie de sesión en Swagger y las respuestas 401/403 en uno. Los guards ya son
globales (§6): no hace falta `@UseGuards()`.

```typescript
// src/common/decorators/auth.decorator.ts
import { applyDecorators } from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Permission } from '@/common/constants/permissions';
import { RequirePermission } from './require-permission.decorator';

export function Auth(...permissions: Permission[]) {
  return applyDecorators(
    RequirePermission(...permissions),
    ApiCookieAuth(),
    ApiUnauthorizedResponse({ description: 'Not authenticated (AUTH_001)' }),
    ApiForbiddenResponse({ description: 'Insufficient permissions (AUTHZ_001)' }),
  );
}

// Uso: @Auth('items:write') en lugar de 4 decoradores separados
```

> **Gotchas**
>
> - `@CurrentUser()` requiere que `SessionGuard` ya haya cargado `request.user`.
> - `@Public()` + `@CurrentUser()` en la misma ruta: el usuario puede ser `undefined`.
> - El tenant sale siempre de `@CurrentTenant()` / `@TenantId()`, nunca de un header o del body sin verificar.

---

## 9. Servicios — Patrones Comunes

`[Base]`

### Patrón 1: mapToResponseDto

```typescript
@Injectable()
export class ItemsService {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<ItemResponseDto> {
    const item = await this.prisma.item.findFirst({ where: { id, deletedAt: null } });
    if (!item) {
      throw new DomainException(ErrorCodes.RESOURCE_001, 'Item not found', HttpStatus.NOT_FOUND);
    }
    return this.mapToResponseDto(item);
  }

  private mapToResponseDto(item: PrismaItem): ItemResponseDto {
    return {
      id: item.id,
      name: item.name,
      email: item.email,
      status: item.status as ItemStatus,
      createdAt: item.createdAt,
    };
  }
}
```

### Patrón 2: Operación externa primero + rollback manual

```typescript
async create(dto: CreateItemDto): Promise<ItemResponseDto> {
  // 1. Crear en sistema externo primero
  const externalId = await this.externalService.create(dto.email);

  try {
    const item = await this.prisma.item.create({ data: { ...dto, externalId } });
    return this.mapToResponseDto(item);
  } catch (error) {
    // 3. Rollback si la DB falla
    await this.externalService.delete(externalId).catch((e) =>
      this.logger.error('Failed to rollback external resource', e),
    );
    throw new DomainException(ErrorCodes.SYS_001, 'Failed to create item', HttpStatus.INTERNAL_SERVER_ERROR);
  }
}
```

### Patrón 3: Side effects no bloqueantes

```typescript
async create(dto: CreateItemDto): Promise<ItemResponseDto> {
  const item = await this.prisma.item.create({ data: dto });

  // Fire-and-forget — fallo silencioso con log
  this.searchIndex
    .upsert({ id: item.id, name: item.name })
    .catch((err) => this.logger.warn('Failed to index item', err));

  return this.mapToResponseDto(item);
}
```

### Patrón 4: Verificar existencia antes de actualizar

```typescript
async update(id: string, dto: UpdateItemDto): Promise<ItemResponseDto> {
  const existing = await this.prisma.item.findFirst({ where: { id, deletedAt: null } });
  if (!existing) {
    throw new DomainException(ErrorCodes.RESOURCE_001, 'Item not found', HttpStatus.NOT_FOUND);
  }
  const updated = await this.prisma.item.update({ where: { id }, data: dto });
  return this.mapToResponseDto(updated);
}
```

### Patrón 5: Soft delete

```typescript
async remove(id: string): Promise<void> {
  const existing = await this.prisma.item.findFirst({ where: { id, deletedAt: null } });
  if (!existing) {
    throw new DomainException(ErrorCodes.RESOURCE_001, 'Item not found', HttpStatus.NOT_FOUND);
  }
  await this.prisma.item.update({ where: { id }, data: { deletedAt: new Date() } });
}
```

### Patrón 6: Transacción Prisma

```typescript
async transferOwnership(fromId: string, toId: string): Promise<void> {
  await this.prisma.$transaction(async (tx) => {
    await tx.item.update({ where: { id: fromId }, data: { ownerId: toId } });
    await tx.auditLog.create({ data: { action: 'TRANSFER', fromId, toId } });
  });
}
```

> **Gotchas**
>
> - Incluir siempre `deletedAt: null` en queries — soft delete no aplica automáticamente.
> - `Promise.all()` para operaciones independientes.
> - Side effects no bloqueantes siempre loggeados en `warn`/`error`.

---

## 10. Repository Pattern

`[Tier 1]` — Usar en módulos con queries complejas o queries reutilizadas entre services.

```typescript
// src/modules/items/items.repository.ts
import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '@/prisma/prisma.service';
import { ItemFiltersDto } from './dto/item-filters.dto';
import { PaginationHelper } from '@/common/dto/pagination.dto';

@Injectable()
export class ItemsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findMany(filters: ItemFiltersDto) {
    const where = this.buildWhere(filters);
    const { skip, take } = PaginationHelper.getSkipTake(filters.page, filters.limit);
    const orderBy = { [filters.sortBy ?? 'createdAt']: filters.sortDirection ?? 'desc' };

    return Promise.all([
      this.prisma.item.count({ where }),
      this.prisma.item.findMany({ where, skip, take, orderBy, include: { category: true } }),
    ]);
  }

  async findById(id: string) {
    return this.prisma.item.findFirst({
      where: { id, deletedAt: null },
      include: { category: true },
    });
  }

  private buildWhere(filters: ItemFiltersDto): Prisma.ItemWhereInput {
    return {
      deletedAt: null,
      ...(filters.status && { status: filters.status }),
      ...(filters.search && {
        OR: [
          { name: { contains: filters.search, mode: 'insensitive' } },
          { email: { contains: filters.search, mode: 'insensitive' } },
        ],
      }),
    };
  }
}
```

```typescript
// items.module.ts
@Module({
  controllers: [ItemsController],
  providers: [ItemsService, ItemsRepository],
})
export class ItemsModule {}
```

---

## 11. PrismaService — Patrón Wrapper

`[Base]`

No extiende `PrismaClient`. Usa composición con `@prisma/adapter-pg` para connection pooling y SSL condicional.

```typescript
// src/prisma/prisma.service.ts
import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly prisma: PrismaClient;

  constructor(private readonly configService: ConfigService) {
    const databaseUrl = this.configService.getOrThrow<string>('app.database.url');
    const sslEnabled = this.configService.get<boolean>('app.database.sslEnabled') ?? false;

    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: sslEnabled ? { rejectUnauthorized: false } : false,
      max: 10,
      idleTimeoutMillis: 30_000,
    });

    this.prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.prisma.$connect();
      this.logger.log('Database connection established');
    } catch (error) {
      this.logger.error('Failed to connect to database', error);
      process.exit(1); // Fail fast
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.prisma.$disconnect();
  }

  // Exponer cada modelo como getter tipado
  get item() {
    return this.prisma.item;
  }
  get user() {
    return this.prisma.user;
  }
  // ... un getter por modelo del schema

  get $transaction() {
    return this.prisma.$transaction.bind(this.prisma);
  }

  get $executeRawUnsafe() {
    return this.prisma.$executeRawUnsafe.bind(this.prisma);
  }
}
```

```typescript
// src/prisma/prisma.module.ts
import { Global, Module } from '@nestjs/common';
import { PrismaService } from './prisma.service';

@Global()
@Module({
  providers: [PrismaService],
  exports: [PrismaService],
})
export class PrismaModule {}
```

> **Gotchas**
>
> - No usar `extends PrismaClient` — composición es más testeable.
> - `process.exit(1)` en `onModuleInit` es intencional — sin DB no tiene sentido iniciar.
> - Agregar un getter por cada modelo del schema. Si se omite, el modelo es inaccesible.
> - `$transaction` debe exponerse con `.bind(this.prisma)` para mantener el contexto.

---

## 12. Logging y Request Tracing

`[Base]` — Pino es Base (no Tier 1). Sin logs estructurados desde el día 1, los bugs de producción son indiagnosticables. X-Request-ID (también Base) requiere AsyncLocalStorage.

### RequestIdMiddleware

```typescript
// src/common/middleware/request-id.middleware.ts
import { Injectable, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { RequestContextService } from '@/common/services/request-context.service';

@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  constructor(private readonly requestContext: RequestContextService) {}

  use(req: any, res: any, next: () => void): void {
    const requestId = (req.headers['x-request-id'] as string) ?? randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    this.requestContext.run({ requestId }, next);
  }
}
```

### RequestContextService — AsyncLocalStorage

```typescript
// src/common/services/request-context.service.ts
import { Injectable } from '@nestjs/common';
import { AsyncLocalStorage } from 'async_hooks';

interface RequestContext {
  requestId: string;
  userId?: string;
  tenantId?: string;
}

@Injectable()
export class RequestContextService {
  private readonly storage = new AsyncLocalStorage<RequestContext>();

  run(context: RequestContext, callback: () => void): void {
    this.storage.run(context, callback);
  }

  getContext(): RequestContext | undefined {
    return this.storage.getStore();
  }

  getRequestId(): string | undefined {
    return this.storage.getStore()?.requestId;
  }

  setUserId(userId: string): void {
    const store = this.storage.getStore();
    if (store) store.userId = userId;
  }
}
```

### PinoLoggerService

Reemplaza Winston. Pino nativo + pino-pretty en dev + JSON en prod + child loggers para workers.

```typescript
// src/common/services/pino-logger.service.ts
import { Injectable, LoggerService } from '@nestjs/common';
import pino, { Logger } from 'pino';
import { RequestContextService } from './request-context.service';

@Injectable()
export class PinoLoggerService implements LoggerService {
  private readonly logger: Logger;

  constructor(private readonly requestContext: RequestContextService) {
    const isDev = process.env.NODE_ENV !== 'production';

    this.logger = pino({
      level: process.env.LOG_LEVEL ?? 'info',
      ...(isDev && {
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
        },
      }),
    });
  }

  private withContext(meta: Record<string, unknown>): Record<string, unknown> {
    const ctx = this.requestContext.getContext();
    return {
      ...meta,
      ...(ctx?.requestId && { requestId: ctx.requestId }),
      ...(ctx?.userId && { userId: ctx.userId }),
    };
  }

  log(message: string | Record<string, unknown>, meta?: Record<string, unknown>): void {
    const payload = typeof message === 'object' ? message : { message };
    this.logger.info(this.withContext({ ...payload, ...meta }));
  }

  error(message: string | Record<string, unknown>, meta?: Record<string, unknown>): void {
    const payload = typeof message === 'object' ? message : { message };
    this.logger.error(this.withContext({ ...payload, ...meta }));
  }

  warn(message: string | Record<string, unknown>, meta?: Record<string, unknown>): void {
    const payload = typeof message === 'object' ? message : { message };
    this.logger.warn(this.withContext({ ...payload, ...meta }));
  }

  debug(message: string | Record<string, unknown>, meta?: Record<string, unknown>): void {
    const payload = typeof message === 'object' ? message : { message };
    this.logger.debug(this.withContext({ ...payload, ...meta }));
  }

  /** Child logger para workers / BullMQ — incluye metadata fija en todos los logs */
  createChildLogger(metadata: Record<string, unknown>): Logger {
    return this.logger.child(metadata);
  }
}
```

### Registro del middleware

```typescript
// app.module.ts
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
```

### PII Obfuscation

```typescript
// src/common/utils/security.utils.ts
export function obfuscateEmail(email: string): string {
  return email.replace(/(.{2})(.*)(@.*)/, '$1***$3');
}
export function obfuscatePhone(phone: string): string {
  return phone.replace(/(\+\d{2})(\d+)(\d{4})/, '$1***$3');
}
export function obfuscateToken(token: string): string {
  return `${token.substring(0, 8)}...${token.substring(token.length - 4)}`;
}
```

> **Gotchas**
>
> - `RequestIdMiddleware` debe registrarse **antes** de guards e interceptors.
> - `AsyncLocalStorage` funciona correctamente con `async/await` — no hay que pasar contexto manualmente.
> - `createChildLogger()` en workers: `logger.child({ context: 'OrderWorker', jobId: job.id })`.
> - Nunca loggear contraseñas, tokens, ni datos personales — usar funciones de obfuscation.

---

## 13. Configuración — registerAs

`[Base]`

### appConfig con registerAs

```typescript
// src/config/app.config.ts
import { registerAs } from '@nestjs/config';

export const appConfig = registerAs('app', () => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.PORT ?? '3000', 10),
  logLevel: process.env.LOG_LEVEL ?? 'info',

  database: {
    url: process.env.DATABASE_URL,
    sslEnabled: process.env.DB_SSL_ENABLED === 'true',
  },

  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
    password: process.env.REDIS_PASSWORD,
  },

  auth: {
    secret: process.env.AUTH_SECRET,
    baseUrl: process.env.AUTH_BASE_URL,
  },

  cors: {
    origins: process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()) ?? ['http://localhost:3000'],
  },

  storage: {
    provider: process.env.STORAGE_PROVIDER ?? 'local',
    s3Bucket: process.env.AWS_S3_BUCKET,
    s3Region: process.env.AWS_REGION,
  },
}));

export type AppConfig = ReturnType<typeof appConfig>;
```

### Validación con Zod

```typescript
// src/config/env.schema.ts — ver backend-stack.md §Validación de Variables de Entorno
import { z } from 'zod';

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'staging', 'production', 'test']),
    PORT: z.coerce.number().int().default(3000),
    LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
    DATABASE_URL: z.url(),
    DB_SSL_ENABLED: z.stringbool().default(false),
    REDIS_HOST: z.string().optional(), // Tier 2
    REDIS_PORT: z.coerce.number().int().default(6379),
    REDIS_PASSWORD: z.string().optional(),
    AUTH_SECRET: z.string().min(32),
    AUTH_BASE_URL: z.url(),
    CORS_ORIGINS: z.string().min(1),
    SENTRY_DSN: z.string().optional(),
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    AWS_S3_BUCKET: z.string().optional(),
    AWS_REGION: z.string().optional(),
  })
  .refine((env) => env.STORAGE_PROVIDER !== 's3' || (env.AWS_S3_BUCKET && env.AWS_REGION), {
    message: 'AWS_S3_BUCKET and AWS_REGION are required when STORAGE_PROVIDER=s3',
  });

export type Env = z.infer<typeof envSchema>;
```

### Registro en AppModule

```typescript
// app.module.ts
ConfigModule.forRoot({
  isGlobal: true,
  load: [appConfig],
  validate: (config) => envSchema.parse(config), // la app no arranca si falta una variable o es inválida
}),
```

### Inyección tipada

```typescript
// En un service — totalmente tipado
constructor(private readonly configService: ConfigService<AppConfig>) {}

// Por path de punto
const dbUrl = this.configService.get<string>('app.database.url');

// getOrThrow para valores requeridos en runtime
const authBaseUrl = this.configService.getOrThrow<string>('app.auth.baseUrl');

// Por namespace con infer
const redis = this.configService.get('app.redis', { infer: true })!;
// redis.host, redis.port → tipado completo
```

> **Gotchas**
>
> - `envSchema.parse` falla en el arranque con la lista de variables inválidas — nunca en un request en producción.
> - `getOrThrow` para valores sin los cuales la app no puede funcionar.
> - `isGlobal: true` evita importar `ConfigModule` en cada feature module.

---

## 14. Caché

`[Tier 2]` — Requiere Redis. Introducir cuando el primer caso de uso de caché distribuida lo justifique.

```typescript
// app.module.ts
import { CacheModule } from '@nestjs/cache-manager';
import { redisStore } from 'cache-manager-redis-yet';

CacheModule.registerAsync({
  isGlobal: true,
  useFactory: async (configService: ConfigService) => ({
    store: await redisStore({
      socket: {
        host: configService.get('app.redis.host'),
        port: configService.get('app.redis.port'),
      },
      password: configService.get('app.redis.password'),
      ttl: 60 * 1000, // TTL default: 60s
    }),
  }),
  inject: [ConfigService],
}),
```

```typescript
// Uso en un service
import { Inject } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';

@Injectable()
export class ItemsService {
  private readonly TTL = 5 * 60 * 1000; // 5 min
  private readonly PREFIX = 'items';

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CACHE_MANAGER) private readonly cache: Cache,
  ) {}

  private cacheKey(orgId: string): string {
    return `${this.PREFIX}:org:${orgId}`;
  }

  async findAll(orgId: string): Promise<ItemResponseDto[]> {
    const key = this.cacheKey(orgId);
    const cached = await this.cache.get<ItemResponseDto[]>(key);
    if (cached) return cached;

    const items = await this.prisma.item.findMany({ where: { orgId, deletedAt: null } });
    const response = items.map(this.mapToResponseDto);
    await this.cache.set(key, response, this.TTL);
    return response;
  }

  async create(dto: CreateItemDto): Promise<ItemResponseDto> {
    const item = await this.prisma.item.create({ data: dto });
    await this.cache.del(this.cacheKey(dto.orgId)); // invalidar
    return this.mapToResponseDto(item);
  }
}
```

**Convención de cache keys:** `{entidad}:{scope}:{id}` — ej. `items:org:{orgId}`, `profile:user:{userId}`

> **Gotchas**
>
> - Invalidar en create/update/delete — caché stale es peor que sin caché.
> - TTL como constante nombrada — evita magic numbers.
> - La key debe incluir todos los parámetros que afectan el resultado.

---

## 15. Seguridad

`[Base]`

```typescript
// src/common/utils/sanitize.utils.ts
// Coincidencia por substring: 'token' también cubre accessToken, sessionToken, etc.
const SENSITIVE_KEYS = ['password', 'token', 'secret', 'cookie', 'apiKey', 'privateKey'];

export function sanitizeData(data: unknown): unknown {
  if (typeof data !== 'object' || data === null) return data;
  if (Array.isArray(data)) return data.map(sanitizeData);
  return Object.fromEntries(
    Object.entries(data as Record<string, unknown>).map(([key, value]) => {
      const isSensitive = SENSITIVE_KEYS.some((k) => key.toLowerCase().includes(k.toLowerCase()));
      return [key, isSensitive ? '[REDACTED]' : sanitizeData(value)];
    }),
  );
}
```

> **Gotchas**
>
> - Helmet antes de otros middlewares de aplicación; `compression()` antes de Helmet (ver §21).
> - La API no sirve HTML: el CSP va en el frontend y Helmet lo desactiva en la API (ver `backend-stack.md`
>   §Seguridad HTTP — Headers Estándar).
> - `sanitizeData()` antes de persistir en audit logs o enviar a sistemas externos.
> - La cookie de sesión (`httpOnly` + `Secure` + `SameSite`) la pone la librería de autenticación: no hay
>   utilidades de cookies propias ni tokens que manejar (ver `backend-stack.md` §Sesión).

---

## 16. Health Checks

`[Base]`

```typescript
// src/health/health.controller.ts
import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, MemoryHealthIndicator } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '@/common/decorators/public.decorator';
import { SkipResponseTransform } from '@/common/decorators/skip-response-transform.decorator';
import { PrismaHealthIndicator } from './prisma-health.indicator';

@Controller('health')
@SkipThrottle()
@Public()
@SkipResponseTransform()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealth: PrismaHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
  ) {}

  @Get()
  liveness() {
    return { status: 'ok', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  @HealthCheck()
  readiness() {
    return this.health.check([
      () => this.prismaHealth.pingCheck('database'),
      () => this.memory.checkHeap('memory_heap', 150 * 1024 * 1024),
    ]);
  }
}
```

```typescript
// src/health/prisma-health.indicator.ts
import { Injectable } from '@nestjs/common';
import { HealthIndicator, HealthIndicatorResult, HealthCheckError } from '@nestjs/terminus';
import { PrismaService } from '@/prisma/prisma.service';

@Injectable()
export class PrismaHealthIndicator extends HealthIndicator {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async pingCheck(key: string): Promise<HealthIndicatorResult> {
    try {
      await this.prisma.$transaction([]);
      return this.getStatus(key, true);
    } catch {
      throw new HealthCheckError('Database check failed', this.getStatus(key, false));
    }
  }
}
```

> **Gotchas**
>
> - Liveness NO chequea dependencias externas — si la DB está caída, el proceso puede seguir.
> - Readiness SÍ chequea dependencias — si DB o Redis están caídos, el pod no recibe tráfico.
> - `@SkipThrottle()` obligatorio — K8s hace checks cada pocos segundos.
> - Health checks deben ser rápidos (<100ms) — `pingCheck` simple, no queries costosas.

---

## 17. File Upload y Storage

`[Tier 1]`

> ⚠️ **Fastify Incompatibility**: `multer` es middleware de Express y NO funciona con Fastify puro.
> Si usás Fastify (stack base de este proyecto), usá `@fastify/multipart` en su lugar.
> El ejemplo de abajo aplica solo si el proyecto usa Express como HTTP adapter.

```typescript
// src/common/interfaces/storage.interface.ts
export interface IStorageService {
  upload(file: Express.Multer.File, key: string): Promise<string>;
  delete(key: string): Promise<void>;
  getUrl(key: string): string;
}
export const STORAGE_SERVICE = 'STORAGE_SERVICE';

// src/storage/storage.module.ts
@Module({
  providers: [
    {
      provide: STORAGE_SERVICE,
      useFactory: (configService: ConfigService) => {
        const provider = configService.get<string>('app.storage.provider');
        return provider === 's3' ? new S3StorageService(configService) : new LocalStorageService();
      },
      inject: [ConfigService],
    },
  ],
  exports: [STORAGE_SERVICE],
})
export class StorageModule {}
```

```typescript
// Uso en controller
@Post('upload')
@UseInterceptors(FileInterceptor('file'))
async uploadFile(
  @UploadedFile(
    new ParseFilePipe({
      validators: [
        new MaxFileSizeValidator({ maxSize: 5 * 1024 * 1024 }), // 5MB
        new FileTypeValidator({ fileType: /^image\/(jpeg|png|webp)$/ }),
      ],
    }),
  )
  file: Express.Multer.File,
) {
  const url = await this.storageService.upload(file, `uploads/${Date.now()}-${file.originalname}`);
  return { url };
}
```

### Patrón correcto con Fastify: @fastify/multipart

```typescript
// main.ts — registrar el plugin de Fastify
import multipart from '@fastify/multipart';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );
  
  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10MB
      files: 1,
    },
  });
  
  await app.listen(3000, '0.0.0.0');
}
```

```typescript
// upload.controller.ts — leer el archivo con FastifyRequest
import { Controller, Post, Req, BadRequestException } from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { MultipartFile } from '@fastify/multipart';

@Controller('upload')
export class UploadController {
  @Post()
  async uploadFile(@Req() req: FastifyRequest) {
    const data = await req.file();
    
    if (!data) {
      throw new BadRequestException('No file uploaded');
    }
    
    const file: MultipartFile = data;
    const buffer = await file.toBuffer();
    
    // Validar tipo y tamaño
    const allowedTypes = ['image/jpeg', 'image/png', 'application/pdf'];
    if (!allowedTypes.includes(file.mimetype)) {
      throw new BadRequestException('File type not allowed');
    }
    
    // Procesar el buffer (subir a S3, guardar en disco, etc.)
    return { filename: file.filename, size: buffer.length };
  }
}
```

```typescript
// Para múltiples archivos:
@Post('multiple')
async uploadMultiple(@Req() req: FastifyRequest) {
  const files: MultipartFile[] = [];
  
  for await (const part of req.files()) {
    files.push(part);
  }
  
  const buffers = await Promise.all(files.map(f => f.toBuffer()));
  return { count: files.length };
}
```

> Package requerido: `@fastify/multipart`
> ```bash
> pnpm add @fastify/multipart
> pnpm add -D @types/node
> ```

---

## 18. Multi-tenant

`[Base]` — Si el producto tiene más de un cliente. Tenant y permisos son **propios del producto**, no de la librería
de autenticación (ver `backend-stack.md` §Multi-tenant y permisos).

Por defecto: una base compartida, una **tabla de pertenencia** propia (usuario, tenant, rol) y una columna `tenantId`
en cada tabla del producto. El tenant activo se resuelve **del lado del servidor** en cada request; nunca lo elige
un header o un parámetro del cliente sin verificar la pertenencia.

### Tabla de pertenencia

```prisma
// prisma/schema.prisma
model Tenant {
  id          String       @id @default(uuid())
  name        String
  isActive    Boolean      @default(true)
  memberships Membership[]
}

model Membership {
  id       String @id @default(uuid())
  userId   String
  tenantId String
  role     String // TenantRole de permissions.ts (§6)
  tenant   Tenant @relation(fields: [tenantId], references: [id])

  @@unique([userId, tenantId])
}

// El usuario (tabla de la librería, con un campo adicional) guarda su tenant activo
model User {
  // ... campos de la librería de autenticación
  activeTenantId String?
}
```

```typescript
// src/tenant/memberships.service.ts
@Injectable()
export class MembershipsService {
  constructor(private readonly prisma: PrismaService) {}

  // Pertenencia del usuario a su tenant activo, o null si no tiene uno válido
  async findActive(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { activeTenantId: true } });
    if (!user?.activeTenantId) return null;
    return this.prisma.membership.findUnique({
      where: { userId_tenantId: { userId, tenantId: user.activeTenantId } },
      include: { tenant: true },
    });
  }

  // Cambiar de tenant: solo a uno del que el usuario es miembro (POST /api/v1/me/tenant)
  async switchTenant(userId: string, tenantId: string): Promise<void> {
    const membership = await this.prisma.membership.findUnique({
      where: { userId_tenantId: { userId, tenantId } },
    });
    if (!membership) {
      throw new DomainException(ErrorCodes.AUTHZ_002, 'Tenant access denied', HttpStatus.FORBIDDEN);
    }
    await this.prisma.user.update({ where: { id: userId }, data: { activeTenantId: tenantId } });
  }
}
```

### TenantGuard

```typescript
// src/tenant/tenant.guard.ts
import { CanActivate, ExecutionContext, HttpStatus, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { IS_PUBLIC } from '@/common/decorators/public.decorator';
import type { TenantRole } from '@/common/constants/permissions';
import { DomainException } from '@/common/exceptions/domain.exception';
import { ErrorCodes } from '@/common/constants/error-codes';
import { MembershipsService } from './memberships.service';

// Rutas autenticadas que no necesitan tenant (por ejemplo, elegir uno)
export const NO_TENANT_KEY = 'noTenant';
export const NoTenant = () => SetMetadata(NO_TENANT_KEY, true);

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly memberships: MembershipsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets) ||
      this.reflector.getAllAndOverride<boolean>(NO_TENANT_KEY, targets)
    ) {
      return true;
    }

    // SessionGuard ya corrió: request.user existe
    const req = ctx.switchToHttp().getRequest<FastifyRequest>();
    const membership = await this.memberships.findActive(req.user!.id);
    if (!membership || !membership.tenant.isActive) {
      throw new DomainException(ErrorCodes.AUTHZ_002, 'Tenant access denied', HttpStatus.FORBIDDEN);
    }

    req.tenant = { id: membership.tenantId, name: membership.tenant.name, role: membership.role as TenantRole };
    return true;
  }
}
```

### Consultas filtradas por tenant

```typescript
// Toda consulta del producto filtra por tenantId; un recurso de otro tenant "no existe"
async findById(id: string, tenantId: string): Promise<ItemResponseDto> {
  const item = await this.prisma.item.findFirst({ where: { id, tenantId, deletedAt: null } });
  if (!item) {
    throw new DomainException(ErrorCodes.RESOURCE_001, 'Item not found', HttpStatus.NOT_FOUND);
  }
  return this.mapToResponseDto(item);
}

// Controller
@Get(':id')
@Auth('items:read')
findOne(@Param('id', ParseUUIDPipe) id: string, @TenantId() tenantId: string) {
  return this.itemsService.findById(id, tenantId);
}
```

### Desvío: schema por tenant

Aislamiento por schema de PostgreSQL (`SET search_path`) solo con ADR propio (por ejemplo, un requisito contractual
de aislamiento físico). La pertenencia y el `TenantGuard` de arriba siguen igual; se agregan `TenantService` y
`TenantInterceptor`.

### TenantService con Prisma

```typescript
// src/tenant/tenant.service.ts — solo con el desvío de schema por tenant (ADR)
import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/prisma/prisma.service';

@Injectable()
export class TenantService {
  constructor(private readonly prisma: PrismaService) {}

  async setSearchPath(tenantId: string): Promise<void> {
    // Validar UUID para prevenir SQL injection
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(tenantId)) {
      throw new Error(`Invalid tenant ID format: ${tenantId}`);
    }
    const schema = `tenant_${tenantId.replace(/-/g, '_')}`;
    await this.prisma.$executeRawUnsafe(`SET search_path TO "${schema}", public`);
  }

  async resetSearchPath(): Promise<void> {
    await this.prisma.$executeRawUnsafe('SET search_path TO public');
  }
}
```

### TenantInterceptor

```typescript
// src/tenant/tenant.interceptor.ts — solo con el desvío de schema por tenant (ADR)
import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { Observable } from 'rxjs';
import { TenantService } from './tenant.service';

@Injectable()
export class TenantInterceptor implements NestInterceptor {
  constructor(private readonly tenantService: TenantService) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    // El tenant lo resolvió TenantGuard; las rutas @Public() o @NoTenant() no lo tienen
    const { tenant } = context.switchToHttp().getRequest<FastifyRequest>();
    if (!tenant) return next.handle();

    await this.tenantService.setSearchPath(tenant.id);
    return next.handle();
  }
}
```

> **Gotchas**
>
> - `TenantGuard` corre DESPUÉS de `SessionGuard` (necesita `request.user`) y ANTES de `PermissionsGuard` (que usa
>   el rol en el tenant activo).
> - El tenant activo nunca sale de un header o del body sin verificar: se resuelve con la tabla de pertenencia.
> - Toda consulta filtra por `tenantId`; un recurso de otro tenant responde `RESOURCE_001` (404), no `AUTHZ_*`.
> - Pruebas de aislamiento: un usuario del tenant A no lee ni escribe datos del tenant B (ver `backend-stack.md`).
> - Con el desvío de schema por tenant: restablecer `search_path` a `public` (el pool comparte conexiones) y validar
>   el UUID antes de `$executeRawUnsafe` (previene SQL injection).

---

## 19. BullMQ — Jobs y Workers

`[Tier 2]` — Requiere Redis. Introducir cuando aparezca el primer job asíncrono (emails, webhooks, reportes).

### Módulo de cola

> 📌 **Referencia**: La asignación de Redis databases está centralizada en `infra-stack.md §8`. Consultá ese archivo como fuente de verdad.

```typescript
// src/workers/workers.module.ts
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (cs: ConfigService) => ({
        connection: {
          host: cs.get<string>('app.redis.host', 'localhost'),
          port: cs.get<number>('app.redis.port', 6379),
          password: cs.get<string>('app.redis.password'),
          db: 0, // DB 0 para queues (DB 1 para caché — ver backend-stack.md)
          connectTimeout: 2000,
          maxRetriesPerRequest: 0,
          enableOfflineQueue: false,
        },
        defaultJobOptions: {
          attempts: 3,
          backoff: { type: 'exponential', delay: 5000 },
          removeOnComplete: { age: 3600, count: 1000 },
          removeOnFail: { age: 86400 },
        },
      }),
    }),
    BullModule.registerQueue({ name: 'my-queue' }),
  ],
  providers: [ItemDeliveryWorker],
  exports: [BullModule],
})
export class WorkersModule {}
```

### Worker

```typescript
// src/workers/item-delivery.worker.ts
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import type { Job } from 'bullmq';

export interface MyJobData {
  itemId: string;
  userId: string;
}

@Processor('my-queue')
@Injectable()
export class ItemDeliveryWorker extends WorkerHost {
  private readonly logger = new Logger(ItemDeliveryWorker.name);

  async process(job: Job<MyJobData>): Promise<{ success: boolean }> {
    const childLogger = this.logger; // en proyectos reales: pinoLogger.createChildLogger({ jobId: job.id })
    childLogger.log(`Processing job ${job.id}`);

    try {
      await this.doWork(job.data.itemId, job.data.userId);
      return { success: true };
    } catch (error) {
      childLogger.error(
        `Job ${job.id} failed`,
        error instanceof Error ? error.stack : String(error),
      );
      throw error; // Re-throw para que BullMQ aplique el retry
    }
  }

  private async doWork(itemId: string, userId: string): Promise<void> {
    // implementación
  }
}
```

### Enqueue desde service

```typescript
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';

@Injectable()
export class ItemsService {
  constructor(@InjectQueue('my-queue') private readonly queue: Queue<MyJobData>) {}

  async processAsync(itemId: string, userId: string): Promise<void> {
    await this.queue.add(
      'process-item',
      { itemId, userId },
      {
        jobId: `item-${itemId}`, // deduplicación — BullMQ no encola si ya existe
      },
    );
  }
}
```

> **Gotchas**
>
> - `BullModule.forRootAsync` antes de los módulos que usan `@InjectQueue`.
> - `enableOfflineQueue: false` — falla inmediatamente si Redis no está disponible.
> - Re-throw en el worker para que BullMQ aplique la política de reintentos.
> - `jobId` para deduplicación — usar con cuidado en reintentos.
> - Redis DB separada de caché (ej. `db: 0` para queues, `db: 1` para caché).

---

## 20. Testing Patterns

`[Base]` — Vitest con SWC + `vitest-mock-extended` + `supertest` (ver `backend-stack.md` §Pruebas y `testing-strategy.md`).

### Mock de PrismaService

```typescript
// src/common/test/mock-prisma.ts
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { PrismaService } from '@/prisma/prisma.service';

export type MockPrismaService = DeepMockProxy<PrismaService>;

export const createMockPrismaService = (): MockPrismaService => {
  const mock = mockDeep<PrismaService>();
  // $transaction interactivo: el callback recibe el mismo mock
  mock.$transaction.mockImplementation((cb: (tx: MockPrismaService) => unknown) => cb(mock));
  return mock;
};
```

### Mock de ConfigService

```typescript
export const createMockConfigService = () => ({
  get: vi.fn((key: string, defaultValue?: unknown) => {
    const config: Record<string, unknown> = {
      'app.database.url': 'postgresql://localhost/test',
      'app.auth.baseUrl': 'http://localhost:3000',
      'app.redis.host': 'localhost',
    };
    return config[key] ?? defaultValue;
  }),
  getOrThrow: vi.fn((key: string) => {
    const config: Record<string, unknown> = {
      'app.auth.secret': 'test-secret-at-least-32-characters-long',
    };
    if (!(key in config)) throw new Error(`Config key ${key} not found`);
    return config[key];
  }),
});
```

### Factory de datos de test

```typescript
// src/modules/items/__tests__/items.factory.ts
import { faker } from '@faker-js/faker';
import { CreateItemDto } from '../dto/create-item.dto';

export function createItemDto(overrides: Partial<CreateItemDto> = {}): CreateItemDto {
  return {
    name: faker.commerce.productName(),
    email: faker.internet.email(),
    status: 'active',
    ...overrides,
  };
}

export function itemEntity(overrides: Partial<PrismaItem> = {}): PrismaItem {
  return {
    id: faker.string.uuid(),
    name: faker.commerce.productName(),
    email: faker.internet.email(),
    status: 'active',
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}
```

### Unit test de service

```typescript
// src/modules/items/__tests__/items.service.spec.ts
import { Test, TestingModule } from '@nestjs/testing';
import { ItemsService } from '../items.service';
import { PrismaService } from '@/prisma/prisma.service';
import { createMockPrismaService, type MockPrismaService } from '@/common/test/mock-prisma';
import { ErrorCodes } from '@/common/constants/error-codes';
import { itemEntity } from './items.factory';

describe('ItemsService', () => {
  let service: ItemsService;
  let mockPrisma: MockPrismaService;

  beforeEach(async () => {
    mockPrisma = createMockPrismaService();
    const module: TestingModule = await Test.createTestingModule({
      providers: [ItemsService, { provide: PrismaService, useValue: mockPrisma }],
    }).compile();
    service = module.get<ItemsService>(ItemsService);
  });

  afterEach(() => vi.clearAllMocks());

  describe('findById', () => {
    it('should return item DTO when found', async () => {
      const item = itemEntity();
      mockPrisma.item.findFirst.mockResolvedValue(item);

      const result = await service.findById(item.id);

      expect(result.id).toBe(item.id);
      expect(result.email).toBe(item.email);
      expect(mockPrisma.item.findFirst).toHaveBeenCalledWith({
        where: { id: item.id, deletedAt: null },
      });
    });

    it('should throw RESOURCE_001 when not found', async () => {
      mockPrisma.item.findFirst.mockResolvedValue(null);

      await expect(service.findById('non-existent')).rejects.toMatchObject({
        code: ErrorCodes.RESOURCE_001,
      });
    });
  });
});
```

### E2E test con Supertest

```typescript
// test/helpers/auth.ts — inicia sesión con la librería y devuelve la cookie de sesión
export async function signInTestUser(app: NestFastifyApplication): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/sign-in/email')
    .send({ email: TEST_USER.email, password: TEST_USER.password })
    .expect(200);
  // Solo name=value de cada cookie, sin los atributos
  return (res.get('set-cookie') ?? []).map((cookie) => cookie.split(';')[0]).join('; ');
}
```

```typescript
// test/items.e2e-spec.ts
import { HttpAdapterHost } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '@/app.module';
import { mountAuthHandler } from '@/auth/auth.handler';
import { AllExceptionsFilter } from '@/common/filters/all-exceptions.filter';
import { ErrorCodes } from '@/common/constants/error-codes';
import { signInTestUser } from './helpers/auth';

describe('ItemsController (e2e)', () => {
  let app: NestFastifyApplication;
  let sessionCookie: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();

    // Mismo adapter y misma configuración que main.ts (§21). El pipe de validación es APP_PIPE: viene con AppModule.
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix('api', { exclude: ['/'] });
    app.useGlobalFilters(new AllExceptionsFilter(app.get(HttpAdapterHost)));
    mountAuthHandler(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    sessionCookie = await signInTestUser(app);
  });

  afterAll(() => app.close());

  it('GET /api/v1/items → 401 AUTH_001 sin sesión', async () => {
    const { body } = await request(app.getHttpServer()).get('/api/v1/items').expect(401);

    expect(body.error.code).toBe(ErrorCodes.AUTH_001);
  });

  it('GET /api/v1/items → 200 + paginación', async () => {
    const { body } = await request(app.getHttpServer())
      .get('/api/v1/items')
      .set('Cookie', sessionCookie)
      .expect(200);

    expect(body.data).toBeInstanceOf(Array);
    expect(body.meta).toMatchObject({
      total: expect.any(Number),
      page: 1,
      totalPages: expect.any(Number),
      hasNextPage: expect.any(Boolean),
    });
  });

  it('POST /api/v1/items → 422 VAL_001 si el body es inválido', async () => {
    const { body } = await request(app.getHttpServer())
      .post('/api/v1/items')
      .set('Cookie', sessionCookie)
      .send({ name: '' })
      .expect(422);

    expect(body.error.code).toBe(ErrorCodes.VAL_001);
    expect(body.error.details.fields).toContainEqual(expect.objectContaining({ field: 'name' }));
  });
});
```

### Tests de tiempo determinístico

```typescript
describe('isOverdue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('should mark the invoice overdue one second after the due date', () => {
    const invoice = invoiceEntity({ dueAt: new Date('2026-01-01T12:15:00Z') });
    vi.advanceTimersByTime(901 * 1000); // 15 min + 1 seg
    expect(service.isOverdue(invoice)).toBe(true);
  });
});
```

> **Gotchas**
>
> - `vi` y los matchers vienen de Vitest (`globals: true` en `vitest.config.ts`); Vitest necesita el plugin de SWC
>   para la metadata de decoradores de NestJS (ver `backend-stack.md` §Pruebas).
> - `mockDeep<PrismaService>()` tipa cada modelo y método; `$transaction` devuelve el mismo mock al callback.
> - `expect.objectContaining({ code: 'RESOURCE_001' })` para testear `DomainException`.
> - Factories con `overrides` — evita hardcodear valores.
> - E2E: misma configuración que `main.ts` (adapter de Fastify, prefijo, filtro, handler de auth) y sesión real de la
>   librería por cookie; nunca un token armado a mano.
> - E2E tests deben limpiar la DB entre suites para ser determinísticos.
> - `vi.useFakeTimers()` en `beforeEach` + `vi.useRealTimers()` en `afterEach` — nunca dejar fake timers activos.
> - Umbrales de cobertura en `vitest.config.ts` (`test.coverage.thresholds`); los valores, en `testing-strategy.md`.

---

## 21. Bootstrap — main.ts

`[Base]`

```typescript
// src/main.ts
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import { HttpAdapterHost } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { mountAuthHandler } from './auth/auth.handler';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { RequestLoggingInterceptor } from './common/interceptors/request-logging.interceptor';

let isShuttingDown = false;

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: false }), // Pino maneja el logging
  );

  // CRÍTICO para K8s/Docker: cierra limpiamente DB, Redis, BullMQ workers
  app.enableShutdownHooks();

  // Hook de shutdown (Fastify): rechazar nuevos requests durante el cierre con SYS_002 (error-catalog.md)
  app.getHttpAdapter().getInstance().addHook('onRequest', async (_request, reply) => {
    if (isShuttingDown) {
      return reply
        .code(503)
        .header('Retry-After', '30')
        .send({ error: { code: 'SYS_002', message: 'Service temporarily unavailable', statusCode: 503 } });
    }
  });

  process.on('SIGTERM', () => {
    isShuttingDown = true;
  });

  // 1. CORS — la misma lista que los orígenes confiables de la librería de auth (backend-stack.md §CORS)
  app.enableCors({
    origin: process.env.CORS_ORIGINS?.split(',').map((o) => o.trim()) ?? [],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-Request-ID'],
    credentials: true, // necesario para la cookie de sesión
    maxAge: 86400,
  });

  // 2. Helmet — la API no sirve HTML: el CSP va en el frontend (backend-stack.md §Seguridad HTTP)
  await app.register(import('@fastify/helmet'), {
    contentSecurityPolicy: false,
    hsts: { maxAge: 31536000, includeSubDomains: true },
    frameguard: { action: 'deny' },
    noSniff: true,
  });

  // 3. Handler de la librería de autenticación en /api/auth/* (§6), fuera de guards, pipes e interceptors
  mountAuthHandler(app);

  // 4. Global prefix (excluye raíz para health checks sin prefijo)
  app.setGlobalPrefix('api', { exclude: ['/'] });

  // 5. Swagger (solo fuera de producción)
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('My API')
      .setVersion(process.env.npm_package_version ?? 'dev')
      .addCookieAuth('better-auth.session_token') // nombre de la cookie de sesión de la librería
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true, tagsSorter: 'alpha' },
    });
  }

  // La validación no se registra acá: AppValidationPipe es APP_PIPE en AppModule (§2)

  // 6. Interceptors globales SIN DI (los que tienen DI van en app.module.ts con APP_INTERCEPTOR)
  app.useGlobalInterceptors(new RequestLoggingInterceptor());

  // 7. Exception filter global (con HttpAdapterHost — Fastify-safe)
  const httpAdapterHost = app.get(HttpAdapterHost);
  app.useGlobalFilters(new AllExceptionsFilter(httpAdapterHost));

  // 8. Iniciar servidor
  const port = parseInt(process.env.PORT ?? '3000', 10);
  await app.listen(port, '0.0.0.0');

  new Logger('Bootstrap').log(`Application started on port ${port} [${process.env.NODE_ENV}]`);
}

bootstrap().catch((err: unknown) => {
  new Logger('Bootstrap').error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
```

> **Gotchas**
>
> - `enableShutdownHooks()` — obligatorio para deployments en contenedores.
> - Guards, filters e interceptors con DI → `APP_GUARD`/`APP_FILTER`/`APP_INTERCEPTOR` en `AppModule`, no en `main.ts`.
> - Con Fastify: usar `@fastify/helmet` en lugar de `helmet` npm package.
> - Orden importa: CORS → Helmet → handler de auth → prefix → Swagger → interceptors → filter.
> - La validación (`AppValidationPipe`) y los guards van en `AppModule` como `APP_PIPE` / `APP_GUARD`, no en `main.ts`.
> - Sin header `Authorization` en CORS: la sesión viaja en la cookie (`credentials: true`).
> - `0.0.0.0` como host — obligatorio en contenedores (no solo `localhost`).

---

## 22. OpenAPI / Swagger

`[Base]`

### Controller con decoradores completos

```typescript
@ApiTags('items')
@Controller('v1/items')
export class ItemsController {

  @ApiOperation({ summary: 'List all items', description: 'Returns paginated list' })
  @ApiOkResponse({ type: PaginatedResponseDto })
  @Get()
  findAll(@Query() pagination: PaginationDto) { ... }

  @ApiOperation({ summary: 'Get item by ID' })
  @ApiOkResponse({ type: ItemResponseDto })
  @ApiNotFoundResponse({ description: 'Item not found' })
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) { ... }

  @ApiOperation({ summary: 'Create item' })
  @ApiCreatedResponse({ type: ItemResponseDto })
  @Post()
  create(@Body() dto: CreateItemDto) { ... }

  @ApiOperation({ summary: 'Update item' })
  @ApiOkResponse({ type: ItemResponseDto })
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateItemDto) { ... }

  @ApiOperation({ summary: 'Delete item' })
  @ApiNoContentResponse()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) { ... }
}
```

### @ApiResponse con ejemplos inline de error

```typescript
@ApiResponse({
  status: 422,
  description: 'Validation error',
  schema: {
    example: {
      error: {
        code: 'VAL_001',
        message: 'Validation failed',
        statusCode: 422,
        details: {
          fields: [
            { field: 'name', message: 'Too small: expected string to have >=2 characters' },
            { field: 'email', message: 'Invalid email address' },
          ],
        },
        timestamp: '2026-01-01T00:00:00.000Z',
        requestId: '550e8400-...',
        path: '/api/v1/items',
      },
    },
  },
})
@ApiResponse({
  status: 404,
  description: 'Item not found',
  schema: {
    example: {
      error: { code: 'RESOURCE_001', message: 'Item not found', statusCode: 404, details: null,
        timestamp: '2026-01-01T00:00:00.000Z', requestId: '...', path: '/api/v1/items/id' },
    },
  },
})
@Get(':id')
findOne(@Param('id', ParseUUIDPipe) id: string) { ... }
```

---

## 23. Checklist de Setup Inicial

### Estructura base

- [ ] `src/common/` con guards, filters, interceptors, decorators, exceptions, utils, services, dto
- [ ] `src/prisma/` con `PrismaService` wrapper (`@Global`, no `extends PrismaClient`)
- [ ] `src/config/` con `registerAs` + `env.schema.ts` (Zod)
- [ ] `src/auth/` con la instancia de la librería, el handler y `MeController`; `src/tenant/` con `TenantGuard`
- [ ] `src/health/` con liveness + readiness + `PrismaHealthIndicator`
- [ ] `CommonModule` marcado `@Global()`, exporta `PinoLoggerService` y `RequestContextService`

### Respuestas y errores

- [ ] `ResponseInterceptor` registrado como `APP_INTERCEPTOR`
- [ ] `@SkipResponseTransform()` decorator
- [ ] `DomainException` con code + message + status + details
- [ ] `AllExceptionsFilter` con `HttpAdapterHost` registrado en `main.ts`
- [ ] `ErrorCodes` con patrón `DOMINIO_NNN`, alineados con `error-catalog.md`
- [ ] `AllExceptionsFilter` traduce `ZodValidationException` a `422` `VAL_001` con `details.fields` (sin valores)
- [ ] `PaginationMetaDto` con `hasNextPage` / `hasPreviousPage`
- [ ] `PaginatedResponseDto.create()` + `.empty()` + `.map()`

### Autenticación

- [ ] Librería de autenticación (hoy Better Auth) con adapter de Prisma, handler montado en `/api/auth/*`
- [ ] `SessionGuard` → `TenantGuard` → `PermissionsGuard` → `CustomThrottlerGuard` como `APP_GUARD`, en ese orden
- [ ] Tabla de pertenencia (usuario, tenant, rol) + `ROLE_PERMISSIONS` en `permissions.ts`
- [ ] `@Public()` para rutas sin auth
- [ ] `@RequirePermission()` + `@Auth()` decorador compuesto
- [ ] `@CurrentUser()` con field projection + `@CurrentTenant()` / `@TenantId()`
- [ ] `GET /api/v1/me` → `{ user, tenant, permissions }`
- [ ] Pruebas: sin sesión → `401` `AUTH_001`; sin permiso → `403` `AUTHZ_001`; aislamiento entre tenants

### Validación

- [ ] `AppValidationPipe` (`ZodValidationPipe`) como `APP_PIPE` + `ZodSerializerInterceptor`
- [ ] Esquemas Zod en `packages/schemas` (monorepo) y DTOs con `createZodDto`
- [ ] `z.strictObject` en las entradas; `z.coerce.number()` / `z.stringbool()` en query params
- [ ] `ParseUUIDPipe` en todos los `:id` params
- [ ] Reglas reutilizables (`safeString`, `phoneE164`) en el paquete de esquemas

### Observabilidad

- [ ] `RequestIdMiddleware` en `AppModule.configure()`
- [ ] `RequestContextService` con `AsyncLocalStorage`
- [ ] `PinoLoggerService` con `createChildLogger()` para workers
- [ ] `RequestLoggingInterceptor` con slow-request detection + body sanitization
- [ ] `AuditLogInterceptor` + `@AuditAction()` decorator
- [ ] PII obfuscation utils

### Seguridad

- [ ] Helmet (con `@fastify/helmet` si Fastify)
- [ ] CORS con origins desde env var, `credentials: true`; la misma lista que los orígenes confiables de la librería
- [ ] `ThrottlerModule` con Redis store
- [ ] `CustomThrottlerGuard` que lanza `DomainException`
- [ ] `@SkipThrottle()` en health controller
- [ ] `sanitizeData()` utility
- [ ] Cookie de sesión de la librería (`httpOnly` + `Secure` + `SameSite`); parches de la librería en 7 días

### Configuración

- [ ] `registerAs('app', ...)` con `AppConfig` type exportado
- [ ] `envSchema` (Zod) con todos los campos requeridos, incluidos `AUTH_SECRET` y `AUTH_BASE_URL`
- [ ] `validate: (config) => envSchema.parse(config)` en `ConfigModule.forRoot`
- [ ] `.env.example` con todas las variables

### Testing

- [ ] `createMockPrismaService()` helper
- [ ] `createMockConfigService()` helper
- [ ] Factories con `@faker-js/faker` + `overrides` pattern
- [ ] Vitest con `unplugin-swc` + `vitest-mock-extended`; umbrales en `test.coverage.thresholds` de `vitest.config.ts`
- [ ] E2E con adapter de Fastify y cookie de sesión real
- [ ] Estructura `describe > describe > it` con AAA comments

### Bootstrap

- [ ] `enableShutdownHooks()`
- [ ] Graceful shutdown con `isShuttingDown` flag + SIGTERM handler
- [ ] Swagger deshabilitado en producción
- [ ] Handler de la librería de autenticación montado antes de `listen()`
- [ ] Host `0.0.0.0` en `app.listen()`

---

## 24. Email Transaccional

`[Tier 2]`

> Usar cuando el proyecto necesite enviar emails (verificación, notificaciones, facturas, etc.)

### Stack recomendado

| Servicio | Mejor para | Free tier |
|----------|------------|-----------|
| **Resend** | Proyectos nuevos — API moderna, TypeScript-first | 3k emails/mes |
| **SendGrid** | Proyectos enterprise con volumen alto | 100/día |
| **AWS SES** | Ya en AWS ecosystem, costo muy bajo a escala | 62k/mes desde EC2 |

**Decisión**: Resend para proyectos nuevos. AWS SES si ya estás en AWS.

### Setup con @nestjs-modules/mailer + Resend

```bash
pnpm add @nestjs-modules/mailer nodemailer resend
pnpm add -D @types/nodemailer
```

```typescript
// mail/mail.module.ts
import { MailerModule } from '@nestjs-modules/mailer';
import { HandlebarsAdapter } from '@nestjs-modules/mailer/dist/adapters/handlebars.adapter';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { join } from 'path';

@Module({
  imports: [
    MailerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        transport: {
          host: 'smtp.resend.com',
          port: 465,
          secure: true,
          auth: {
            user: 'resend',
            pass: config.get('app.resend.apiKey'),
          },
        },
        defaults: {
          from: `"${config.get('app.name')}" <noreply@${config.get('app.domain')}>`,
        },
        template: {
          dir: join(__dirname, 'templates'),
          adapter: new HandlebarsAdapter(),
          options: { strict: true },
        },
      }),
    }),
  ],
  exports: [MailerModule],
})
export class MailModule {}
```

```typescript
// mail/mail.service.ts
import { MailerService } from '@nestjs-modules/mailer';
import { Injectable } from '@nestjs/common';

export interface WelcomeEmailContext {
  name: string;
  verificationUrl: string;
}

@Injectable()
export class MailService {
  constructor(private readonly mailer: MailerService) {}

  async sendWelcome(to: string, context: WelcomeEmailContext): Promise<void> {
    await this.mailer.sendMail({
      to,
      subject: 'Verificá tu cuenta',
      template: 'welcome', // templates/welcome.hbs
      context,
    });
  }

  async sendPasswordReset(to: string, resetUrl: string): Promise<void> {
    await this.mailer.sendMail({
      to,
      subject: 'Recuperá tu contraseña',
      template: 'password-reset',
      context: { resetUrl, expiresIn: '1 hora' },
    });
  }
}
```

### Envío async con BullMQ (recomendado para producción)

No envíes emails síncronamente en el request — si el servicio de email falla, el request falla. Usá una queue:

```typescript
// mail/mail.processor.ts
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { MailService } from './mail.service';

export const MAIL_QUEUE = 'mail';

export type MailJob =
  | { type: 'welcome'; to: string; name: string; verificationUrl: string }
  | { type: 'password-reset'; to: string; resetUrl: string };

@Processor(MAIL_QUEUE)
export class MailProcessor extends WorkerHost {
  constructor(private readonly mailService: MailService) {
    super();
  }

  async process(job: Job<MailJob>): Promise<void> {
    switch (job.data.type) {
      case 'welcome':
        await this.mailService.sendWelcome(job.data.to, {
          name: job.data.name,
          verificationUrl: job.data.verificationUrl,
        });
        break;
      case 'password-reset':
        await this.mailService.sendPasswordReset(job.data.to, job.data.resetUrl);
        break;
    }
  }
}
```

```typescript
// Encolar desde el service (no enviar directo)
@InjectQueue(MAIL_QUEUE)
private readonly mailQueue: Queue<MailJob>;

await this.mailQueue.add(
  'send',
  { type: 'welcome', to: user.email, name: user.name, verificationUrl },
  { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
);
```

### Alternativa: React Email para templates

En lugar de Handlebars, podés usar [React Email](https://react.email) para crear templates con componentes React y renderizarlos a HTML:

```typescript
// Render a HTML y pasar a mailer
import { render } from '@react-email/render';
import { WelcomeEmail } from './templates/welcome-email';

const html = await render(WelcomeEmail({ name, verificationUrl }));
await this.mailer.sendMail({ to, subject: '...', html });
```

> 📌 **Gotcha**: Los templates de React Email se renderizan en el servidor. Si usás monorepo, ponelos en un package compartido `@repo/emails`.

---

---

## 25. WebSockets y Server-Sent Events (SSE) [Tier 2]

> Usar cuando el proyecto necesite datos en tiempo real: métricas live, notificaciones push, actualizaciones de estado sin polling.

### Cuándo usar qué

| Tecnología | Cuándo | Casos de uso |
|------------|--------|--------------|
| **SSE** | Flujo unidireccional servidor → cliente | Notificaciones, feeds, progreso de jobs |
| **WebSockets** | Comunicación bidireccional | Chat, colaboración en tiempo real, juegos |

> 📌 Para dashboards admin, **SSE es suficiente en el 80% de los casos** y es mucho más simple (HTTP nativo, sin upgrade de protocolo, funciona con proxies/load balancers sin config extra).

---

### Opción A: Server-Sent Events (SSE) con NestJS

```typescript
// notifications/notifications.controller.ts
import { Controller, Get, Sse, MessageEvent } from '@nestjs/common';
import { Observable } from 'rxjs';
import { NotificationsService } from './notifications.service';
import type { SessionUser } from '@/auth/auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';

// SSE es HTTP: el SessionGuard global valida la cookie de sesión como en cualquier ruta.
// El frontend abre el stream con `new EventSource(url, { withCredentials: true })`; nunca un token en la URL.
@Controller('v1/notifications')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get('stream')
  @Sse()
  stream(@CurrentUser() user: SessionUser): Observable<MessageEvent> {
    return this.notificationsService.getStream(user.id);
  }
}
```

```typescript
// notifications/notifications.service.ts
import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import { filter, map } from 'rxjs/operators';

interface Notification {
  userId: string;
  type: string;
  payload: unknown;
}

@Injectable()
export class NotificationsService {
  private readonly events$ = new Subject<Notification>();

  // Llamar desde cualquier parte del sistema para emitir notificaciones
  emit(notification: Notification): void {
    this.events$.next(notification);
  }

  getStream(userId: string): Observable<MessageEvent> {
    return this.events$.pipe(
      filter((event) => event.userId === userId),
      map((event) => ({
        data: { type: event.type, payload: event.payload },
        id: Date.now().toString(),
      })),
    );
  }
}
```

```typescript
// Emitir desde cualquier servicio
@Injectable()
export class OrdersService {
  constructor(private readonly notifications: NotificationsService) {}

  async updateOrderStatus(orderId: string, status: string, userId: string) {
    await this.prisma.order.update({ where: { id: orderId }, data: { status } });
    
    // Notificar al usuario en tiempo real
    this.notifications.emit({
      userId,
      type: 'order.status_changed',
      payload: { orderId, status },
    });
  }
}
```

> ⚠️ **SSE y múltiples pods**: Con K8s y varios pods, el Subject de RxJS es local a cada pod. Si el usuario está conectado al pod A pero el evento se emite en el pod B, no llega. Solución: usar Redis Pub/Sub como bus de eventos entre pods:

```typescript
// Con Redis Pub/Sub para multi-pod
import { Redis } from 'ioredis';

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly events$ = new Subject<Notification>();
  private subscriber: Redis;

  constructor(
    @InjectRedis() private readonly redis: Redis,
  ) {}

  async onModuleInit() {
    this.subscriber = this.redis.duplicate();
    await this.subscriber.subscribe('notifications');
    this.subscriber.on('message', (_, message) => {
      this.events$.next(JSON.parse(message));
    });
  }

  async onModuleDestroy() {
    await this.subscriber.quit();
  }

  async emit(notification: Notification): Promise<void> {
    await this.redis.publish('notifications', JSON.stringify(notification));
  }

  getStream(userId: string): Observable<MessageEvent> {
    return this.events$.pipe(
      filter((e) => e.userId === userId),
      map((e) => ({ data: e })),
    );
  }
}
```

---

### Opción B: WebSockets con @nestjs/websockets

```typescript
// chat/chat.gateway.ts
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { Inject } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import { AUTH, type Auth } from '@/auth/auth';

@WebSocketGateway({
  cors: { origin: process.env.CORS_ORIGINS?.split(','), credentials: true },
  namespace: '/ws',
})
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(
    @Inject(AUTH) private readonly auth: Auth,
    private readonly chatService: ChatService,
  ) {}

  async handleConnection(client: Socket) {
    // La cookie de sesión viaja en el handshake (withCredentials en el cliente); nunca un token en el handshake ni en la URL
    const session = await this.auth.api.getSession({ headers: fromNodeHeaders(client.handshake.headers) });
    if (!session) {
      client.disconnect();
      return;
    }
    client.data.userId = session.user.id;
    await client.join(`user:${session.user.id}`); // Room personal
  }

  handleDisconnect(client: Socket) {
    console.log(`Client disconnected: ${client.id}`);
  }

  // La sesión se verificó al conectar: los mensajes usan client.data.userId
  @SubscribeMessage('message')
  async handleMessage(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { roomId: string; content: string },
  ) {
    const message = await this.chatService.save({
      userId: client.data.userId,
      ...data,
    });
    
    // Emitir a todos en la sala
    this.server.to(`room:${data.roomId}`).emit('message', message);
  }

  // Emitir desde otros servicios
  sendToUser(userId: string, event: string, data: unknown) {
    this.server.to(`user:${userId}`).emit(event, data);
  }
}
```

```typescript
// Instalar dependencias para WebSockets
// pnpm add @nestjs/websockets @nestjs/platform-socket.io socket.io
```

> 📌 **NestJS + Fastify + WebSockets**: `@nestjs/platform-socket.io` usa su propio servidor HTTP interno — es compatible con Fastify sin conflictos. Socket.io corre en paralelo al servidor Fastify.

---

## 26. RBAC Granular: Autorización a nivel de recurso [Tier 2]

> Los permisos por ruta (`@RequirePermission()`, §6) dicen **qué acción** puede hacer el rol del usuario en el tenant
> activo. La autorización a nivel de recurso dice si puede operar sobre **este** recurso (por ejemplo, solo sobre
> sus propias órdenes). No hay jerarquía de roles: cada rol lista sus permisos en `permissions.ts`.
> Falta de permiso → `AUTHZ_001`; recurso de otro tenant → `RESOURCE_001` (ver `error-catalog.md` §4 y §6).

### El problema

```typescript
// ❌ MAL: cualquier usuario autenticado puede ver/editar órdenes de otros usuarios (y de otros tenants)
@Get(':id')
async getOrder(@Param('id') id: string) {
  return this.ordersService.findById(id); // ¿Quién verifica el tenant y que es la orden DEL usuario?
}
```

### Patrón: Policy Guard + Ownership Service

**Desvío (con ADR):** un motor de políticas (CASL, Casbin) solo cuando las reglas superan lo que resuelven los
permisos por rol más el ownership check del servicio (abajo). La forma general es un guard que evalúa políticas:

```typescript
// common/policies/policies.types.ts
export type PolicyAction = 'read' | 'create' | 'update' | 'delete' | 'manage';

export interface PolicyAbility {
  can(action: PolicyAction, subject: unknown): boolean;
}

export interface PolicyHandler {
  handle(ability: PolicyAbility): boolean;
}
```

```typescript
// common/guards/policies.guard.ts
import { CanActivate, ExecutionContext, HttpStatus, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { FastifyRequest } from 'fastify';
import { AbilityFactory } from '../abilities/ability.factory';
import { DomainException } from '@/common/exceptions/domain.exception';
import { ErrorCodes } from '@/common/constants/error-codes';

export const CHECK_POLICIES_KEY = 'check_policies';
export const CheckPolicies = (...handlers: PolicyHandler[]) =>
  SetMetadata(CHECK_POLICIES_KEY, handlers);

@Injectable()
export class PoliciesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly abilityFactory: AbilityFactory,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handlers = this.reflector.get<PolicyHandler[]>(
      CHECK_POLICIES_KEY,
      context.getHandler(),
    );

    if (!handlers || handlers.length === 0) return true;

    // La habilidad se arma con el usuario de la sesión y su rol en el tenant activo
    const { user, tenant } = context.switchToHttp().getRequest<FastifyRequest>();
    const ability = await this.abilityFactory.createFor(user!, tenant!);

    const allowed = handlers.every((handler) => handler.handle(ability));
    if (!allowed) {
      throw new DomainException(ErrorCodes.AUTHZ_001, 'Insufficient permissions', HttpStatus.FORBIDDEN);
    }

    return true;
  }
}
```

```typescript
// modules/orders/policies/order.policies.ts
import { PolicyHandler, PolicyAbility } from '@common/policies/policies.types';
import { Order } from '../domain/order.entity';

// Política: solo el dueño o un rol con permiso de gestión puede ver la orden
export class ReadOrderPolicy implements PolicyHandler {
  constructor(private readonly order: Order, private readonly userId: string) {}

  handle(ability: PolicyAbility): boolean {
    return this.order.userId === this.userId || ability.can('manage', 'Order');
  }
}

export class UpdateOrderPolicy implements PolicyHandler {
  constructor(private readonly order: Order, private readonly userId: string) {}

  handle(ability: PolicyAbility): boolean {
    return this.order.userId === this.userId && ability.can('update', 'Order');
  }
}
```

### Patrón simple: Ownership Checks en Service (recomendado para la mayoría de los casos)

Por defecto, sin CASL/Casbin: el servicio filtra por tenant y verifica el ownership con los permisos del rol:

```typescript
// modules/orders/orders.service.ts
@Injectable()
export class OrdersService {
  async findByIdForUser(id: string, user: SessionUser, tenant: ActiveTenant): Promise<Order> {
    // Filtrar por tenant: una orden de otro tenant "no existe"
    const order = await this.prisma.order.findFirst({ where: { id, tenantId: tenant.id } });
    if (!order) {
      throw new DomainException(ErrorCodes.RESOURCE_001, 'Order not found', HttpStatus.NOT_FOUND);
    }

    // El dueño de la orden, o un rol con permiso para gestionar todas las órdenes del tenant
    const isOwner = order.userId === user.id;
    if (!isOwner && !hasPermission(tenant.role, 'orders:manage')) {
      throw new DomainException(ErrorCodes.AUTHZ_001, 'Insufficient permissions', HttpStatus.FORBIDDEN);
    }

    return order;
  }

  async updateForUser(id: string, dto: UpdateOrderDto, user: SessionUser, tenant: ActiveTenant): Promise<Order> {
    // Primero verificar tenant y ownership
    await this.findByIdForUser(id, user, tenant);

    return this.prisma.order.update({
      where: { id },
      data: dto,
    });
  }
}
```

```typescript
// Controller limpio — el permiso de ruta en @Auth(), el ownership en el service
@Get(':id')
@Auth('orders:read')
async getOrder(
  @Param('id', ParseUUIDPipe) id: string,
  @CurrentUser() user: SessionUser,
  @CurrentTenant() tenant: ActiveTenant,
) {
  return this.ordersService.findByIdForUser(id, user, tenant);
}
```

> 📌 **Cuándo usar CASL/Casbin**: solo con ADR, cuando las reglas son complejas (más de 5-6 combinaciones de
> rol+acción+recurso, o condiciones por atributos del recurso). Para la mayoría de los productos, permisos por rol +
> ownership check en el servicio es más mantenible.

---

---

## §27 — Database Seeding [Base]

> El seeding provee datos de desarrollo reproducibles. Sin seeders, cada dev arranca con una base vacía y tiene que crear datos a mano — lento y no reproducible.

### Setup con Prisma

```typescript
// prisma/seed.ts
import { PrismaClient } from '@prisma/client';
import { faker } from '@faker-js/faker';
import { createAuth } from '../src/auth/auth';

const prisma = new PrismaClient();
// Los usuarios se crean con la librería de autenticación: ella guarda el hash de la contraseña (nunca a mano)
const auth = createAuth(prisma, {
  secret: process.env.AUTH_SECRET!,
  baseUrl: process.env.AUTH_BASE_URL!,
  corsOrigins: [],
});

async function createUser(email: string, name: string) {
  const { user } = await auth.api.signUpEmail({ body: { email, name, password: 'password123' } });
  return prisma.user.update({ where: { id: user.id }, data: { emailVerified: true } });
}

async function main() {
  console.log('🌱 Seeding database...');

  // Limpiar en orden correcto (respetar foreign keys)
  await prisma.order.deleteMany();
  await prisma.product.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.tenant.deleteMany();
  await prisma.user.deleteMany(); // sesiones y cuentas de la librería caen en cascada

  // Crear un tenant y sus usuarios; el rol vive en la tabla de pertenencia (§18), no en el usuario
  const tenant = await prisma.tenant.create({ data: { name: 'Demo' } });

  const adminUser = await createUser('admin@example.com', 'Admin User');
  const regularUsers = [];
  for (let i = 0; i < 10; i++) {
    regularUsers.push(await createUser(faker.internet.email(), faker.person.fullName()));
  }

  const allMembers = [adminUser, ...regularUsers];
  await prisma.membership.createMany({
    data: allMembers.map((u) => ({
      userId: u.id,
      tenantId: tenant.id,
      role: u.id === adminUser.id ? 'owner' : 'member',
    })),
  });
  await prisma.user.updateMany({ data: { activeTenantId: tenant.id } });

  console.log(`✅ Created ${allMembers.length} users in tenant ${tenant.name}`);

  // Crear productos
  const products = await Promise.all(
    Array.from({ length: 20 }, () =>
      prisma.product.create({
        data: {
          tenantId: tenant.id,
          name: faker.commerce.productName(),
          description: faker.commerce.productDescription(),
          price: parseFloat(faker.commerce.price({ min: 10, max: 500 })),
          stock: faker.number.int({ min: 0, max: 100 }),
          status: faker.helpers.arrayElement(['active', 'inactive']),
        },
      }),
    ),
  );

  console.log(`✅ Created ${products.length} products`);

  // Crear órdenes con relaciones
  const allUsers = allMembers;
  const orders = await Promise.all(
    Array.from({ length: 30 }, () => {
      const user = faker.helpers.arrayElement(allUsers);
      const product = faker.helpers.arrayElement(products);
      const quantity = faker.number.int({ min: 1, max: 5 });

      return prisma.order.create({
        data: {
          tenantId: tenant.id,
          userId: user.id,
          status: faker.helpers.arrayElement(['pending', 'processing', 'completed', 'cancelled']),
          items: {
            create: [{
              productId: product.id,
              quantity,
              unitPrice: product.price,
            }],
          },
          total: product.price * quantity,
        },
      });
    }),
  );

  console.log(`✅ Created ${orders.length} orders`);
  console.log('🎉 Seeding complete!');
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
```

### Configuración en package.json

```json
// apps/backend/package.json (o package.json raíz si no es monorepo)
{
  "prisma": {
    "seed": "ts-node --compiler-options '{\"module\":\"CommonJS\"}' prisma/seed.ts"
  }
}
```

### Comandos

```bash
# Seed inicial (después de migrate)
pnpm prisma db seed

# Reset completo: eliminar DB, migrar y seedear
pnpm prisma migrate reset

# Solo seedear (sin resetear)
pnpm prisma db seed
```

### Seed por entorno

```typescript
// prisma/seed.ts — detectar entorno
const isCI = process.env.CI === 'true';
const isStagingReset = process.env.SEED_STAGING === 'true';

async function main() {
  if (isCI) {
    // En CI: solo datos mínimos para tests
    await seedMinimal();
  } else if (isStagingReset) {
    // En staging: datos más realistas
    await seedStaging();
  } else {
    // En desarrollo local: datos ricos para explorar
    await seedDevelopment();
  }
}
```

> 📌 **Instalación**: `pnpm add -D @faker-js/faker ts-node`
>
> ⚠️ **Gotcha**: `prisma migrate reset` **elimina todos los datos** y corre los seeders. Nunca configurar en producción. Usar solo en desarrollo y CI.
>
> ⚠️ **Gotcha con ESM**: Si el proyecto usa `"type": "module"` en package.json, el comando de seed necesita `--esm`: `ts-node --esm prisma/seed.ts`

---

## §28 — Optimistic Locking [Tier 2]

> Previene conflictos cuando dos usuarios intentan modificar el mismo recurso simultáneamente.
> Corresponde al error `RESOURCE_005` del error catalog.
> Alternativa a los locks pesimistas (SELECT FOR UPDATE) — más performante para la mayoría de los casos.

### El problema sin optimistic locking

```
Usuario A lee orden v1  ──┐
Usuario B lee orden v1  ──┼──── ambos leen la misma versión
Usuario A actualiza v1 → v2
Usuario B actualiza v1 → v2  ← sobrescribe los cambios de A sin saberlo ❌
```

### Implementación con campo `version`

```prisma
// prisma/schema.prisma
model Order {
  id        String   @id @default(cuid())
  status    String
  total     Decimal
  version   Int      @default(1)  // ← campo de versión
  updatedAt DateTime @updatedAt
  // ... otros campos
}
```

```typescript
// modules/orders/orders.repository.ts
@Injectable()
export class OrdersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async updateWithVersion(
    id: string,
    data: Partial<Order>,
    expectedVersion: number,
  ): Promise<Order> {
    return this.prisma.$transaction(async (tx) => {
      // 1. Verificar que la versión actual coincide con la esperada
      const current = await tx.order.findUnique({
        where: { id },
        select: { version: true },
      });

      if (!current) {
        throw new DomainException(ErrorCodes.RESOURCE_001, 'Order not found', HttpStatus.NOT_FOUND);
      }

      if (current.version !== expectedVersion) {
        throw new DomainException(ErrorCodes.RESOURCE_005, 'Resource version conflict', HttpStatus.PRECONDITION_FAILED);
      }

      // 2. Actualizar incrementando la versión
      return tx.order.update({
        where: { id },
        data: {
          ...data,
          version: { increment: 1 },
        },
      });
    });
  }
}
```

```typescript
// modules/orders/orders.service.ts
async update(id: string, dto: UpdateOrderDto, user: SessionUser, tenant: ActiveTenant): Promise<Order> {
  // Verificar tenant y ownership primero (§26)
  await this.findByIdForUser(id, user, tenant);
  
  return this.ordersRepository.updateWithVersion(id, dto, dto.version);
}
```

### DTO con version

```typescript
// packages/schemas/src/orders.ts
export const updateOrderSchema = z.strictObject({
  status: z.string().optional(),
  version: z.number().int().min(1), // ← requerido para detectar conflictos
});

// modules/orders/dto/update-order.dto.ts
export class UpdateOrderDto extends createZodDto(updateOrderSchema) {}
```

### Manejo del error en el frontend

```typescript
// Cuando el backend retorna RESOURCE_005, notificar al usuario
// y recargar los datos más recientes

const updateOrder = useMutation({
  mutationFn: (data: UpdateOrderDto) => api.patch(`/orders/${orderId}`, data),
  onError: (error: ApiError) => {
    if (error.code === 'RESOURCE_005') {
      // Invalida el cache para forzar un refetch con la versión actualizada
      queryClient.invalidateQueries({ queryKey: ['orders', orderId] });
      toast.error('Alguien más modificó esta orden. Los datos se actualizaron.');
      return;
    }
    toast.error(getErrorMessage(error.code));
  },
});
```

### Alternativa: Optimistic Updates en el frontend con rollback

```typescript
// Para UX más fluida: actualizar la UI antes de la respuesta del servidor
const updateOrder = useMutation({
  mutationFn: (data: UpdateOrderDto) => api.patch(`/orders/${orderId}`, data),
  
  onMutate: async (newData) => {
    // Cancelar queries en vuelo para evitar sobreescrituras
    await queryClient.cancelQueries({ queryKey: ['orders', orderId] });
    
    // Guardar snapshot del valor anterior
    const previousOrder = queryClient.getQueryData(['orders', orderId]);
    
    // Actualizar optimisticamente
    queryClient.setQueryData(['orders', orderId], (old: Order) => ({
      ...old,
      ...newData,
    }));
    
    return { previousOrder };
  },
  
  onError: (error, _, context) => {
    // Rollback en caso de error
    queryClient.setQueryData(['orders', orderId], context?.previousOrder);
    
    if (error.code === 'RESOURCE_005') {
      toast.error('Conflicto de versión — datos actualizados');
    }
  },
  
  onSettled: () => {
    // Siempre refetch para sincronizar con el servidor
    queryClient.invalidateQueries({ queryKey: ['orders', orderId] });
  },
});
```

> 📌 **Cuándo usar optimistic locking**: Recursos que múltiples usuarios pueden editar simultáneamente (documentos, órdenes en proceso, configs compartidas).
> 
> 📌 **Cuándo usar locks pesimistas** (`SELECT FOR UPDATE`): Operaciones financieras donde la consistencia es crítica y el tiempo de lock es muy corto (débito de saldo, reserva de stock).
>
> ⚠️ **Gotcha**: Si un proceso batch actualiza registros sin incluir el `version`, va a romper el mecanismo de locking para esos registros. Siempre usar `updateWithVersion` para recursos con optimistic locking habilitado.

---

## §29 — Bull Board: Monitoreo de Queues [Tier 2]

> Bull Board es la UI oficial para visualizar y gestionar jobs de BullMQ. Indispensable para debuggear jobs fallidos en producción.

### Setup en NestJS + Fastify

```typescript
// queue/bull-board.setup.ts
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { BullBoardModule } from '@bull-board/nestjs';
import { FastifyAdapter } from '@bull-board/fastify';

// En AppModule o QueueModule
@Module({
  imports: [
    BullBoardModule.forRoot({
      route: '/admin/queues',
      adapter: FastifyAdapter,
    }),
    BullBoardModule.forFeature({
      name: MAIL_QUEUE,
      adapter: BullMQAdapter,
    }),
    BullBoardModule.forFeature({
      name: 'reports',
      adapter: BullMQAdapter,
    }),
    // Agregar todas las queues del proyecto
  ],
})
export class QueueModule {}
```

### Proteger la ruta con Basic Auth

```typescript
// main.ts — proteger /admin/queues con Basic Auth en producción
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyBasicAuth from '@fastify/basic-auth';

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );

  const fastify = app.getHttpAdapter().getInstance();

  // Registrar Basic Auth solo para la ruta de queues
  await fastify.register(fastifyBasicAuth, {
    validate: async (username, password) => {
      const validUser = process.env.BULL_BOARD_USER;
      const validPass = process.env.BULL_BOARD_PASSWORD;
      if (username !== validUser || password !== validPass) {
        throw new Error('Unauthorized');
      }
    },
    authenticate: true,
  });

  fastify.addHook('onRequest', async (request, reply) => {
    if (request.url.startsWith('/admin/queues')) {
      await (fastify as any).basicAuth(request, reply);
    }
  });

  await app.listen(3000, '0.0.0.0');
}
```

### Variables de entorno requeridas

```bash
# .env
BULL_BOARD_USER=admin
BULL_BOARD_PASSWORD=supersecret_change_in_production
```

### Packages requeridos

```bash
pnpm add @bull-board/api @bull-board/nestjs @bull-board/fastify
pnpm add @fastify/basic-auth
```

### Acceso

- **Desarrollo**: `http://localhost:3000/admin/queues`
- **Producción**: `https://api.yourdomain.com/admin/queues` (protegido con Basic Auth)

> ⚠️ **Seguridad**: Nunca exponer `/admin/queues` sin autenticación en producción. Basic Auth es suficiente para acceso interno — si necesitás acceso más robusto, ponerlo detrás de una VPN o IP whitelist.
>
> 📌 **En K8s**: Si la ruta `/admin/queues` no debe ser pública, configurar el Ingress para que solo sea accesible internamente (sin exposición al Ingress público). Ver `infra-stack.md §6` para configuración de Ingress.

---

## §30 — Consultas N+1 [Base]

**Problema:** un listado hace una consulta para la lista y otra por cada fila para traer su relación.
Con 10 filas anda; con 1.000 la pantalla tarda segundos y la base se satura.

**Por defecto:** la relación se pide en la misma llamada (`include` o `select` anidado), o se juntan los
IDs y se trae todo con un solo `findMany` con `in`. Nunca un `await` de Prisma dentro de un `for` o un `map`.

```typescript
// ❌ una consulta por orden
const orders = await this.prisma.order.findMany({ where: { tenantId } });
for (const order of orders) {
  order.items = await this.prisma.orderItem.findMany({ where: { orderId: order.id } });
}

// ✅ la cantidad de consultas no depende de la cantidad de órdenes
const orders = await this.prisma.order.findMany({ where: { tenantId }, include: { items: true } });

// ✅ relación que no se puede incluir: juntar los IDs y pedir una vez
const customers = await this.prisma.customer.findMany({
  where: { tenantId, id: { in: [...new Set(orders.map((o) => o.customerId))] } },
});
```

**Desvío permitido:** una consulta cruda (`$queryRaw` con plantilla, nunca `$queryRawUnsafe`) cuando el
`include` trae columnas o filas de más; el repositorio deja un comentario que dice por qué.

**Control:** una prueba de integración cuenta las consultas con el evento `query` de Prisma
(`log: [{ emit: 'event', level: 'query' }]` en el cliente de pruebas) y comprueba que el número es el mismo
con 1 fila que con 20:

```typescript
it('lists orders with the same number of queries for 1 and 20 orders', async () => {
  let queries = 0;
  prisma.$on('query', () => { queries += 1; });
  // un tenant por medición: cada una ve solo sus propias órdenes
  const countQueries = async (tenantId: string, orders: number) => {
    await seedOrders(tenantId, orders);
    queries = 0;
    await service.listOrders(tenantId);
    return queries;
  };
  expect(await countQueries('tenant-20', 20)).toBe(await countQueries('tenant-1', 1));
});
```

---

## §31 — Restricciones en la base [Base]

**Problema:** la validación del servicio no alcanza. Dos requests concurrentes pasan el mismo `findFirst`
y ambos insertan; un script o un job que no pasa por el servicio deja datos inválidos.

**Por defecto:** toda regla de integridad que la base puede expresar vive en la base:

- **Únicos** con `@unique` o `@@unique`, siempre con `tenantId` adelante en multi-tenant (`@@unique([tenantId, slug])`).
- **Claves foráneas** con `onDelete` explícito; `Restrict` salvo que el hijo no tenga sentido sin el padre (`Cascade`).
- **`NOT NULL`** en todo campo obligatorio: un campo opcional en el schema es una decisión, no el valor por defecto.
- **`CHECK`** (montos positivos, rangos, estados válidos) en el SQL de la migración: Prisma no los declara en el schema.

El servicio no hace «consultar y después insertar»: inserta y traduce el error de la base al catálogo.

```typescript
// src/common/utils/prisma-errors.ts
import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DomainException } from '@/common/exceptions/domain.exception';
import { ErrorCodes } from '@/common/constants/error-codes';

export function mapPrismaError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new DomainException(ErrorCodes.RESOURCE_002, 'Resource already exists', HttpStatus.CONFLICT);
  }
  throw error;
}

// Al borrar con onDelete: Restrict, P2003 significa que hay hijos: el recurso está en uso.
// Al crear o actualizar, P2003 significa que el padre no existe: eso es RESOURCE_001, no RESOURCE_003.
export function mapPrismaDeleteError(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
    throw new DomainException(ErrorCodes.RESOURCE_003, 'Resource in use', HttpStatus.CONFLICT);
  }
  throw error;
}

// uso: await this.prisma.product.create({ data }).catch(mapPrismaError);
//      await this.prisma.category.delete({ where }).catch(mapPrismaDeleteError);
```

```sql
-- prisma/migrations/<fecha>_product_price_check/migration.sql (agregado a mano)
ALTER TABLE "Product" ADD CONSTRAINT "Product_price_positive" CHECK ("price" > 0);
```

**Desvío permitido:** con soft delete (`deletedAt`), el único va como índice parcial
(`CREATE UNIQUE INDEX ... WHERE "deletedAt" IS NULL`) en el SQL de la migración, porque `@@unique` también
bloquearía reusar el valor de una fila borrada. Como el índice no está en el schema, se revisa cada migración
que genere `prisma migrate dev` después: si trae un `DROP INDEX` de ese índice, se saca a mano.

**Control:** pruebas de integración contra una base real (ver `testing-strategy.md`) que insertan el
duplicado y esperan `409` con `RESOURCE_002` sin que cambie la cantidad de filas; CI aplica las
migraciones sobre una base limpia, así un `CHECK` escrito a mano se prueba igual que el resto.

---

## §32 — Idempotencia [Tier 2]

**Problema:** la red corta la respuesta, el cliente reintenta y el pedido se crea dos veces, o el cobro
se hace dos veces. Lo mismo pasa con un job que BullMQ vuelve a correr después de una falla.

**Por defecto:** toda operación que crea algo que no debe duplicarse (pedidos, cobros, envíos) acepta el
header `Idempotency-Key` (un UUID que genera el cliente por intento lógico, no por reintento). La clave se
guarda por tenant con el hash del pedido y la respuesta:

```prisma
model IdempotencyKey {
  tenantId    String
  key         String
  requestHash String
  response    Json?
  createdAt   DateTime @default(now())

  @@id([tenantId, key])
}
```

```typescript
// src/common/idempotency/idempotency.service.ts
async run<T>(tenantId: string, key: string, body: unknown, handler: () => Promise<T>): Promise<T> {
  const requestHash = createHash('sha256').update(JSON.stringify(body)).digest('hex');
  try {
    await this.prisma.idempotencyKey.create({ data: { tenantId, key, requestHash } });
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
    const saved = await this.prisma.idempotencyKey.findUniqueOrThrow({ where: { tenantId_key: { tenantId, key } } });
    if (saved.requestHash !== requestHash) {
      throw new DomainException(ErrorCodes.RESOURCE_002, 'Idempotency key already used with a different request', HttpStatus.CONFLICT);
    }
    if (saved.response === null) {
      throw new DomainException(ErrorCodes.RESOURCE_002, 'Request with this idempotency key is in progress', HttpStatus.CONFLICT);
    }
    return saved.response as T;
  }
  let result: T;
  try {
    result = await handler();
  } catch (error) {
    // la operación no se hizo: se libera la clave para que el cliente reintente
    await this.prisma.idempotencyKey.delete({ where: { tenantId_key: { tenantId, key } } });
    throw error;
  }
  // la operación ya se hizo: si guardar la respuesta falla, la clave NO se libera (un reintento la repetiría)
  // la misma respuesta la primera vez y en cada reintento
  const response = (result ?? {}) as T;
  await this.prisma.idempotencyKey.update({
    where: { tenantId_key: { tenantId, key } },
    data: { response: response as Prisma.InputJsonValue },
  });
  return response;
}
```

En los jobs, el `jobId` de BullMQ sale de la clave de negocio (`order-${orderId}-invoice`): BullMQ no
encola dos jobs con el mismo `jobId` mientras el primero siga guardado. Con `removeOnComplete` (§19) el
job se borra y el `jobId` se puede volver a usar: el job mismo tiene que ser idempotente.

**Desvío permitido:** una operación que ya es idempotente por diseño (un `PUT` que reemplaza el recurso,
un único de §31 sobre una clave natural como el número de factura) no necesita el header.

**Control:** prueba e2e que manda el mismo pedido dos veces con la misma clave y comprueba que la
segunda respuesta es igual a la primera y que hay una sola fila; con otro body, `409` con `RESOURCE_002`.
Un job programado borra las claves de más de 24 horas.

> **Gotchas**
>
> - El hash usa el DTO ya validado por Zod: las claves salen en el orden del esquema y sin campos desconocidos,
>   así que el mismo pedido da el mismo hash aunque el JSON venga con otro orden.
> - Una respuesta vacía se guarda como `{}`: Prisma no guarda `undefined` y un `null` dejaría la clave «en curso».
> - El pago con un proveedor externo pasa también la clave al proveedor; su rechazo por duplicado es `PAYMENT_003`.

---

## §33 — CSRF [Base]

**Problema:** la sesión viaja en una cookie y el navegador la manda sola. Una página de otro sitio puede
hacer que el navegador del usuario mande un `POST` a la API con su sesión.

**Por defecto:** tres capas, sin token CSRF propio:

1. La cookie de sesión es `SameSite=Lax` (la pone la librería de autenticación, ver §15): frena el `POST`
   desde otro sitio, pero no desde un subdominio del mismo sitio.
2. La librería valida el header `Origin` en sus rutas (`/api/auth/*`) contra `trustedOrigins` (ver §6).
3. Para `/api/v1/*`, un guard global rechaza todo método que cambia estado con cookie y sin un `Origin`
   de la lista de CORS. Los `GET` nunca cambian estado.

```typescript
// src/common/guards/origin.guard.ts
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

@Injectable()
export class OriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<FastifyRequest>();
    // sin cookie no hay sesión que robar: SessionGuard responde AUTH_001
    if (!STATE_CHANGING_METHODS.has(request.method) || !request.headers.cookie) return true;
    const allowedOrigins = this.config.get('app.cors.origins', { infer: true });
    if (request.headers.origin && allowedOrigins.includes(request.headers.origin)) return true;
    throw new DomainException(ErrorCodes.SYS_005, 'Origin not allowed', HttpStatus.BAD_REQUEST);
  }
}
```

**Desvío permitido:** un token CSRF sincronizado (double submit) solo si la API recibe formularios HTML
servidos por el backend o clientes que no mandan `Origin`, con ADR.

**Control:** prueba e2e que hace un `POST` con la cookie de sesión y `Origin: https://evil.example`, y otro
sin `Origin`: ambos `400` con `SYS_005` y el recurso no cambia. CORS no es una protección CSRF: un pedido
simple pasa CORS igual; la protección es este guard.

---

## §34 — Diseño de módulos y servicios [Base]

**Problema:** las reglas de negocio quedan repartidas entre controllers, servicios y repositorios de otros
módulos; cada cambio toca cinco archivos y nadie sabe dónde vive una regla.

**Por defecto:**

- Un módulo por capacidad de negocio (ver §1), no por tipo de archivo.
- El controller solo traduce HTTP: valida (§2), llama a un método del servicio y devuelve. Sin `if` de negocio.
- Las reglas viven en el servicio de su módulo. Otro módulo las usa por el servicio exportado, nunca
  importando su repositorio ni consultando sus tablas con Prisma.
- Sin ciclos entre módulos: un `forwardRef()` es la señal de que una responsabilidad está en el módulo
  equivocado o de que hace falta un evento.
- Una función hace una cosa; una abstracción (interfaz, clase base, patrón) aparece con el segundo caso real,
  no con el primero.

**Desvío permitido:** CQRS o arquitectura hexagonal en un módulo cuyo dominio lo pide (muchas reglas,
varias fuentes de datos), con ADR que diga qué problema no resuelve el servicio simple.

**Control:** regla de lint contra ciclos de imports; en la revisión, buscar `forwardRef(` y los imports de
`*.repository` desde otro módulo.

---

_Mantener actualizado al establecer nuevos patrones._
_Última actualización: 2026-12-10_
