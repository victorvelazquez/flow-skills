# Adopción de Orquestación

Este repositorio adopta el perfil de Orquestación (versión 1.0) para trabajar con repo-panel.

## Bloques en `AGENTS.md`

| Bloque | Versión | Uso |
| --- | --- | --- |
| `orquestacion:registro` | 1.0 | Registro del trabajo en `docs/ROADMAP.md` |
| `orquestacion:ciclo` | 1.1 | Ciclo de entrega, sin las regiones `SALA` |
| `panel:tareas` | 1.5 | Único mecanismo de tareas: filas de `docs/ROADMAP.md` |
| `panel:entrega` | 1.0 | Entrega por `/flow-base`, `/flow-commit` y `/flow-pr` |
| `panel:estado` | 1.0 | Estado del trabajo en `.panel/state.json` |
| `panel:calidad` | 1.0 | Reglas para escribir código, pruebas y documentación |

Las plantillas de estos bloques viven en `templates/agents/`, el único catálogo (FS67); `/flow-base --agents-blocks` las compara con el `AGENTS.md` de cada proyecto y ofrece insertar los que faltan y actualizar los viejos.

`templates/agents/profiles.json` declara el orden y los perfiles:

| Perfil | Suma |
| --- | --- |
| `base` (siempre) | `orquestacion:registro`, `panel:tareas`, `panel:entrega`, `orquestacion:ciclo` sin regiones `SALA` y `panel:calidad` |
| `panel` | `panel:estado` |
| `sala` | las regiones `SALA` de `orquestacion:ciclo` |
| `piloto` | `panel:piloto` |

Los perfiles que no son `base` se piden con `--agents-blocks --profile panel,sala,piloto`; el comando `/flow-base` de Pi ofrece solo `base`. Un bloque ya instalado fuera de los perfiles pedidos se sigue ofreciendo si está viejo, y nunca se inserta ni se borra por eso; una región `SALA` ya instalada se conserva al actualizar. Un bloque instalado con una versión más nueva que la del catálogo nunca se baja.

## Decisiones

- El repositorio **no** es miembro de una sala: el bloque `ciclo` no incluye la región `SALA`.
- El roadmap es `docs/ROADMAP.md`. Se inició con las unidades ya entregadas (FS1-FS4, PR #66, #68, #69 y #70); no tiene unidades pendientes.
- `panel:tareas` queda en la versión 1.5 de `templates/agents/`, más nueva que la 1.3 del padrón 1.4 de repo-panel: la persona eligió no bajarla (15-dic), porque la 1.3 pierde las secciones de la ficha que `/flow-commit` exige con `task-ficha-incomplete` y la regla que impide volver a preguntar una decisión registrada.
- `.panel/` se ignora de forma local en `.git/info/exclude`, nunca en `.gitignore`.
- **Padrón del panel:** 1.4
