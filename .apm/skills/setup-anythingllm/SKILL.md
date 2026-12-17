---
name: setup-anythingllm
description: "Configura un AnythingLLM local compartido entre proyectos: contenedor fijado en Docker, volumen persistente y un workspace por proyecto. Úsala para activar el servicio o preparar su workspace; sin ella, `apm install` no añade nada."
---

### Herramienta: SETUP_ANYTHINGLLM

- **Descripción**: Úsala para configurar un AnythingLLM local compartido por los proyectos de esta máquina. Usa el contenedor `anythingllm` con la imagen fijada `mintplexlabs/anythingllm:1.21.0`, publicado solo en loopback (`127.0.0.1:3001` o un puerto libre), con el volumen Docker `anythingllm` para que la base de datos, los documentos, los workspaces y la configuración del proveedor y del modelo sobrevivan a borrar y recrear el contenedor. Cada proyecto usa su propio workspace `owner-repo`, derivado del remoto `origin`; si no hay remoto, usa el nombre de la carpeta del proyecto. Sin lanzar esta skill, el paquete no cambia de comportamiento.
- **Comando de Terminal**: `node "<carpeta de esta skill>/scripts/setup-anythingllm.mjs" ORDEN [OPCIONES]`, desde la raíz del repositorio. La carpeta de esta skill es `setup-anythingllm`, la que contiene este `SKILL.md`.

El script no instala Docker ni pregunta nada: la skill habla con la persona. Requiere Node 24+. Detecta y aplica solo la configuración local. No es AnythingLLM Desktop ni integra docs-rag ni la indexación de código.

#### Especificación de Argumentos

1. **Orden** _(Obligatorio)_:
   - `detect`: no escribe nada. Devuelve JSON con el daemon de Docker, el contenedor `anythingllm` y su estado, el puerto y qué servicio lo ocupa, la configuración de `.env` (sin valores), el resultado de `GET /v1/auth` (sin mostrar la clave), el workspace del proyecto, `GET /v1/system` y la última sincronización. Si falta `.env`, `ANYTHINGLLM_API_KEY` o `ANYTHINGLLM_URL`, lo indica; si la clave no valida, muestra el estado de `GET /v1/auth` sin imprimirla.
   - `apply`: valida la protección de `.env`, lee `ANYTHINGLLM_API_KEY` del `.env` solo para autenticar las llamadas Bearer y nunca la escribe, crea o reutiliza el contenedor `anythingllm` (y lo arranca si está parado), crea o reutiliza el workspace `owner-repo` y autentica con `GET /v1/auth`. Si el puerto 3001 está ocupado por otro programa o por un AnythingLLM que no es el contenedor fijado, elige un puerto libre y escribe o actualiza solo la línea `ANYTHINGLLM_URL` del `.env`, conservando intactas las demás líneas. No adopta un AnythingLLM ajeno. Repetirlo es seguro y converge sin duplicar contenedor ni workspace. No escribe la clave en ningún sitio, no hace commit, push ni PR y no guarda estado en la carpeta de usuario ni en ficheros versionados del proyecto.
2. **`--root RUTA`** _(Opcional)_: raíz del proyecto; por defecto la del repositorio git o el directorio actual si no hay git.

#### Reglas de Invocación Críticas

- **La persona escribe la clave; tú no la lees ni la pides**: La persona genera su clave en AnythingLLM (Settings → API Keys) y la escribe ella misma en `.env` como `ANYTHINGLLM_API_KEY=…`. Tú no lees ni escribes `.env` ni la clave, y no le pidas que pegue la clave en el chat. El script lee el valor del `.env` exclusivamente para las cabeceras Bearer y no lo muestra en salidas, errores, logs ni estado. Si `apply` elige un puerto alternativo, el script escribe solo la línea `ANYTHINGLLM_URL` y deja intactas las demás líneas.
- **Antes de pedir la clave, mira `.gitignore`**: Lanza primero `detect`. Si `envFile.envInGitignore` es `false`, avisa de que `.env` no está en `.gitignore` y pide añadirlo antes de escribir la clave. `.env.example` documenta `ANYTHINGLLM_URL` y `ANYTHINGLLM_API_KEY` comentadas y vacías.
- **Flujo**:
  1. Lanza `detect` y muestra el estado sin valores de secretos: Docker, contenedor, puerto y servicio que lo ocupa, `.env`, resultado de `GET /v1/auth`, workspace y última sincronización. Si falta `.env` o `ANYTHINGLLM_API_KEY`, guía a la persona para que genere la clave en la interfaz web de AnythingLLM y la escriba en `.env`; si el puerto 3001 está ocupado por un programa distinto o por un AnythingLLM ajeno, informa y deja que `apply` elija un puerto libre.
  2. Lanza `apply` y muestra el resultado: contenedor (`created`, `started` o `reused`), puerto y URL, si se escribió la línea `ANYTHINGLLM_URL`, workspace (`created` o `reused`), autenticación y avisos. Si `apply` rechaza la clave, pide regenerarla en AnythingLLM, actualizarla en `.env` y repetir `apply`; no pidas el valor.
  3. El modelo se configura una vez en la interfaz web de AnythingLLM (`http://127.0.0.1:<puerto>`) y se comparte entre los workspaces; después vuelve a lanzar `apply` si hace falta crear o reutilizar el workspace. El proveedor puede ser Anthropic, OpenAI, Groq, OpenRouter, opencode Zen con endpoint compatible, Ollama por API u Ollama local; en Linux Ollama se alcanza como `http://host.docker.internal:11434`. Los embeddings usan el motor local incluido en AnythingLLM. No recomiendes usar el plan Go de opencode desde el chat.
- **Cuándo repetirla**: `apply` es idempotente; repetirlo reutiliza el contenedor y el workspace y no duplica nada. `detect` no escribe ficheros.
- **Procesamiento de respuestas**: El script escribe JSON por stdout, con las claves en inglés y los textos para la persona en español. Si el código de salida no es 0, lee el error y comunícalo; nunca contiene la clave. No guardes la clave en el chat ni en ficheros del proyecto.
