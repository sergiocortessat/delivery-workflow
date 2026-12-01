---
name: setup-sandbox
description: "Deja el proyecto con el sandbox activo y permisos acotados en Claude Code y Cursor: escribe .claude/settings.local.json y .cursor/sandbox.json, enseña el diff antes, no versiona nada, avisa de los conflictos de la config global sin tocarla y comprueba el resultado con verify. apply lo lanza la persona en su terminal. Úsala tras apm install o apm update."
---

### Herramienta: SETUP_SANDBOX

- **Descripción**: Úsala para dejar el proyecto con el sandbox activo y permisos acotados. Escribe solo dentro del proyecto: `.claude/settings.local.json` (Claude Code), `.cursor/sandbox.json` (Cursor) y, con permiso, `.gitignore` y la URL de `origin`. Los ficheros globales (`~/.claude/settings.json`, `~/.cursor/sandbox.json`) solo se leen, para avisar de conflictos.
- **Quién ejecuta cada orden**: tú lanzas `detect`, `verify` y el paso de `check-status`. **Nunca lances `apply`**: lo ejecuta la persona en su terminal, fuera de una sesión de Claude Code con sandbox. Dentro de esa sesión, el sandbox protege `.claude/settings.local.json` y `apply` falla.
- **Comando de Terminal**: `node "<carpeta de esta skill>/scripts/setup-sandbox.mjs" ORDEN [OPCIONES]`, desde la raíz del repositorio.

La carpeta de esta skill es la que contiene este `SKILL.md`: en opencode, Cursor y Codex, `.agents/skills/setup-sandbox`; en Claude Code, `${CLAUDE_SKILL_DIR}`. La skill configura Claude Code y Cursor; opencode y Codex quedan fuera.

#### Especificación de Argumentos

1. **Orden** _(Obligatorio)_:
   - `detect`: no escribe nada. Devuelve, por fichero, `result` (`nuevo`, `cambiado` o `igual`) y el `diff`; `applyCommand`, el comando exacto de `apply` para la terminal, con las opciones que recibió; el estado de `.gitignore`, de `origin`, de los globales, de watchman y de los tests. Acepta las mismas opciones que `apply` (`--gitignore`, `--origin-https`, `--watchman`, `--target`), para enseñar el diff exacto y dar su comando. Nunca escribe credenciales de `origin`: las quita de la URL.
   - `apply`: escribe los ficheros. Lo lanza la persona en su terminal, no tú. Fusiona con lo que ya hay: conserva las demás claves y las entradas de las listas. Escribe todos los ficheros o ninguno. Repetirlo da `igual`.
   - `verify`: ejecuta las pruebas del sandbox y devuelve, por prueba, `expected`, `result` y `ok` (`true`, `false` o `null` si no se puede comprobar).
2. **`--overwrite`** _(Opcional)_: permite cambiar un fichero que ya existe y cambiaría. Sin ella, en ese caso `apply` sale con 4 y no escribe nada. Un fichero que da `igual` no la necesita.
3. **`--gitignore`** _(Opcional)_: añade a `.gitignore` los ficheros que su `.gitignore` no excluye.
4. **`--origin-https`** _(Opcional)_: cambia `origin` de SSH a la URL HTTPS que propone `detect`.
5. **`--watchman socket|doc`** _(Opcional)_: `socket` añade solo el socket detectado a `sandbox.network.allowUnixSockets`; `doc` no cambia la config y devuelve el comando de tests sin watchman.
6. **`--socket RUTA`** _(Opcional, solo con `--watchman socket`)_: la ruta absoluta del socket. `detect` la pone en `applyCommand` con la ruta que enseñó, para que `apply` escriba esa y no la vuelva a calcular en la terminal. La salida de `apply` dice qué socket escribió (`socket`).
7. **`--target claude|cursor`** _(Opcional)_: una sola herramienta. Por defecto, las que tengan carpeta de agentes.
8. **`--skip-tests`** _(Opcional, solo `verify`)_: no lanza `pnpm test`.

#### Qué escribe

- **Claude Code** (`.claude/settings.local.json`): `sandbox.enabled: true`, `sandbox.failIfUnavailable: true`, `sandbox.autoAllowBashIfSandboxed: false`, `sandbox.allowUnsandboxedCommands: false`, `sandbox.network.allowedDomains` con `github.com`, `api.github.com` y `registry.npmjs.org`, y `permissions.allow` con `Bash(git status *)`, `Bash(git log *)`, `Bash(git diff *)`, `Bash(git branch --show-current *)`, `Bash(git branch --list *)`, `Bash(gh pr view *)` y `Bash(gh issue view *)`, y `permissions.ask` con `Bash(git push *)`, `Bash(git reset*)`, `Bash(git clean*)`, `Bash(git config*)`, `Bash(git remote*)` y `Bash(git -C *)`: esas acciones piden aprobación aunque otra regla las permita.
- **Cursor** (`.cursor/sandbox.json`): solo `networkPolicy`, con `default: "deny"` y los mismos dominios.
- **Nunca**: `"type": "insecure_none"`, `networkPolicy.default: "allow"`, comandos que se ejecuten fuera del sandbox, reglas amplias en `permissions.allow`, lecturas de `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.config/git` o `.env`, ni hosts SSH.

#### Reglas de Invocación Críticas

- **Tú hablas, el script no**: El script nunca pregunta. Las preguntas las haces tú y le pasas las respuestas con las opciones.
- **Flujo**:
  1. Lanza `detect`. Si falla porque no hay carpeta de agentes, dile a la persona que ejecute `apm install`.
  2. Enseña el `diff` de cada fichero con `result` distinto de `igual`, y las `notes` de cada fichero: lo que ya tenía su fichero local y abre el sandbox o salta aprobaciones (reglas amplias, comandos fuera del sandbox, `bypassPermissions`, todos los sockets, rutas de escritura o lectura extra), y el aviso de Cursor. Di que los ficheros no se versionan: son de su copia.
  3. Enseña los globales. Por cada uno, su `summary` y sus `conflicts` con el motivo. Si `state` es `ilegible`, di «no pude leer el global» y el motivo, nunca «sin conflictos». Di que la skill no los cambia: es decisión de la persona.
  4. Si `gitignore.missing` no está vacío, enseña `gitignore.diff` y pregunta si se añade (`--gitignore`). Repite sus `notes`: un fichero ya versionado no sale de git con `.gitignore`.
  5. Si `origin.ssh` es `true`, avisa de que dentro del sandbox no resuelve y ofrece la URL de `origin.https`. Pasa `--origin-https` solo si la persona dice que sí.
  6. Si el proyecto tiene tests (`tests.hasTests`), avisa de que `pnpm test` puede fallar dentro del sandbox por el socket de watchman y ofrece dos opciones para que elija: permitir solo el socket detectado (`--watchman socket`, si `watchman.socket` tiene valor; si `watchman.deduced` es `true`, di que la ruta se dedujo del error de watchman), o documentar `tests.docCommand` (`--watchman doc`).
  7. Pregunta **una vez** si aplica. Si algún fichero existe y cambia, la respuesta afirmativa es el permiso para `--overwrite`.
  8. Lanza `detect` otra vez con las opciones que la persona aceptó (`--gitignore`, `--origin-https`, `--watchman`). Si algún `diff` cambia respecto al que enseñaste (por ejemplo, el socket de watchman), enséñalo y confirma.
  9. **No lances `apply`.** Da a la persona el `applyCommand` de ese último `detect`, tal cual: ya lleva todas las opciones. Pídele que lo lance desde la raíz del proyecto, fuera de la sesión de Claude Code, y que te pegue su salida. Con esa salida, muestra una tabla con fichero y `result`, el resultado de `.gitignore` y de `origin`, y las `notes`. Si `origin.result` es `fallido`, dale `origin.command`.
  10. Pide a la persona que abra una sesión nueva, para que cargue la config, y lanza `verify` dentro del sandbox, sin permisos extra. Con `autoAllowBashIfSandboxed: false`, cada comando pide aprobación: es lo esperado.
  11. Después de `verify`, el paso del token: `verify` no comprueba ningún token. En la misma sesión y desde la raíz del proyecto, lanza `bash .claude/skills/check-status/scripts/check-status.sh` (en Cursor, `.agents/skills/check-status/scripts/check-status.sh`) y copia sus líneas «Token de GitHub» y «GitHub CLI» tal como salen, en la issue y junto al resultado de `verify`. Sigue lo que diga la línea `GitHub CLI`: solo «rechaza el token del .env» pide cambiar el token; «la red está bloqueada» y «no se pudo comprobar la cuenta» no lo piden.
- **Cursor**: No se ha probado con esta configuración. El proyecto no fija el modo de aprobación. Di siempre que, en pruebas anteriores, los comandos dentro del sandbox de Cursor se ejecutaron sin preguntar y que el proyecto no lo puede cambiar. Enseña esta lista de comprobación para Settings > Agents > Approvals & Execution:
  - El modo de ejecución usa el sandbox.
  - La allowlist no tiene comandos amplios (`git`, `gh`, `pnpm` sin argumentos).
  - Lo que esté fuera del sandbox pide aprobación.
- **`verify`**: Lánzalo dentro del sandbox, sin pedir permisos extra ni salir de él. Enseña cada prueba con su esperado y su resultado. Una prueba con `ok: false` es un fallo: dilo. Si `ok` es `null`, di que no se pudo comprobar y por qué. Si las `notes` dicen que verify no corrió dentro del sandbox, dilo antes que nada.
- **Pendiente**: `git push` por HTTPS dentro del sandbox no está verificado con las credenciales de la persona. Dilo en el reporte.
- **Secretos**: El script no lee `.env` ni imprime tokens; quita las credenciales de la URL de `origin`. Si una salida trae un secreto, no lo repitas.
- **Procesamiento de respuestas**: El script escribe JSON. Si el código de salida no es 0, lee el error y comunícalo: 1 es una ruta fuera del proyecto o un error no previsto (por ejemplo, sin permiso para leer un fichero del proyecto), 2 es un argumento mal escrito, 3 es un JSON inválido, una clave que no es lista ni objeto, `--watchman socket` sin socket detectado o falta la carpeta de agentes, 4 es un fichero existente que cambiaría sin `--overwrite`. En esos casos no se ha escrito nada. 5 es un fallo al escribir: el mensaje dice qué se escribió y qué no, y si el error es de permisos, que `apply` se lance en la terminal, fuera de la sesión de Claude Code.
