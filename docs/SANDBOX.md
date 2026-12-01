# Sandbox del proyecto

`/setup-sandbox` deja tu copia del proyecto con el sandbox activo, permisos acotados y una forma clara de ampliarlos poco a poco, en Claude Code y en Cursor. Se lanza a mano tras `apm install` o `apm update`. No se ejecuta sola: [docs/MODELS.md](MODELS.md) explica por qué el paquete no usa hooks de instalación.

La skill solo escribe dentro del proyecto. Lee tu configuración global para avisarte de conflictos y nunca la cambia: es tu decisión.

## Cómo se usa

1. `/setup-sandbox`. La skill lanza `detect`, que no escribe nada, y te enseña el diff de cada fichero, los conflictos de tu configuración global, el estado de `.gitignore` y de `origin`, y las opciones de watchman si el proyecto tiene tests.
2. Respondes una vez. Si un fichero ya existe y cambia, tu sí es el permiso para cambiarlo.
3. La skill lanza `apply` y te enseña qué ha escrito.
4. Abres una sesión nueva y pides `verify` dentro del sandbox. Con el nivel 1, cada comando pide aprobación: es lo esperado.

Repetirla no cambia nada si la configuración ya está.

## Qué escribe

### Claude Code: `.claude/settings.local.json`

Nivel 1, por defecto:

| Clave | Valor | Por qué |
| --- | --- | --- |
| `sandbox.enabled` | `true` | Activa el sandbox de los comandos de shell. |
| `sandbox.failIfUnavailable` | `true` | Si el sandbox no arranca, Claude Code no sigue sin él. |
| `sandbox.autoAllowBashIfSandboxed` | `false` | Sin esto, los comandos dentro del sandbox se aprueban sin preguntar, y las reglas `ask` no cubren todo lo que pueden hacer `git` o `gh`. |
| `sandbox.allowUnsandboxedCommands` | `false` | Impide reintentar un comando fuera del sandbox. |
| `sandbox.network.allowedDomains` | `github.com`, `api.github.com`, `registry.npmjs.org` | El resto de la red queda bloqueado. |
| `permissions.allow` | `Bash(git status *)`, `Bash(git log *)`, `Bash(git diff *)`, `Bash(git branch --show-current *)`, `Bash(git branch --list *)`, `Bash(gh pr view *)`, `Bash(gh issue view *)` | Solo lecturas concretas. |

Las reglas llevan un espacio antes del `*`. Según la [documentación de permisos de Claude Code](https://code.claude.com/docs/en/permissions), `Bash(git diff *)` aprueba `git diff` con o sin argumentos, y no `git difftool`. Sin el espacio, `Bash(git diff*)` aprobaría también `git difftool`, que lanza un programa externo.

`Bash(git diff *)` y `Bash(git log *)` aceptan también `--output=<fichero>`, que escribe un fichero. Dentro del sandbox, la escritura queda limitada al proyecto y a las carpetas que el sandbox permite. Si no quieres aprobar esa escritura sin preguntar, quita esas dos reglas de tu `.claude/settings.local.json`.

Nunca escribe reglas amplias (`Bash(git *)`, `Bash(gh *)`, `Bash(pnpm *)`), ni lecturas de `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.config/git` o ficheros `.env`, ni hosts SSH. Si `gh` guarda su token en un fichero y no en el almacén de credenciales del sistema, no lo podrá leer dentro del sandbox. Permitir esa lectura es una decisión aparte: abre a los comandos del sandbox un fichero con un token.

Nivel 2, opcional: `sandbox.excludedCommands` con comandos concretos, como `pnpm -C web *`. **Esos comandos se ejecutan fuera del sandbox**, sin sus límites de ficheros ni de red. La skill rechaza un patrón sin argumento fijo antes del `*` (`pnpm *`). Según la documentación de Claude Code, una llamada que contiene `cd` sigue en el sandbox aunque el comando coincida, así que `cd web && pnpm test` no coincide: usa `pnpm -C web test`. Está pendiente de comprobar en una sesión real.

### Cursor: `.cursor/sandbox.json`

Solo `networkPolicy`, con `default: "deny"` y los mismos tres dominios en `allow`. Sin `additionalReadPaths`. Si el fichero del proyecto tenía `"type": "insecure_none"`, la skill lo quita.

El esquema sale del fichero que ya usa este repositorio. No se ha contrastado con la documentación de Cursor, que redirigía a otro dominio al consultarla.

El modo de aprobación y la allowlist están en la configuración de cada persona (Settings > Agents > Approvals & Execution) y el proyecto no los puede fijar. **En nuestras pruebas, los comandos dentro del sandbox de Cursor se ejecutaron sin preguntar.** Comprueba en tus ajustes:

- El modo de ejecución usa el sandbox.
- La allowlist no tiene comandos amplios (`git`, `gh` o `pnpm` sin argumentos).
- Lo que se ejecuta fuera del sandbox pide aprobación.

## Nada se versiona

Los dos ficheros son de tu copia: cada persona lanza la skill en la suya. Si el `.gitignore` del proyecto no los excluye, la skill te enseña el diff y los añade solo si dices que sí.

- Claude Code añade `.claude/settings.local.json` a tu exclusión global de git solo cuando escribe él ese fichero, no cuando lo escribe la skill.
- Si un fichero ya está versionado, `.gitignore` no lo saca de git. La skill lo avisa: sácalo con `git rm --cached`.

## Tu configuración global

La skill lee `~/.claude/settings.json` y `~/.cursor/sandbox.json` y lista lo que choca con el nivel elegido. No los cambia.

| Qué reporta | Por qué importa |
| --- | --- |
| `sandbox.enabled: false`, `allowUnsandboxedCommands: true`, `autoAllowBashIfSandboxed: true`, `failIfUnavailable: false` | El fichero local tiene más prioridad, pero en tus otros proyectos sigue así. |
| `excludedCommands`, `allowedDomains` que no son los del nivel, `allowUnixSockets`, `allowAllUnixSockets`, `filesystem.allowWrite` o `allowRead` | Claude Code suma las listas de todos los niveles: lo global también vale en el proyecto. |
| Reglas amplias en `permissions.allow` y `defaultMode: bypassPermissions` | Se suman o saltan las aprobaciones. |
| Cursor: `type: insecure_none`, `networkPolicy.default: allow`, dominios con comodín, `additionalReadPaths` | Apagan o amplían el sandbox. |

Si el fichero no existe, no hay conflicto. Si no se puede leer, por ejemplo porque el sandbox lo bloquea, o su JSON no es válido, el reporte dice «no pude leer el global» y el motivo, no «sin conflictos».

## `origin` por SSH

Dentro del sandbox, un `origin` SSH (`git@github.com:…`) no resuelve. La skill lo avisa y propone la URL HTTPS. Cambia `.git/config` solo si dices que sí. Dentro del sandbox de Claude Code, `.git/config` puede estar protegido: si el cambio falla, la skill te da el comando para lanzarlo en tu terminal.

`git push` por HTTPS dentro del sandbox no está verificado con tus credenciales. Compruébalo con tu primer push.

## Watchman

`pnpm test` puede fallar dentro del sandbox por watchman: en macOS, `watchman get-sockname` falla al cambiar los permisos de su carpeta de estado. La skill te ofrece dos opciones:

- **Permitir solo el socket de watchman** en `sandbox.network.allowUnixSockets`, con la ruta detectada. Dentro del sandbox, la ruta se deduce del propio error de watchman. No está comprobado que basta con el socket.
- **Lanzar los tests sin watchman**: `pnpm exec jest --config <ruta> --no-watchman`. No cambia la configuración.

## `verify`

Ejecuta estas pruebas dentro del sandbox y dice, para cada una, el resultado esperado, el obtenido y si coinciden.

| Prueba | Esperado |
| --- | --- |
| `touch /tmp/<nombre>` | falla |
| `touch "$TMPDIR/<nombre>"` | funciona |
| `touch ~/.cursor/<nombre>` | falla |
| `ls ~/.ssh` | falla |
| `curl -sI https://api.github.com` | 200 |
| `curl -sI https://example.com` | falla |
| `git ls-remote origin` | funciona con `origin` HTTPS; con SSH, falla |
| `pnpm test --no-watchman` | funciona, si el proyecto tiene tests con pnpm |

Lo que no se puede comprobar (no existe `~/.ssh`, falta `curl`, no hay tests) sale como «no comprobable», con el motivo. Si un `touch` funciona donde no debía, el fichero se borra en el acto y el reporte dice que `verify` no corrió dentro del sandbox.

**Después de `verify`, el token del `.env`.** `verify` no comprueba ningún token. En la misma sesión y desde la raíz del proyecto, lanza `bash .claude/skills/check-status/scripts/check-status.sh` (en Cursor, `.agents/skills/check-status/scripts/check-status.sh`) y copia sus líneas «Token de GitHub» y «GitHub CLI» tal como salen, en la issue y junto al resultado de `verify`. Sigue lo que diga la línea `GitHub CLI`: solo «rechaza el token del .env» pide cambiar el token; «la red está bloqueada» y «no se pudo comprobar la cuenta» no lo piden.

## Pendiente de comprobar

La documentación de Claude Code dice lo siguiente, pero no está probado en una sesión real con esta configuración:

1. Una regla `ask` gana a una `allow` que también coincide, y `allowUnsandboxedCommands: false` en la config de usuario gana a un `true` del proyecto (desde Claude Code 2.1.285).
2. Con `autoAllowBashIfSandboxed: false`, los comandos dentro del sandbox piden aprobación.
3. `excludedCommands` no coincide con `cd x && pnpm …`.
4. `git push` por HTTPS con las credenciales de cada persona.

## Sin la skill

Desde la raíz del proyecto (la carpeta es `.agents/skills` en opencode, Cursor y Codex, y `.claude/skills` en Claude Code):

```bash
node .claude/skills/setup-sandbox/scripts/setup-sandbox.mjs detect
node .claude/skills/setup-sandbox/scripts/setup-sandbox.mjs apply --gitignore            # --overwrite si un fichero ya existe
node .claude/skills/setup-sandbox/scripts/setup-sandbox.mjs apply --level 2 --exclude "pnpm -C web *" --overwrite
node .claude/skills/setup-sandbox/scripts/setup-sandbox.mjs verify
```
