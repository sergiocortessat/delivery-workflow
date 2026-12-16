---
name: check-status
description: "Resume rama, modo, token del forge, requisitos y cambios sin commit antes de elegir el momento. Úsala al empezar una tarea o cuando el flujo necesite comprobar el estado."
---

### Herramienta: CHECK_STATUS

- **Descripción**: Úsala cuando necesites saber la rama actual, la rama base, el modo de trabajo, si hay cambios sin commit, si la rama sigue a un remoto, si el `.env` del proyecto tiene el token del forge, de qué cuenta es, si `CONTEXT7_API_KEY` tiene valor en ese `.env`, si la config de usuario conserva el Context7 remoto, si está Node 24+, si OpenCode es 2.4.3 o superior con CLI, si los agentes tienen modelo, si los hooks de git están instalados y si el RAG local está al día.

- **Comando de Terminal**: `bash "<carpeta de esta skill>/scripts/check-status.sh"`

Se lanza desde la raíz del repositorio git. La carpeta de esta skill es la que contiene este `SKILL.md`. Rutas por herramienta: `delivery-workflow/references/tool-paths.md`.

#### Especificación de Argumentos

No recibe argumentos.

#### Reglas de Invocación Críticas

- **Procesamiento de respuestas**: El script escribe, en este orden, el repositorio, la rama, la rama base, el modo (`Mode:`, y en simple mode `Rama por defecto:`), el token de GitHub y GitHub CLI (en GitLab, `Forge:` con el host, el token de GitLab y la cuenta), `Context7:` solo si `CONTEXT7_API_KEY` tiene valor en el `.env`, Node, OpenCode solo en opencode con el comando en el PATH (`OpenCode:`: la versión, o que hace falta 2.4.3 o superior), los hooks de git (`Hooks de git:`: `instalados`, `faltan`, `desactualizados`, `otro gestor` o `no se pudo comprobar`), `RAG:` solo con `.docs-rag/inventory.json` en la raíz, `Reglas:` (el hook de reglas de la herramienta activa: `activas`, `faltan` o `no se pudo comprobar`), los modelos de los agentes de la herramienta activa (`Modelos:`: sin configurar, configurado o desincronizado; si `GIT_WORKFLOW_TOOL` no es válido, dice cómo corregirlo), `Context7 remoto:` solo si la config de usuario de la herramienta activa declara el servidor remoto, el remoto con los commits por subir y por bajar, el último commit, la pull request abierta de esta rama si hay token (número, `reviewDecision` e issue de `Closes #N`), los ficheros preparados, los modificados sin preparar y los que no tienen seguimiento. Con código de salida distinto de 0, comunica el error. Rama y ficheros, solo de esta salida. Si la línea de la pull request dice `CHANGES_REQUESTED` y una issue, el momento es cambios pedidos.
- **Modo**: Sale de `.delivery-workflow.yml` en la raíz de `origin/staging` (sin `staging` en `origin`, de la rama base de `origin`), no de la copia local: da igual la rama actual. Lleva una línea `mode: team` o `mode: simple`. Sin fichero, `team`; si solo está en la copia local, la línea lo dice. Solo `Mode: team` y `Mode: simple` son correctas: otra dice qué falta, y el flujo para. En simple mode, `Pull request:` es la abierta de `staging` a la rama por defecto; si dice «no se pudo consultar», no des por hecho que no hay ninguna.
- **Forge**: Sale de `GIT_WORKFLOW_FORGE` (`github` o `gitlab`), del entorno o del `.env`. Sin ella, un `origin` en `gitlab.com` es GitLab y cualquier otro host, GitHub. Una instancia propia de GitLab declara `GIT_WORKFLOW_FORGE=gitlab`, y `GIT_WORKFLOW_FORGE_URL` da la dirección `https://` si la web no está en el host de `origin`. El token es `FORGE_TOKEN`; si no está, valen `GITHUB_TOKEN` y `GITLAB_TOKEN`.
- **Cambios pedidos en GitLab**: `CHANGES_REQUESTED` si un revisor pidió cambios o queda sin resolver un hilo de alguien distinto del autor, hasta que se resuelve. `APPROVED` con alguna aprobación y ninguna pendiente.
- **Forks en GitLab**: No se admiten: con el aviso de fork, dilo.
- **Si falla algo en GitLab**: Sin `curl` o Node, pide que los instale; el token, como en «Si falta el token del forge».
- **Si una línea `Forge:` trae un error**: Comunícalo antes de seguir.
- **Si la rama base no se detecta**: Pide que se defina `GIT_WORKFLOW_BASE` con su nombre.
- **Si falta el token del forge**: Repite el error del script: falta `FORGE_TOKEN` en el `.env` (en `.gitignore`) con un token de su cuenta; en GitLab, con permiso `api`. Los scripts lo leen en cada llamada: no valen la sesión de `gh`/`glab` ni el entorno.
- **Si `Reglas:` no dice «activas»**: Repite su motivo y su orden.
- **Si el forge rechaza el token**: En GitHub, `GitHub CLI` lo dice solo ante `Bad credentials`; en GitLab, lo dice `GitLab:`. Pide otro token en el `.env`.
- **Si la red está bloqueada**: En GitHub lo dice `GitHub CLI`; en GitLab, `GitLab:` o `Forge:`. El token no se ha comprobado: no pidas otro. Di que compruebe la red o que el sandbox permita el host (`/setup-sandbox`, `/expand-sandbox`).
- **Si no se pudo comprobar la cuenta**: Otro error de `gh api user` sale tal cual en `GitHub CLI:`; en GitLab, el mensaje de `GitLab:` que no sea rechazo ni red. No pidas otro token.
- **Si `Modelos:` dice «sin configurar» o «desincronizado»**: No es un error ni bloquea. Dilo una vez: los agentes usan el modelo del chat, y para elegir uno la persona ejecuta `/configure-models` (`apm install` borra las líneas de modelo). Con «no se pudo comprobar», sigue. Si dice que los agentes de opencode aún llevan `skills:`, di que ejecute `/configure-models` antes de usar el flujo: un proveedor `openai-compatible` puede rechazar ese campo.
- **Si falta `gh` (en GitHub) o Node 24+**: Fallarán la issue, la pull request, las etiquetas, la spec y la caché de revisores. Pide instalarlos antes de escribir la tarea.
- **`gh` anterior a 2.82.1 (GitHub)**: Si `gh version` es menor que `2.82.1`, avisa de actualizar: `gh pr edit` falla en versiones antiguas. No bloquea; sin versión legible o en GitLab, no avisa.
- **Si `OpenCode:` pide 2.4.3 o superior**: Solo en opencode. No bloquea. Dilo una vez: hay que actualizar OpenCode. Sin línea `OpenCode:` (otra herramienta o sin el comando en el PATH), no lo pidas.
- **Si `Modelos:` dice que `GIT_WORKFLOW_TOOL` no es válido**: No bloquea. Dilo una vez: corregir `GIT_WORKFLOW_TOOL` en el `.env` o en el entorno con `opencode|claude|cursor|codex`.
- **Si `Hooks de git:` dice `faltan` o `desactualizados`**: Lanza `install-git-hooks.sh` de `commit-changes` una vez. `otro gestor` (`core.hooksPath` o un hook propio) no bloquea: el script escribe la línea que lo encadena.
- **Si `RAG:` dice `apagado`**: El ciclo para y pregunta una vez, antes de empezar: «Enciendo Docker y Ollama» (la persona los arranca, se relanza `/check-status` y, con documentos pendientes, se lanza `setup-docs-rag.mjs reindex` antes de seguir; si siguen sin responder, se vuelve a preguntar) o «Sigo sin RAG» (el ciclo sigue con `grep -n` y `read`; no se vuelve a preguntar en ese chat). Con `N documento(s) sin reindexar`, no para: lanza `setup-docs-rag.mjs reindex` en segundo plano y sigue. Con `al día`, sin línea o con «no se pudo comprobar», nada que hacer.
- **Si sale `Context7:`**: `CONTEXT7_API_KEY` tiene valor en el `.env`. Dilo una vez y recuerda cargarlo antes de abrir el editor. Nunca muestres el valor. Vacía o ausente, no hay línea.
- **Si sale `Context7 remoto:`**: La config de usuario de la herramienta activa aún declara `https://mcp.context7.com/mcp`; el proyecto usa el local que instala `apm`. El viejo se quita a mano. No borres ni edites esa config (rutas en `delivery-workflow/references/tool-paths.md`). Sin herramienta activa o sin remoto, no hay línea.
