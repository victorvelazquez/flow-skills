<!-- panel:piloto v1.0 -->
## Panel: preguntas con el piloto automático

Con el piloto automático del panel prendido para este repo, el servidor puede contestar solo algunas preguntas. Para eso, toda pregunta con opciones (`ask_user_choice`) sigue estas reglas:
- La opción recomendada va primera y su etiqueta termina en ` (Recomendada)`; ninguna otra opción lleva esa palabra.
- Si la decisión se puede deshacer sin perder nada (un nombre, un orden, una forma de presentar algo), el título empieza con `[reversible] `.
- Nunca se marca `[reversible]`: una decisión de producto o de diseño, lo que borra o descarta datos, lo que este repo marca como zona crítica o riesgo alto, un permiso, un consentimiento ni una pregunta de entrega.

Con el piloto prendido, el servidor contesta una pregunta `[reversible]` con la opción recomendada (al instante en `auto-nowait`, a los 45 minutos en `auto`) y la anota como provisoria en `autopilot-log.jsonl`. Las demás preguntas esperan a la persona.
<!-- /panel:piloto -->
