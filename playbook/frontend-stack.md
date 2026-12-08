# React Admin Stack — Principios y elecciones por defecto

> Referencia para proyectos React de tipo admin/dashboard.
> Cada capa dice cuatro cosas: **problema**, **por defecto**, **desvío permitido** y **control**.
> Sin versiones: se instala la última estable al iniciar y la versión vive en el lockfile.
> Un proyecto que se aparta de una capa lo deja escrito en un ADR propio; sin ADR, vale este documento
> (ver `.agent/rules/playbook.md`).
> Ver `api-contract.md` para el contrato con el backend (envelopes, errores, sesión).

---

## Índice

1. [Resumen](#1-resumen)
2. [Framework y build](#2-framework-y-build)
3. [Lenguaje](#3-lenguaje)
4. [Interfaz](#4-interfaz)
5. [Iconos, gráficos y tablas](#5-iconos-gráficos-y-tablas)
6. [Estado del cliente](#6-estado-del-cliente)
7. [Datos del servidor](#7-datos-del-servidor)
8. [Cliente HTTP](#8-cliente-http)
9. [Formularios](#9-formularios)
10. [Validación](#10-validación)
11. [Autenticación](#11-autenticación)
12. [Routing](#12-routing)
13. [Pruebas](#13-pruebas)
14. [Calidad: lint, formato y hooks](#14-calidad-lint-formato-y-hooks)
15. [Monitoreo de errores](#15-monitoreo-de-errores)
16. [Dependencias](#16-dependencias)
17. [Variables de entorno](#17-variables-de-entorno)
18. [Toasts y fechas](#18-toasts-y-fechas)
19. [Integración con el backend](#19-integración-con-el-backend)

---

## 1. Resumen

| Capa | Por defecto | Desvío permitido | Control |
| --- | --- | --- | --- |
| Framework y build | React + Vite | Sitios de contenido: Astro u otro, sin framework de interfaz | Revisión |
| Lenguaje | TypeScript `strict` | — | `tsc --noEmit` en CI |
| Interfaz | shadcn (código propio) con tokens de la marca + componentes de producto | Sitios de contenido sin framework de interfaz | Lint (`no-restricted-imports`) + revisión |
| Estado del cliente | Escalera: `useState` → URL → TanStack Query → Context → Zustand | — (nada de Redux) | Lint + revisión |
| Datos del servidor | TanStack Query, siempre | — | Lint (plugin de TanStack Query + `no-restricted-imports`) |
| Cliente HTTP | Un solo cliente `fetch` tipado, con errores y sesión | Axios, si el proyecto lo justifica (ADR) | Pruebas del cliente + lint |
| Formularios | React Hook Form + `zodResolver` | — | Revisión |
| Validación | Zod | class-validator solo en proyectos que ya lo usan | Pruebas de esquemas |
| Autenticación | Cliente de la librería de auth del backend (hoy Better Auth) | Proveedor externo (Keycloak u otro), con el backend | Pruebas de rutas protegidas |
| Routing | React Router | TanStack Router (ADR) | Revisión |
| Pruebas | Vitest + Testing Library + MSW; Playwright en flujos críticos | — | CI |
| Calidad | ESLint estricto + Prettier + Husky/lint-staged + commitlint | — | CI + hooks |
| Monitoreo | Sentry + `react-error-boundary`, desde el día 1 | Otro servicio de monitoreo equivalente (ADR) | Revisión del setup |
| Dependencias | pnpm + alertas de dependencias desde el día 1 | npm o yarn (ADR) | Dependabot o Renovate activo |
| Variables de entorno | Validadas con Zod al arrancar | — | Build falla si falta una |
| Toasts / fechas | sonner / date-fns | react-hot-toast / dayjs | Revisión |

---

## 2. Framework y build

**Problema:** renderizar una interfaz con estado y tener un ciclo de desarrollo rápido.

**Por defecto:** React con Vite. Es el ecosistema con más librerías para paneles de administración y la herramienta de build estándar para proyectos nuevos.

**Desvío permitido:**
- Sitios de contenido (landing, blog, documentación): Astro u otro generador, **sin framework de interfaz** salvo en las islas que lo necesiten.
- Webpack solo en un proyecto heredado que ya lo usa.

**Control:** revisión al crear el proyecto; cualquier otro framework necesita ADR.

---

## 3. Lenguaje

**Problema:** detectar errores antes de ejecutar y documentar los contratos entre módulos.

**Por defecto:** TypeScript con `strict: true`. Config mínima en `tsconfig.app.json`:

```json
{
  "compilerOptions": {
    "strict": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "noUncheckedIndexedAccess": true,
    "verbatimModuleSyntax": true,
    "moduleResolution": "bundler",
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "paths": { "@/*": ["./src/*"] }
  }
}
```

**Desvío permitido:** ninguno. JavaScript sin tipos no es una opción en proyectos con más de una persona.

**Control:** `tsc --noEmit` en CI; `@typescript-eslint/no-explicit-any` en `error`.

---

## 4. Interfaz

**Problema:** tener componentes accesibles y consistentes con la marca, sin pelear contra una librería ajena.

**Por defecto:** **shadcn**: el código de cada componente se copia al proyecto (`src/components/ui/`) y es nuestro. Encima:

1. **Tokens de la marca** (colores, tipografía, radios, espaciado) como variables CSS en el tema de Tailwind. Los componentes usan los tokens, nunca colores sueltos.
2. **Componentes de producto** (`src/components/<dominio>/`) que componen los de `ui/` con el lenguaje del negocio: `<StatusBadge>`, `<MoneyInput>`, `<EntityTable>`.

```
npm package (librería cerrada):          shadcn (código propio):
  código en node_modules                   código en src/components/ui/
  personalizar = pisar estilos             personalizar = editar el archivo
  atado a su API y sus breaking changes    se actualiza cuando el equipo decide
```

```bash
pnpm dlx shadcn@latest init
pnpm dlx shadcn@latest add button input dialog select table card badge
```

```typescript
// src/lib/utils.ts — generado por shadcn
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
```

**Nada de librerías cerradas** de componentes (MUI, Ant Design, Chakra y similares): traen su propio sistema de estilos, que termina compitiendo con los tokens de la marca.

**Desvío permitido:** sitios de contenido (Astro u otro) sin framework de interfaz; usan los mismos tokens en CSS.

**Control:**
- Lint: `no-restricted-imports` bloquea los paquetes de librerías cerradas (ver §14).
- Revisión: un color o tamaño literal en un componente en lugar de un token se corrige en el PR.

---

## 5. Iconos, gráficos y tablas

**Problema:** cubrir las necesidades típicas de un panel sin sumar sistemas de estilos paralelos.

**Por defecto:**
- **Iconos:** Lucide (`lucide-react`), el set que ya usa shadcn. Importar solo los iconos usados.
- **Gráficos:** Recharts, base de los gráficos de shadcn. Revisá esos componentes antes de armar uno desde cero.
- **Tablas:** TanStack Table (headless) pintada con la `Table` de shadcn; el `DataTable` de shadcn es el punto de partida.
- **Selector de fechas:** el `Calendar` de shadcn con date-fns.

**Desvío permitido:** otra librería de gráficos (por ejemplo Visx) cuando Recharts no alcanza, con ADR.

**Control:** revisión; un segundo set de iconos o una grilla de datos cerrada no entra sin ADR.

---

## 6. Estado del cliente

**Problema:** guardar cada dato en el lugar que corresponde, para que no haya dos fuentes de verdad.

**Por defecto: la escalera.** Se usa el primer escalón que alcanza:

| Escalón | Para qué | Ejemplo |
| --- | --- | --- |
| 1. `useState` / `useReducer` | Estado de una sola pantalla o componente | Un modal abierto, el paso de un wizard |
| 2. URL (search params) | Lo que se tiene que poder compartir o recargar | Filtros, página, orden, pestaña activa |
| 3. TanStack Query | **Datos del servidor, siempre** | Listados, detalles, el usuario actual |
| 4. Context | Global y que cambia poco | Tema, idioma, configuración de la app |
| 5. Zustand | Compartido entre pantallas, que cambia seguido o tiene que persistir | Preferencias de la interfaz, un carrito local, el estado de la barra lateral |

Reglas:
- **Nunca datos del servidor en Zustand** (ni en Context, ni en `useState` copiados de una query). Si vino del servidor, vive en la caché de TanStack Query.
- **Nada de Redux** (ni Redux Toolkit).
- Un store de Zustand por responsabilidad, en `src/stores/` o `features/<name>/stores/`.

**Desvío permitido:** ninguno.

**Control:**
- Lint: `no-restricted-imports` prohíbe `redux`, `react-redux` y `@reduxjs/toolkit`, y prohíbe importar el cliente HTTP desde los stores (ver §14).
- Revisión: un `useEffect` que copia datos de una query a un store se rechaza.

---

## 7. Datos del servidor

**Problema:** caché, revalidación, estados de carga y error, y mutaciones, sin `useEffect` + `useState` a mano.

**Por defecto:** **TanStack Query**. Los componentes **no llaman al servidor directo**: consumen hooks del feature, que envuelven `useQuery` / `useMutation` y usan el cliente HTTP.

```
features/<name>/
├── api/          # funciones que usan el cliente HTTP (getUsers, createUser)
├── hooks/        # useUsers, useCreateUser — envuelven TanStack Query
└── components/   # usan los hooks; nunca el cliente HTTP ni fetch
```

```ts
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status < 500) && failureCount < 2,
      refetchOnWindowFocus: false,
    },
    mutations: { retry: 0 },
  },
});
```

Las query keys se arman con fábricas por feature (`userKeys.list(filters)`), no con strings sueltos.

**Desvío permitido:** ninguno.

**Control:**
- Lint: `@tanstack/eslint-plugin-query` (`flat/recommended`): dependencias de la key, funciones estables.
- Lint: en `components/` y `pages/`, `no-restricted-imports` prohíbe el cliente HTTP y `no-restricted-globals` prohíbe `fetch` (ver §14).

---

## 8. Cliente HTTP

**Problema:** hablar con la API de una sola manera: misma base URL, mismo manejo de errores, misma sesión.

**Por defecto:** **un solo cliente `fetch` tipado** en `src/lib/api-client.ts`, sin dependencias:

- Envía la cookie de sesión (`credentials: 'include'`) y un timeout con `AbortSignal`.
- Desenvuelve el envelope `{ data, meta }` y convierte `{ error }` en un `ApiError` con `status`, `code`, `message`, `requestId` y `details` (ver `api-contract.md` §11 y `error-catalog.md`).
- Ante un `401`, invalida la sesión y manda al login.
- Puede validar la respuesta con un esquema Zod cuando el contrato lo pide.

```ts
// src/lib/api-client.ts (esqueleto)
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

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${env.VITE_API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
    signal: init.signal ?? AbortSignal.timeout(30_000),
  });
  if (res.status === 401) onUnauthorized();
  const body = res.status === 204 ? undefined : await res.json();
  if (!res.ok) {
    const e = body?.error ?? {};
    throw new ApiError(res.status, e.code ?? 'SYS_001', e.message ?? res.statusText, e.requestId, e.details);
  }
  return body as T;
}

export const api = {
  get: <T>(path: string, init?: RequestInit) => request<T>(path, { ...init, method: 'GET' }),
  post: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(data) }),
  // patch, put, delete con la misma forma
};
```

**Desvío permitido:** Axios, si el proyecto lo justifica (por ejemplo, progreso de subida de archivos o interceptores que ya existen en un proyecto heredado), con ADR. Sigue siendo **un solo** cliente.

**Control:**
- Pruebas del cliente con MSW: éxito, error con envelope, `401`, timeout y respuesta `204`.
- Lint: `no-restricted-imports` impide importar `axios` si no hay ADR, y el cliente desde componentes.

---

## 9. Formularios

**Problema:** formularios con validación, errores por campo y buen rendimiento.

**Por defecto:** **React Hook Form** con **`zodResolver`** (`@hookform/resolvers/zod`). El esquema Zod es la única definición de la forma del formulario; el tipo sale de `z.infer`.

```ts
const form = useForm<CreateUserInput>({
  resolver: zodResolver(createUserSchema),
  defaultValues: { email: '', name: '' },
});
```

Los errores de validación del servidor (`VAL_*`) se mapean a `form.setError` por campo.

**Desvío permitido:** ninguno.

**Control:** revisión (no hay validación manual en `onSubmit`); pruebas de los formularios críticos con Testing Library.

---

## 10. Validación

**Problema:** una sola definición de cada forma de datos, compartida por tipos y validación.

**Por defecto:** **Zod**.
- **Monorepo:** los esquemas viven en un paquete compartido (`packages/schemas`) que usan frontend y backend.
- **Repos distintos:** se comparte un **contrato** (un paquete versionado con los esquemas, o la especificación OpenAPI del backend con tipos generados) y **cada lado valida lo que recibe**: el backend valida el cuerpo de cada request; el frontend valida lo que necesita de las respuestas.

```ts
// packages/schemas/src/user.ts
export const createUserSchema = z.object({
  email: z.email(),
  name: z.string().min(1).max(100),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;
```

**Desvío permitido:** class-validator solo en proyectos que ya lo usan.

**Control:** pruebas de los esquemas (casos válidos e inválidos); en monorepo, el typecheck de ambos lados rompe si el contrato cambia.

---

## 11. Autenticación

**Problema:** saber quién es el usuario y proteger rutas, sin implementar el protocolo de sesión a mano.

**Por defecto:** el **cliente de la librería de autenticación** que usa el backend (hoy Better Auth, ver `backend-stack.md`). La sesión viaja en una cookie `httpOnly`: el frontend **no guarda tokens** ni en `localStorage` ni en memoria.

```ts
// src/lib/auth-client.ts
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({ baseURL: env.VITE_API_BASE_URL });
// authClient.signIn.email(...), authClient.signOut(), authClient.useSession()
```

- La sesión se lee con el hook de la librería; no se copia a Zustand.
- El **tenant activo** y los **permisos** son propios del producto: los devuelve nuestra API y se consumen con TanStack Query. El tenant activo va en la URL (`/t/:tenant/...`) o en la sesión del servidor, nunca solo en `localStorage`.
- La interfaz oculta lo que el usuario no puede hacer, pero **el backend es quien autoriza**.

**Desvío permitido:** proveedor externo (Keycloak u otro) cuando el backend lo adopta (ver el desvío en `backend-stack.md`); el frontend usa entonces el flujo OIDC que defina ese ADR.

**Control:** pruebas de rutas protegidas (sin sesión redirige al login; sin permiso muestra el estado de acceso denegado); Playwright en el flujo de login.

---

## 12. Routing

**Problema:** navegación, rutas protegidas y estado en la URL.

**Por defecto:** **React Router**. Los filtros, la página y la pestaña viven en los search params (escalón 2 de §6).

**Desvío permitido:** TanStack Router en proyectos nuevos que priorizan search params tipados, con ADR.

**Control:** revisión; pruebas de los guards de ruta.

---

## 13. Pruebas

**Problema:** cambiar código con confianza, probando como lo usa una persona.

**Por defecto:**
- **Vitest** como runner (integración nativa con Vite).
- **Testing Library** (`@testing-library/react`, `user-event`, `jest-dom`): se prueba el comportamiento visible, no la implementación.
- **MSW** para simular la API a nivel de red: el código no sabe que está siendo simulado.
- **Playwright** solo en los **flujos críticos** (login, el alta principal del producto, pagos si los hay).

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    coverage: { provider: 'v8', thresholds: { statements: 70, branches: 50, functions: 70, lines: 70 } },
  },
});
```

Ver `testing-strategy.md` para la estrategia completa.

**Desvío permitido:** ninguno.

**Control:** CI corre pruebas y cobertura en cada PR; el umbral de cobertura rompe el build.

---

## 14. Calidad: lint, formato y hooks

**Problema:** que las reglas de este documento se cumplan solas, sin depender de la memoria de nadie.

**Por defecto:**
- **ESLint estricto** (flat config): `typescript-eslint` `strictTypeChecked`, `react-hooks`, `@tanstack/eslint-plugin-query` y orden de imports.
- **Prettier** para el formato.
- **Husky + lint-staged** (pre-commit) y **commitlint** con Conventional Commits (commit-msg).

```js
// eslint.config.js (extracto)
import pluginQuery from '@tanstack/eslint-plugin-query';
import tseslint from 'typescript-eslint';

const forbiddenEverywhere = [
  { name: 'redux', message: 'Nada de Redux: usá la escalera de estado del playbook.' },
  { name: 'react-redux', message: 'Nada de Redux: usá la escalera de estado del playbook.' },
  { name: '@reduxjs/toolkit', message: 'Nada de Redux: usá la escalera de estado del playbook.' },
  { name: '@mui/material', message: 'Sin librerías cerradas: usá shadcn con los tokens de la marca.' },
  { name: 'antd', message: 'Sin librerías cerradas: usá shadcn con los tokens de la marca.' },
  { name: 'axios', message: 'Un solo cliente fetch tipado (src/lib/api-client); Axios solo con ADR.' },
];
const noServer = { name: '@/lib/api-client', message: 'Usá un hook de TanStack Query del feature.' };

export default tseslint.config(
  ...tseslint.configs.strictTypeChecked,
  ...pluginQuery.configs['flat/recommended'],
  { rules: { 'no-restricted-imports': ['error', { paths: forbiddenEverywhere }] } },
  {
    files: ['src/**/components/**/*.tsx', 'src/pages/**/*.tsx', 'src/**/stores/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: [...forbiddenEverywhere, noServer] }],
      'no-restricted-globals': ['error', { name: 'fetch', message: 'Usá un hook de TanStack Query del feature.' }],
    },
  },
);
```

```json
// package.json — repo simple
{
  "lint-staged": {
    "*.{ts,tsx}": ["eslint --fix", "prettier --write"],
    "*.{json,md,css}": ["prettier --write"]
  }
}
```

En monorepo, lint-staged se configura por workspace (ver `infra-stack.md`).

**Desvío permitido:** ninguno en las reglas de este documento. Otra herramienta de lint o formato (por ejemplo Biome) solo con ADR y con reglas equivalentes.

**Control:** `eslint --max-warnings 0` en CI; los hooks corren en cada commit.

---

## 15. Monitoreo de errores

**Problema:** enterarse de los errores de producción por una alerta, no por un usuario.

**Por defecto, desde el día 1:**
- **Sentry** (`@sentry/react`) inicializado en `main.tsx`, con alerta por error nuevo.
- **`react-error-boundary`** alrededor de las rutas: un error en un componente muestra un fallback y se reporta, en lugar de romper toda la app.
- El `requestId` de los errores de la API se adjunta al evento para correlacionar con los logs del backend.

```ts
Sentry.init({
  dsn: env.VITE_SENTRY_DSN,
  integrations: [Sentry.browserTracingIntegration()],
  tracesSampleRate: 0.1,
});
```

**Desvío permitido:** otro servicio equivalente (con alertas y stack traces), con ADR.

**Control:** revisión del setup inicial; el checklist de arranque del proyecto lo exige.

---

## 16. Dependencias

**Problema:** instalar rápido, de forma reproducible, y enterarse a tiempo de las vulnerabilidades.

**Por defecto:**
- **pnpm**, con el lockfile commiteado. La versión de cada dependencia vive en el lockfile.
- **Alertas de dependencias desde el día 1**: Dependabot o Renovate, con alertas de seguridad activas.
- Los parches de seguridad de la **librería de autenticación** se aplican **dentro de los 7 días** (ver `backend-stack.md`).

**Desvío permitido:** npm o yarn, con ADR.

**Control:** CI instala con lockfile congelado (`pnpm install --frozen-lockfile`) y corre `pnpm audit`; el bot de dependencias abre los PR.

---

## 17. Variables de entorno

**Problema:** que una variable faltante rompa el build, no la app en producción.

**Por defecto:** validación con Zod al arrancar, en `src/env.ts`. `@t3-oss/env-core` es una forma cómoda de hacerlo; un `z.object(...).parse(import.meta.env)` también alcanza.

```ts
// src/env.ts
import { createEnv } from '@t3-oss/env-core';
import { z } from 'zod';

export const env = createEnv({
  client: {
    VITE_API_BASE_URL: z.url(),
    VITE_SENTRY_DSN: z.string().optional(),
  },
  clientPrefix: 'VITE_',
  runtimeEnv: import.meta.env,
});
```

**Desvío permitido:** ninguno.

**Control:** el build falla si falta una variable; `.env.example` completo y revisado en cada PR que agrega una.

---

## 18. Toasts y fechas

**Problema:** notificaciones y manejo de fechas consistentes.

**Por defecto:** **sonner** (el toast que trae shadcn) y **date-fns** (funcional, no muta, se importa por función).

**Desvío permitido:** react-hot-toast; dayjs cuando hace falta compatibilidad con Moment.

**Control:** revisión.

---

## 19. Integración con el backend

El backend responde con un envelope `{ data, meta }` y errores `{ error }` (ver `api-contract.md`). El cliente HTTP (§8) ya desenvuelve los errores; los hooks devuelven al componente solo lo que usa:

```ts
// features/items/hooks/useItems.ts
export function useItems(page = 1, limit = 10) {
  return useQuery({
    queryKey: itemKeys.list({ page, limit }),
    queryFn: () => api.get<{ data: Item[]; meta: PaginatedMeta }>(`/api/v1/items?page=${page}&limit=${limit}`),
    select: (envelope) => ({ items: envelope.data, meta: envelope.meta }),
  });
}

// features/items/hooks/useCreateItem.ts
export function useCreateItem() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateItemInput) => api.post<{ data: Item }>('/api/v1/items', input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: itemKeys.all });
      toast.success('Item creado');
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        toast.error(err.message, { description: err.requestId ? `ID: ${err.requestId}` : undefined });
      }
    },
  });
}
```
