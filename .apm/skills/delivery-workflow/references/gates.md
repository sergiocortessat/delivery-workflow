# Compuertas de Validación

Detalle de las compuertas de la sección `2. **Validación:**` de `delivery-workflow/SKILL.md`. Las informa `check-status --gates`, que da las líneas `Constitución:` y `Documentación:`; sin `--gates` no salen.

## Cuándo se aplican

- Se pasa `--gates` al empezar la tarea, antes de crear la issue, la rama o la pull request, y otra vez antes de la primera ronda de código.
- Las dos compuertas son paradas duras: no hay escape. Si no se cumplen, se para con una línea que dice qué falta y el paso único que lo arregla.

## Constitución

- Condición: `Constitución:` no dice `hecha`, es decir, `ausente` con su motivo.
- La compuerta depende de los artefactos (`docs/CONSTITUTION.md` y `AGENTS.md` con contenido fuera del bloque Context7), no de haber ejecutado la skill. Si los artefactos están, pasa aunque nadie ejecutara `/setup-constitution`.
- Para en cualquier momento antes de crear la issue, la rama, la pull request o lanzar un subagente, o al continuar una tarea.
- Dice el motivo y el paso: `/setup-constitution`.

## Documentación

Solo cuenta lo desfasado de `Documentación:`, y solo se resuelve antes de la primera ronda de código. Las tareas que solo cambian documentación pasan sin esta compuerta.

- **Context7:** pregunta una sola vez si añade lo que falta al mapeo, y espera confirmación. Con sí, escribe los nombres dentro de `<!-- delivery-workflow:context7 -->` y `<!-- /delivery-workflow:context7 -->` en `AGENTS.md` o `CLAUDE.md`. Con un no, parada dura sin escape: una línea con qué falta y el paso único (añadirlo a mano o pedirlo al agente).
- **RAG:** con `docs-rag` registrado, ofrece `/setup-docs-rag` con su confirmación propia. Nunca reindexa desatendido: sin confirmación, no reindexes. Si queda una fuente sin resolver, no empieces el código: una línea con qué falta.
