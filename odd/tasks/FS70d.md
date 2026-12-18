# FS70d — Skills de la sala y prueba en upen-ceo

Fila FS70d de `docs/ROADMAP.md`, parte 4 de 4 de FS70. El contexto completo, las decisiones del 15-dic y el plan de la mudanza están en `odd/tasks/FS70.md`.

## Qué es

`/sala-operar` y `/sala-planear` son las skills con las que un agente opera y planea la sala. Hoy viven en repo-panel y llaman a los scripts con `$PANEL/scripts/...`. Esta tarea las trae a flow-skills, llamando a los scripts de FS70a–FS70c relativos a su `SKILL.md`, y prueba la sala de punta a punta en upen-ceo con su `sala.json` versionado.

## Decisiones

- 17-dic — Los comandos conservan su nombre: `/sala-operar` y `/sala-planear`.
- 17-dic — FS70 se parte en cuatro filas por tamaño; FS70d cubre las skills y la prueba en upen-ceo.

## Cuidados

- Mientras esta fila y su par de repo-panel no estén las dos fusionadas, dos paquetes podrían registrar los mismos comandos `/sala-*` (hoy repo-panel no está en los paquetes de Gentle Shell): entregar las dos seguidas.
- Hoy upen-ceo solo tiene `estrategia/sala/sala.json.borrador`; sin `sala.json` la ronda falla con `no_sala`.

## Plan propuesto

Propuesto por el agente el 17-dic; no es una decisión de la persona.

- Mover `skills/sala-operar/` y `skills/sala-planear/` de repo-panel a `skills/`, cambiando `$PANEL/scripts/...` por `../../scripts/...` y quitando las referencias al `config.json` del panel.
- Una prueba que fija que las skills existen y que cada script que nombran existe en el paquete.
- La prueba manual en upen-ceo, con `sala.json` en su raíz.

## Abierto

- nada

## Criterios

- C2 — `/sala-operar` y `/sala-planear` son skills de flow-skills (evidencia: prueba)
- C8 — En upen-ceo, con `sala.json` versionado, la ronda recorre a los miembros sin repo-panel (evidencia: paso manual)
