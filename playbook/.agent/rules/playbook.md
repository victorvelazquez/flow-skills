# Engineering Playbook

Este proyecto sigue los estándares definidos en el playbook compartido ubicado en
`../../playbook/` (relativo a la raíz del proyecto).

## Qué es el playbook

El playbook dice **principios y elecciones por defecto**, no versiones. Para cada capa
del stack responde cuatro preguntas:

1. **Problema**: qué resuelve esa capa.
2. **Por defecto**: qué se usa si nadie decidió otra cosa.
3. **Desvío permitido**: cuándo se acepta otra elección.
4. **Control**: cómo se comprueba que se cumple (regla de lint, prueba o revisión).

## Versiones

El playbook no fija versiones. Al iniciar un proyecto se instala la **última versión
estable** de cada herramienta, y desde ese momento la versión vive en el **lockfile**
(`pnpm-lock.yaml` o el que use el proyecto), en `.nvmrc` y en `engines` de `package.json`.
Actualizar una dependencia es un cambio del proyecto, con sus pruebas en verde; no hace
falta tocar el playbook.

## Precedencia: desvíos con ADR

- Si el proyecto difiere del playbook, **gana el proyecto**, siempre que lo deje escrito
  en un **ADR propio** (`docs/adr/NNNN-<titulo>.md`).
- **Sin ADR, vale el playbook.** Una diferencia sin ADR es un defecto a corregir, no
  una decisión.
- El ADR dice qué capa cambia, qué se eligió en su lugar, por qué y cómo se controla
  la nueva elección. Si el playbook ya nombra un desvío permitido para esa capa, el ADR
  explica por qué el proyecto cae en ese caso.

Formato mínimo de un ADR:

```markdown
# NNNN — <título>

- Estado: Aceptado | Reemplazado por NNNN
- Capa del playbook: <frontend-stack §Datos del servidor, por ejemplo>

## Contexto
## Decisión
## Consecuencias
## Control
```

## Documentos disponibles

| Documento | Path | Cuándo consultarlo |
|---|---|---|
| API Contract | `../../playbook/api-contract.md` | Antes de definir cualquier endpoint |
| Backend Stack | `../../playbook/backend-stack.md` | Al inicializar backend o agregar dependencias |
| Frontend Stack | `../../playbook/frontend-stack.md` | Al inicializar frontend o agregar dependencias |
| Infra Stack | `../../playbook/infra-stack.md` | Al configurar CI/CD, Docker, despliegue |
| Backend Patterns | `../../playbook/backend-patterns.md` | Al implementar repositorios, servicios, handlers |
| Frontend Patterns | `../../playbook/frontend-patterns.md` | Al implementar componentes, hooks, estado |
| Error Catalog | `../../playbook/error-catalog.md` | Al definir o manejar errores de la API |
| Testing Strategy | `../../playbook/testing-strategy.md` | Al escribir o configurar tests |

## Cómo usarlos (para agentes de IA)

1. **Antes de elegir una herramienta**: leé la capa en el documento de stack y usá la
   elección por defecto. Si querés otra, revisá el desvío permitido y escribí el ADR
   antes del código.
2. **Al implementar un módulo nuevo**: consultá los documentos de patrones antes de
   escribir código.
3. **Al instalar**: no copies números de versión del playbook (no los tiene); instalá la
   última estable y dejá que el lockfile la fije.
4. **Si el playbook cambia**: el proyecto se alinea, salvo en las capas que tienen un ADR.

## Desvíos de este proyecto

<!-- Listá acá los ADR que se apartan del playbook: número, capa y una línea de motivo -->

_Ningún desvío: rige el playbook completo._
