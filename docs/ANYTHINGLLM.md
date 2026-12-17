# AnythingLLM local

`/setup-anythingllm` prepara un servidor AnythingLLM local en Docker, compartido por los proyectos de esta máquina. Cada proyecto tiene su propio workspace. La skill es optativa: sin lanzarla, el paquete no instala ni inicia el servicio. El servidor escucha en loopback, normalmente en `http://localhost:3001`; si ese puerto está ocupado, `apply` elige otro y guarda la dirección en `ANYTHINGLLM_URL`.

## Proveedor y modelo

Abre la interfaz web en `http://localhost:3001` —o en la dirección guardada en `ANYTHINGLLM_URL` si se eligió otro puerto— y configura allí el proveedor y el modelo que compartirán los workspaces. Al ejecutar `apply`, la skill documenta `ANYTHINGLLM_URL` y `ANYTHINGLLM_API_KEY` como variables comentadas y vacías en el `.env.example` del proyecto. La skill requiere `ANYTHINGLLM_API_KEY`; genera la clave en AnythingLLM y escríbela en el `.env` local, sin compartirla en el chat. Puedes usar Anthropic, OpenAI, Groq, OpenRouter, opencode Zen, Ollama por API u Ollama local. Para opencode Zen, selecciona **Generic OpenAI** y usa el endpoint `https://opencode.ai/zen/v1`. Ollama local es la opción gratuita y ejecuta el modelo en tu máquina. El plan Go de opencode no se usa desde el chat como proveedor.

Los embeddings usan el motor local incluido en AnythingLLM; no necesitan una API externa. La configuración del proveedor y del modelo se guarda en el servidor, no en cada workspace.

## Modo de chat y búsqueda

`apply` crea los workspaces nuevos en modo `chat` con 10 fragmentos de contexto. Para cambiar el modo o el número de fragmentos, abre el workspace en la interfaz, pulsa el engranaje y edita **Chat Settings**. Los workspaces existentes se reutilizan sin cambiar sus ajustes.

La API de creación del workspace no permite configurar la preferencia de búsqueda. Para probar una recuperación más precisa, cambia manualmente **Search Preference** a **Accuracy Optimized** en los ajustes del workspace, bajo **Vector Database Settings**. Esta opción está disponible con LanceDB.

El modo `query` es la alternativa estricta: responde solo con la información de los documentos y avisa cuando no encuentra información relevante. El modo `automatic` o el agente puede navegar por la web en vez de limitarse al workspace. Usa `query` cuando la respuesta tenga que basarse solo en los documentos cargados.

## Documentos sincronizados

`sync` carga los documentos nuevos o modificados y retira las versiones modificadas o borradas del workspace del proyecto. Incluye:

- Los documentos que selecciona `projectDocFiles` de `setup-docs-rag`, con sus exclusiones y el límite de 512 KB.
- `AGENTS.md`, `CLAUDE.md`, `README.md` y `GLOSSARY.md` del proyecto, si existen.
- Los manifiestos de proyecto reconocidos por `MANIFESTS` y conocidos por git; excluye los lockfiles.
- Del paquete instalado en `apm_modules/venturars/delivery-workflow/`, `README.md`, `GLOSSARY.md`, los documentos `.md`, `.mdx` y `.rst` de `docs/`, y los ficheros `SKILL.md` y `*.agent.md`.

Un rechazo del collector para un fichero no detiene la sincronización; por ejemplo, puede responder HTTP 500 al subir un `.md` vacío. `sync` guarda el hash del contenido y el motivo en el estado `failed`, y no reintenta ese hash hasta que cambie el contenido. El JSON y el log de `sync` muestran los ficheros rechazados, y `detect` muestra su recuento en `sync.failed`. `sync` compara por contenido, no por commit, así que al ejecutarse en la rama base también sube los cambios sin commit del working tree. `sync` exige HTTP 200 en `GET /api/v1/document/accepted-file-types` antes de subir o borrar; si no obtiene HTTP 200, no sube ni borra nada, conserva `documents` sin cambios y anota el motivo en el log; `apply` espera ese HTTP 200 y, si vence el plazo, avisa y no hace la carga inicial, y al cargar reintenta los ficheros ya marcados como `failed`.

No sincroniza código fuente ni `.env`. Los hooks `post-commit` y `post-merge` mantienen la documentación al día en la rama base si existe estado de sincronización. La ejecución de AnythingLLM es independiente de la de docs-rag.

## Persistencia

El servidor usa el volumen Docker con nombre `anythingllm`. El `.env` interno del servidor queda enlazado dentro de ese volumen, por lo que la configuración del proveedor y del modelo sobrevive a borrar y recrear el contenedor. Los workspaces y sus documentos también viven en el almacenamiento compartido del servidor.

## Desvincular un proyecto y borrar el servidor

Lanza `/setup-anythingllm reset` para borrar el workspace del proyecto y su estado de sincronización. Esta orden no borra el contenedor, el volumen ni los workspaces de otros proyectos.

Para eliminar el servidor compartido, quita a mano el contenedor y el volumen `anythingllm` en Docker Desktop, en las pestañas **Containers** y **Volumes**. Al borrar el volumen se pierde la base de datos, todos los documentos y workspaces y la configuración del proveedor y del modelo. `reset` no elimina esos recursos compartidos.

## AnythingLLM Desktop y Docker

AnythingLLM Desktop es una aplicación de uso personal, fuera del paquete. También usa el puerto 3001, pero no ofrece la interfaz web del servidor que administra la skill; si ocupa ese puerto, la skill puede elegir otro para el servidor.

En empresas grandes, Docker Desktop puede ser de pago. Colima, Rancher Desktop y Podman son alternativas; elige una compatible con tu sistema y con la configuración de Docker que usa el proyecto.
