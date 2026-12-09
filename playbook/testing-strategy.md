# Testing Strategy

> Estrategia de pruebas para proyectos full-stack NestJS + React.
> Sin versiones: se instala la última estable al iniciar y la versión vive en el lockfile.
> Un proyecto que se aparta de este documento lo deja escrito en un ADR propio; sin ADR, vale este documento
> (ver `.agent/rules/playbook.md`).
> Las herramientas por defecto salen de `backend-stack.md` §Pruebas y `frontend-stack.md`: **Vitest** en los dos lados,
> Testing Library + MSW en el frontend, `supertest` en el backend y Playwright para los flujos críticos.

## Tabla de Contenidos
1. Filosofía de Testing
2. Pirámide de Testing
3. Backend — Vitest (NestJS)
4. Frontend — Vitest + RTL
5. E2E — Playwright
6. Contract Testing
7. Estrategia por capa
8. Coverage Targets
9. CI/CD Integration
10. Factories y Fixtures
11. Monorepo vs Repos Separados
12. Anti-patterns
13. Coverage Targets por Tier
14. Configuración de Coverage en Vitest

---

## §1 — Filosofía de Testing

**Testeamos comportamiento, no implementación.**

El objetivo no es tener cobertura del 100% — es tener confianza para desplegar. Un test que rompe cuando refactoreás el nombre de una variable interna es un test mal escrito. Un test que rompe cuando cambia el comportamiento observable es un test útil.

Principios:
- Tests deben ser **deterministas** — mismo input, mismo output, siempre
- Tests deben ser **independientes** — ningún test depende del orden de ejecución
- Tests deben ser **rápidos** — unit tests < 100ms, integration < 1s
- Tests deben ser **legibles** — otro dev entiende qué falla sin leer el código fuente

---

## §2 — Pirámide de Testing

```
         /\
        /E2E\          ~10% — Playwright — flujos críticos de usuario
       /------\
      / Integr. \      ~30% — Vitest — módulos integrados, APIs, DB
     /------------\
    /   Unit Tests  \  ~60% — Vitest — servicios, utils, hooks, transformaciones
   /----------------\
```

**Regla de oro**: Si podés testear algo como unit test, no uses integration. Si podés testear como integration, no uses E2E.

---

## §3 — Backend: Vitest (NestJS)

### Setup

Vitest con el plugin de SWC (`unplugin-swc`): esbuild no emite la metadata de decoradores que necesita la
inyección de dependencias de NestJS, SWC sí (ver `backend-stack.md` §Pruebas).

```typescript
// vitest.config.ts
import swc from 'unplugin-swc';
import tsconfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [tsconfigPaths(), swc.vite({ module: { type: 'es6' } })],
  test: {
    globals: true,
    root: './',
    environment: 'node',
    include: ['src/**/*.spec.ts', 'test/**/*.e2e-spec.ts'],
    coverage: { provider: 'v8', reportsDirectory: './coverage' },
  },
});
```

> Los alias (`@/...`) salen de `tsconfig.json` con `vite-tsconfig-paths`; no se repiten a mano en la config.

### Unit Tests — Services

```typescript
// items.service.spec.ts
import { Test } from '@nestjs/testing';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';

describe('ItemsService', () => {
  let service: ItemsService;
  let repository: DeepMockProxy<ItemsRepository>;

  beforeEach(async () => {
    repository = mockDeep<ItemsRepository>();

    const module = await Test.createTestingModule({
      providers: [ItemsService, { provide: ItemsRepository, useValue: repository }],
    }).compile();

    service = module.get(ItemsService);
  });

  it('should return paginated items', async () => {
    const mockItems = [createItemFactory(), createItemFactory()];
    repository.findAll.mockResolvedValue({ items: mockItems, total: 2 });

    const result = await service.findAll({ page: 1, limit: 10 });

    expect(result.data).toHaveLength(2);
    expect(result.meta.total).toBe(2);
    expect(result.meta.hasNextPage).toBe(false);
    expect(result.meta.hasPreviousPage).toBe(false);
  });
});
```

### Integration Tests — Repositories (con base de datos real)

La base de pruebas es PostgreSQL real, nunca un mock del ORM: hasta Tier 1, la del `docker-compose.yml` del
proyecto (`DATABASE_URL` de `.env.test`); desde Tier 2, un contenedor propio por corrida con **Testcontainers**.
La imagen es la misma que usa producción y se fija en un solo lugar del proyecto, no en el playbook.

```typescript
// items.repository.spec.ts — Tier 2: Testcontainers
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execSync } from 'node:child_process';

describe('ItemsRepository (integration)', () => {
  let container: StartedPostgreSqlContainer;
  let repository: ItemsRepository;
  let prisma: PrismaService;

  beforeAll(async () => {
    container = await new PostgreSqlContainer(process.env.POSTGRES_IMAGE!).start();
    process.env.DATABASE_URL = container.getConnectionUri();
    execSync('pnpm prisma migrate deploy', { env: process.env });

    const module = await Test.createTestingModule({
      imports: [PrismaModule],
      providers: [ItemsRepository],
    }).compile();

    repository = module.get(ItemsRepository);
    prisma = module.get(PrismaService);
  }, 60_000);

  afterEach(async () => {
    // Limpiar datos entre tests
    await prisma.item.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await container.stop();
  });

  it('should create and find an item', async () => {
    const created = await repository.create(createItemFactory());
    const found = await repository.findById(created.id);
    expect(found).toMatchObject({ id: created.id });
  });
});
```

### E2E Tests — Controllers (con Supertest)

La app corre sobre Fastify, como en producción, y la sesión es la **cookie de la librería de auth**
(`api-contract.md` §6): el test inicia sesión por `/api/auth/*` y manda esa cookie, nunca un `Bearer`.

```typescript
// test/items.e2e-spec.ts
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';

describe('ItemsController (e2e)', () => {
  let app: NestFastifyApplication;
  let cookie: string[];

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();

    // Usuario sembrado por el seed de test (backend-patterns.md §27)
    const login = await request(app.getHttpServer())
      .post('/api/auth/sign-in/email')
      .send({ email: 'test@example.com', password: 'test-password-123' })
      .expect(200);
    cookie = login.get('Set-Cookie') ?? [];
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/items returns 200 with envelope', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/items')
      .set('Cookie', cookie)
      .expect(200)
      .expect((res) => {
        expect(res.body.data).toBeInstanceOf(Array);
        expect(res.body.meta).toHaveProperty('total');
        expect(res.body).not.toHaveProperty('error');
      });
  });

  it('GET /api/v1/items without session returns 401 AUTH_001', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/items')
      .expect(401)
      .expect((res) => expect(res.body.error.code).toBe('AUTH_001'));
  });
});
```

---

## §4 — Frontend: Vitest + React Testing Library

### Setup

```typescript
// vitest.config.ts
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules', 'src/test'],
    },
  },
});
```

```typescript
// src/test/setup.ts
import '@testing-library/jest-dom/vitest';
import { server } from './msw/node';

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
```

### Unit Tests — Custom Hooks

```typescript
// useItemFilters.spec.ts
import { renderHook, act } from '@testing-library/react';
import { useItemFilters } from '@/hooks/useItemFilters';

describe('useItemFilters', () => {
  it('should initialize with default values', () => {
    const { result } = renderHook(() => useItemFilters());
    expect(result.current.filters.page).toBe(1);
    expect(result.current.filters.limit).toBe(10);
  });

  it('should reset page to 1 when filter changes', () => {
    const { result } = renderHook(() => useItemFilters());
    act(() => {
      result.current.setFilter('search', 'test');
    });
    expect(result.current.filters.page).toBe(1);
  });
});
```

### Integration Tests — Componentes con MSW

```typescript
// ItemList.spec.tsx
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/node';
import { ItemList } from './ItemList';
import { createWrapper } from '@/test/utils';

describe('ItemList', () => {
  it('should render items from API', async () => {
    server.use(
      http.get('/api/v1/items', () =>
        HttpResponse.json({
          data: [{ id: '1', name: 'Test Item' }],
          meta: { total: 1, page: 1, limit: 10, totalPages: 1, hasNextPage: false, hasPreviousPage: false },
        }),
      ),
    );

    render(<ItemList />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByText('Test Item')).toBeInTheDocument();
    });
  });
});
```

### MSW Setup

```typescript
// src/test/msw/node.ts
import { setupServer } from 'msw/node';
import { handlers } from './handlers';

export const server = setupServer(...handlers);
```

```typescript
// src/test/msw/handlers.ts
import { http, HttpResponse } from 'msw';

export const handlers = [
  http.get('/api/v1/items', () =>
    HttpResponse.json({
      data: [],
      meta: { total: 0, page: 1, limit: 10, totalPages: 0, hasNextPage: false, hasPreviousPage: false },
    }),
  ),
];
```

---

## §5 — E2E: Playwright

```typescript
// playwright.config.ts
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  use: {
    baseURL: 'http://localhost:3001',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:3001',
    reuseExistingServer: !process.env.CI,
  },
});
```

```typescript
// e2e/auth.spec.ts
import { test, expect } from '@playwright/test';

test.describe('Authentication', () => {
  test('should login and redirect to dashboard', async ({ page }) => {
    await page.goto('/login');
    await page.fill('[data-testid="email"]', 'test@example.com');
    await page.fill('[data-testid="password"]', 'password123');
    await page.click('[data-testid="submit"]');
    await expect(page).toHaveURL('/dashboard');
    await expect(page.locator('h1')).toContainText('Dashboard');
  });

  test('should show error on invalid credentials', async ({ page }) => {
    await page.goto('/login');
    await page.fill('[data-testid="email"]', 'wrong@example.com');
    await page.fill('[data-testid="password"]', 'wrongpassword');
    await page.click('[data-testid="submit"]');
    await expect(page.locator('[data-testid="error-message"]')).toBeVisible();
  });
});
```

> **Regla Playwright**: Usá `data-testid` para selectores en E2E — no selecciones por clases CSS ni texto visible (cambian). Solo para flujos críticos: login, checkout, creación de recursos principales.

---

## §6 — Contract Testing

Para garantizar que frontend y backend cumplen el mismo contrato definido en `api-contract.md`:

### Estrategia: esquemas Zod compartidos + pruebas de integración

La forma por defecto (sin Pact) sale de `api-contract.md` §13:

1. **Esquemas compartidos**: en monorepo, el paquete `@repo/schemas` (`packages/schemas`) con los esquemas Zod de
   cada recurso y los tipos del envelope (`Envelope`, `PaginatedMeta`, `ErrorEnvelope`); entre repos, el paquete
   versionado o la spec OpenAPI que genera el backend.
2. **Pruebas de contrato en el backend**: el e2e parsea la respuesta con el mismo esquema que usa el frontend.
3. **MSW handlers tipados**: en el frontend, los handlers de MSW usan los mismos tipos — si el contrato cambia, los
   handlers y las pruebas del frontend fallan en el typecheck.

```typescript
// Backend — verifica el contrato en E2E con el esquema compartido
import { itemSchema } from '@repo/schemas';
import { z } from 'zod';

const paginatedItems = z
  .object({
    data: z.array(itemSchema),
    meta: z.object({
      total: z.number().int(),
      page: z.number().int(),
      limit: z.number().int(),
      totalPages: z.number().int(),
      hasNextPage: z.boolean(),
      hasPreviousPage: z.boolean(),
      timestamp: z.iso.datetime(),
      requestId: z.string(),
    }),
  })
  .strict(); // el envelope de éxito nunca lleva `error` (api-contract.md §2)

it('GET /api/v1/items matches API contract', async () => {
  const res = await request(app.getHttpServer())
    .get('/api/v1/items?page=1&limit=10')
    .set('Cookie', cookie)
    .expect(200);

  expect(() => paginatedItems.parse(res.body)).not.toThrow();
});

it('POST /api/v1/items with an invalid body returns 422 VAL_001', async () => {
  const res = await request(app.getHttpServer())
    .post('/api/v1/items')
    .set('Cookie', cookie)
    .send({ name: '' })
    .expect(422);

  expect(res.body.error.code).toBe('VAL_001');
});
```

---

## §7 — Estrategia por capa

| Capa | Tipo de test | Tool | Qué testear |
|------|-------------|------|-------------|
| Domain / Entities | Unit | Vitest | Validaciones, transformaciones, reglas de negocio |
| Services | Unit | Vitest + `vitest-mock-extended` | Lógica de negocio con mocks de repositories |
| Repositories | Integration | Vitest + DB real (Testcontainers desde Tier 2) | Queries, transacciones, índices |
| Controllers | E2E | Vitest + Supertest | Request/response, auth, validación |
| Custom Hooks | Unit | Vitest + renderHook | Lógica del hook aislada |
| Componentes | Integration | Vitest + RTL + MSW | Comportamiento UI con API mockeada |
| Flujos completos | E2E | Playwright | Rutas críticas de usuario |

---

## §8 — Coverage Targets

| Capa | Target mínimo | Target ideal |
|------|--------------|--------------|
| Services (backend) | 80% | 90% |
| Repositories (backend) | 70% | 80% |
| Custom Hooks (frontend) | 80% | 90% |
| Componentes críticos | 70% | 80% |
| Utils / helpers | 90% | 100% |

> **No perseguir el 100%**: Los getters simples, los módulos de configuración y los archivos de barrel (`index.ts`) no necesitan tests. Configurá el coverage para excluirlos.

---

## §9 — CI/CD Integration

Sin versiones en el workflow: Node sale de `.nvmrc`, pnpm del campo `packageManager` de `package.json`, y las
imágenes de PostgreSQL y Redis del `docker-compose.yml` del proyecto (las mismas que producción). Las acciones se
fijan por SHA y las actualiza Dependabot o Renovate (ver `infra-stack.md` §5).

```yaml
# .github/workflows/test.yml
name: Tests

on:
  pull_request:
    branches: [main]

jobs:
  backend-tests:
    runs-on: ubuntu-latest
    env:
      DATABASE_URL: postgresql://postgres:postgres@localhost:5432/appdb
      REDIS_URL: redis://localhost:6379
    steps:
      - uses: actions/checkout@<sha>
      - uses: pnpm/action-setup@<sha>
      - uses: actions/setup-node@<sha>
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: cp .env.example .env && docker compose up -d --wait postgres redis
      - run: pnpm prisma migrate deploy
      - run: pnpm test:cov

  frontend-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@<sha>
      - uses: pnpm/action-setup@<sha>
      - uses: actions/setup-node@<sha>
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm test:cov

  e2e-tests:
    runs-on: ubuntu-latest
    needs: [backend-tests, frontend-tests]
    steps:
      - uses: actions/checkout@<sha>
      - uses: pnpm/action-setup@<sha>
      - uses: actions/setup-node@<sha>
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm exec playwright install --with-deps chromium
      - run: pnpm test:e2e
```

> `<sha>` es el commit completo de la acción, con el tag como comentario (`# vN`); nunca una rama ni un tag móvil.

---

## §10 — Factories y Fixtures

### Backend — Object Factories

```typescript
// src/test/factories/item.factory.ts
import { Item } from '@/modules/items/domain/item.entity';

export function createItemFactory(overrides: Partial<Item> = {}): Item {
  return {
    id: crypto.randomUUID(),
    name: 'Test Item',
    description: 'Test description',
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}
```

### Frontend — Test Utilities

```typescript
// src/test/utils.tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactNode } from 'react';

export function createWrapper() {
  return function Wrapper({ children }: { children: ReactNode }) {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
    return (
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    );
  };
}
```

---

## §11 — Monorepo vs Repos Separados

### Monorepo (pnpm workspaces + Turborepo)

```
apps/
  backend/         ← NestJS
  frontend/        ← React + Vite
packages/
  schemas/         ← Esquemas Zod compartidos (@repo/schemas, api-contract.md §13)
  test-utils/      ← Factories, helpers compartidos
```

**Ventajas:**
- Esquemas compartidos entre backend y frontend — un cambio de contrato rompe los dos en el mismo PR
- Un solo CI pipeline con cache de Turborepo
- `pnpm turbo run test` corre todas las pruebas; `--filter=...[origin/main]` solo las afectadas

```json
// turbo.json (configuración completa en infra-stack.md §15)
{
  "tasks": {
    "test": {
      "dependsOn": ["^build"],
      "outputs": ["coverage/**"]
    }
  }
}
```

### Repos Separados

**Estrategia de contrato** (`api-contract.md` §13): un contrato versionado — el paquete de esquemas Zod publicado
con semver, o la spec OpenAPI que genera el backend con tipos generados en el frontend. Para detectar drift:
- El backend tiene tests E2E que parsean la respuesta con el esquema del contrato (§6)
- En CI, el backend genera la spec y la compara con la publicada; un cambio que rompe sin versión mayor falla
- El frontend regenera los tipos, corre el typecheck y sus MSW handlers usan esos mismos tipos

> **Riesgo en repos separados**: El drift de contrato puede no detectarse hasta runtime si los tests E2E del backend no verifican el shape completo. Siempre testear el envelope completo, no solo el status code.

---

## §12 — Anti-patterns

**No testear implementación interna**
```typescript
// MAL — testea el nombre del método privado
expect(service['_buildQuery']).toHaveBeenCalled();

// BIEN — testea el resultado observable
expect(result.data).toHaveLength(3);
```

**No usar `any` en mocks**
```typescript
// MAL
const mockRepo = {} as any;

// BIEN — mock tipado
const mockRepo = mockDeep<ItemsRepository>(); // vitest-mock-extended
```

**No compartir estado entre tests**
```typescript
// MAL — estado compartido
let items = [];
beforeEach(() => items.push(createItemFactory()));

// BIEN — estado fresco por test
it('test', () => {
  const items = [createItemFactory()];
});
```

**No hacer assertions sin await en async tests**
```typescript
// MAL
it('test', () => {
  service.findAll(); // Promise ignorada
  expect(result).toBeDefined(); // Puede ser undefined todavía
});

// BIEN
it('test', async () => {
  const result = await service.findAll();
  expect(result).toBeDefined();
});
```

**No testear todo con E2E**
E2E es lento y frágil. Si podés testear el comportamiento con RTL + MSW, es mejor. Playwright solo para flujos críticos que requieren un browser real.

---

*Estrategia diseñada para proyectos full-stack NestJS + React. Para dudas sobre patrones específicos, ver `backend-patterns.md §20` (backend) y `frontend-patterns.md §15` (frontend).*

---

## §13 — Coverage Targets por Tier

> Valores por defecto que usa `/flow-build` al modo playbook. El porcentaje es mínimo exigido en CI — no un techo.

| Tier | Coverage mínimo | Qué se mide | Gate en CI |
|------|----------------|-------------|-----------|
| Base | 30% | Líneas en `src/` | Warning, no bloquea |
| Tier 1 (MVP / Side Project) | 50% | Líneas en `src/` | Bloquea merge si baja del umbral |
| Tier 2 (Producto en Crecimiento) | 70% | Líneas + branches en `src/` | Bloquea merge |
| Tier 3 (Enterprise) | 85% | Líneas + branches + funciones | Bloquea merge + reporte por PR |

**Distribución esperada por tier:**

| Tier | Unit | Integration | E2E |
|------|------|-------------|-----|
| Base | — | Smoke tests en paths críticos | — |
| Tier 1 (MVP / Side Project) | 60% del total | 30% del total | 10% flujos críticos |
| Tier 2 (Producto en Crecimiento) | 60% del total | 30% del total | 10% flujos críticos |
| Tier 3 (Enterprise) | 60% del total | 25% del total | 15% + contract tests |

> **Regla práctica**: Para MVP, preferir 3-5 tests de integración en el happy path de los flujos críticos (login, operación principal, flujo de pago si aplica) antes que 50 unit tests de utilidades.

---

## §14 — Configuración de Coverage en Vitest

Los dos lados usan Vitest con el proveedor `v8`; el umbral sale de §13 según el tier del proyecto.

```typescript
// vitest.config.ts — Backend NestJS (setup base en §3)
export default defineConfig({
  plugins: [tsconfigPaths(), swc.vite({ module: { type: 'es6' } })],
  test: {
    coverage: {
      provider: 'v8',
      thresholds: {
        lines: 70,      // Ajustar según tier del proyecto
        branches: 70,
        functions: 70,
        statements: 70,
      },
      exclude: [
        '**/*.module.ts',   // Módulos NestJS — solo wiring
        '**/*.dto.ts',      // DTOs de createZodDto — el esquema se prueba en @repo/schemas
        'src/main.ts',      // Bootstrap
        'src/instrumentation.ts',
        'prisma/**',
      ],
    },
  },
});
```

```typescript
// vitest.config.ts — Frontend React
export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      thresholds: {
        lines: 70,       // Ajustar según tier del proyecto
        branches: 70,
      },
      exclude: [
        'src/main.tsx',
        'src/**/*.stories.*',
        'src/**/*.d.ts',
        'src/mocks/**',
      ],
    },
  },
});
```
