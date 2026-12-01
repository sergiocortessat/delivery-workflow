# Sandbox del proyecto

`/setup-sandbox` deja tu copia del proyecto con el sandbox activo y permisos acotados, en Claude Code y en Cursor. Se lanza a mano tras `apm install` o `apm update`. No se ejecuta sola, a propósito: cambia la configuración de seguridad de tu copia y cada persona decide cuándo aplicarla.

La skill solo escribe dentro del proyecto. Lee tu configuración global para avisarte de conflictos y nunca la cambia: es tu decisión.

## Cómo se usa

1. `/setup-sandbox`. La skill lanza `detect`, que no escribe nada, y te enseña el diff de cada fichero, los conflictos de tu configuración global, el estado de `.gitignore` y de `origin`, y las opciones de watchman si el proyecto tiene tests.
2. Respondes una vez. Si un fichero ya existe y cambia, tu sí es el permiso para cambiarlo.
3. La skill te da el comando de `apply`. **Lo lanzas tú en tu terminal, fuera de la sesión de Claude Code.** Dentro de una sesión con sandbox, `.claude/settings.local.json` está protegido y `apply` falla con un mensaje que lo dice. `apply` escribe todos los ficheros o ninguno: si uno falla, el otro queda como estaba y el mensaje dice qué se escribió y qué no.
4. Abres una sesión nueva, para que cargue la config, y la skill lanza `verify` y después `check-status`. Con esta configuración, cada comando pide aprobación: es lo esperado.

Repetirla no cambia nada si la configuración ya está.

## Qué escribe

### Claude Code: `.claude/settings.local.json`

| Clave | Valor | Por qué |
| --- | --- | --- |
| `sandbox.enabled` | `true` | Activa el sandbox de los comandos de shell. |
| `sandbox.failIfUnavailable` | `true` | Si el sandbox no arranca, Claude Code no sigue sin él. |
| `sandbox.autoAllowBashIfSandboxed` | `false` | Sin esto, los comandos dentro del sandbox se aprueban sin preguntar, y las reglas `ask` no cubren todo lo que pueden hacer `git` o `gh`. |
| `sandbox.allowUnsandboxedCommands` | `false` | Impide reintentar un comando fuera del sandbox. |
| `sandbox.network.allowedDomains` | `github.com`, `api.github.com`, `registry.npmjs.org` | El resto de la red queda bloqueado. |
| `permissions.allow` | `Bash(git status *)`, `Bash(git log *)`, `Bash(git diff *)`, `Bash(git branch --show-current *)`, `Bash(git branch --list *)`, `Bash(gh pr view *)`, `Bash(gh issue view *)` | Solo lecturas concretas. |
| `permissions.ask` | `Bash(git push *)`, `Bash(git reset*)`, `Bash(git clean*)`, `Bash(git config*)`, `Bash(git remote*)`, `Bash(git -C *)` | Acciones de git que cambian el repositorio, su configuración o el remoto. Piden aprobación aunque otra regla las permita. |

Las reglas de `permissions.allow` llevan un espacio antes del `*`. Según la [documentación de permisos de Claude Code](https://code.claude.com/docs/en/permissions), `Bash(git diff *)` aprueba `git diff` con o sin argumentos, y no `git difftool`. Sin el espacio, `Bash(git diff*)` aprobaría también `git difftool`, que lanza un programa externo.

`Bash(git diff *)` y `Bash(git log *)` aceptan también `--output=<fichero>`, que escribe un fichero. Dentro del sandbox, la escritura queda limitada al proyecto y a las carpetas que el sandbox permite. Si no quieres aprobar esa escritura sin preguntar, quita esas dos reglas de tu `.claude/settings.local.json`.

Nunca escribe reglas amplias (`Bash(git *)`, `Bash(gh *)`, `Bash(pnpm *)`), ni lecturas de `~/.ssh`, `~/.aws`, `~/.gnupg`, `~/.config/gh`, `~/.config/git` o ficheros `.env`, ni hosts SSH. Si `gh` guarda su token en un fichero y no en el almacén de credenciales del sistema, no lo podrá leer dentro del sandbox. Permitir esa lectura es una decisión aparte: abre a los comandos del sandbox un fichero con un token.

La skill no saca ningún comando del sandbox: un comando excluido del sandbox se ejecuta fuera de él por completo, sin sus límites de ficheros ni de red. En una prueba, un script de `pnpm` excluido así listó `~/.ssh`.

### Cursor: `.cursor/sandbox.json`

Solo `networkPolicy`, con `default: "deny"` y los mismos tres dominios en `allow`. Sin `additionalReadPaths`. Si el fichero del proyecto tenía `"type": "insecure_none"`, la skill lo quita.

**Cursor no se ha probado con esta configuración.**

- El formato del fichero (`networkPolicy` con `default` y `allow`) coincide con la [referencia del sandbox de Cursor](https://cursor.com/docs/reference/sandbox).
- El modo de red por defecto de Cursor es «sandbox.json + Defaults»: a los dominios del fichero añade los dominios por defecto de Cursor.
- Las aprobaciones y la allowlist no van en el fichero: se configuran en Settings > Agents > Approvals & Execution de cada persona, y el proyecto no las puede fijar. **En pruebas anteriores, los comandos dentro del sandbox de Cursor se ejecutaron sin preguntar.**

Comprueba en tus ajustes:

- El modo de ejecución usa el sandbox.
- La allowlist no tiene comandos amplios (`git`, `gh` o `pnpm` sin argumentos).
- Lo que se ejecuta fuera del sandbox pide aprobación.

## Nada se versiona

Los dos ficheros son de tu copia: cada persona lanza la skill en la suya. Si el `.gitignore` del proyecto no los excluye, la skill te enseña el diff y los añade solo si dices que sí.

- Claude Code añade `.claude/settings.local.json` a tu exclusión global de git solo cuando escribe él ese fichero, no cuando lo escribe la skill.
- Si un fichero ya está versionado, `.gitignore` no lo saca de git. La skill lo avisa: sácalo con `git rm --cached`.

## Tu configuración global

La skill lee siempre `~/.claude/settings.json` y `~/.cursor/sandbox.json`, aunque el proyecto tenga una sola de las dos herramientas, y lista lo que choca con lo que escribe. No los cambia. De tu fichero local del proyecto avisa de lo mismo antes de aplicar.

| Qué reporta | Por qué importa |
| --- | --- |
| `sandbox.enabled: false`, `allowUnsandboxedCommands: true`, `autoAllowBashIfSandboxed: true`, `failIfUnavailable: false` | El fichero local tiene más prioridad, pero en tus otros proyectos sigue así. |
| Comandos excluidos del sandbox, `allowedDomains` distintos de los de la skill, `allowUnixSockets`, `allowAllUnixSockets`, `filesystem.allowWrite` o `allowRead` | Claude Code suma las listas de todos los niveles: lo global también vale en el proyecto. |
| `sandbox.filesystem.disabled: true` | Apaga el aislamiento de ficheros. Solo se respeta desde la config de usuario: el proyecto no lo puede cambiar. |
| Reglas amplias en `permissions.allow` y `defaultMode: bypassPermissions` | Se suman o saltan las aprobaciones. |
| Cursor: `type: insecure_none`, `networkPolicy.default: allow`, dominios con comodín, `additionalReadPaths` | Apagan o amplían el sandbox. |

Si el fichero no existe, no hay conflicto. Si no se puede leer, por ejemplo porque el sandbox lo bloquea, o su JSON no es válido, el reporte dice «no pude leer el global» y el motivo, no «sin conflictos».

## `origin` por SSH

Dentro del sandbox, un `origin` SSH (`git@github.com:…`) no resuelve. La skill lo avisa y propone la URL HTTPS. Cambia `.git/config` solo si dices que sí. **Límite conocido:** en un worktree de git, ese cambio se escribe en el `.git/config` común del repositorio principal, fuera de la carpeta del worktree. Dentro del sandbox de Claude Code, `.git/config` puede estar protegido: si el cambio falla, la skill te da el comando para lanzarlo en tu terminal.

`git push` por HTTPS dentro del sandbox no está verificado con tus credenciales. Compruébalo con tu primer push.

## Watchman

`pnpm test` puede fallar dentro del sandbox por watchman: en macOS, `watchman get-sockname` falla al cambiar los permisos de su carpeta de estado. La skill te ofrece dos opciones:

- **Permitir solo el socket de watchman** en `sandbox.network.allowUnixSockets`, con la ruta detectada. Dentro del sandbox, la ruta se deduce del propio error de watchman. El comando de `apply` lleva esa misma ruta (`--socket`), así que en tu terminal se escribe la que viste en el diff, y la salida de `apply` la repite. No está comprobado que basta con el socket.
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

## Probado y pendiente

Probado en Claude Code con esta configuración:

- Con `autoAllowBashIfSandboxed: false`, `node --version` pidió aprobación en modo manual.
- Las reglas de `permissions.ask` pidieron aprobación en modo manual y en modo auto: `git push --help` la pidió en los dos.

Pendiente de comprobar:

1. Que una regla `ask` gana a una `allow` que también coincide, y que `allowUnsandboxedCommands: false` en la config de usuario gana a un `true` del proyecto. Lo dice la [documentación de Claude Code](https://code.claude.com/docs/en/sandboxing).
2. Que `allowUnsandboxedCommands: false` impide el reintento fuera del sandbox. `touch /tmp/<nombre>` falló sin ofrecer reintento, pero la herramienta de la prueba ya tenía el reintento desactivado: no es concluyente.
3. `git push` por HTTPS con las credenciales de cada persona.
4. Cursor, con esta configuración.

## Sin la skill

Desde la raíz del proyecto (la carpeta es `.agents/skills` en opencode, Cursor y Codex, y `.claude/skills` en Claude Code):

```bash
node .claude/skills/setup-sandbox/scripts/setup-sandbox.mjs detect
node .claude/skills/setup-sandbox/scripts/setup-sandbox.mjs apply --gitignore   # en tu terminal; --overwrite si un fichero ya existe y cambia
node .claude/skills/setup-sandbox/scripts/setup-sandbox.mjs verify              # en una sesión nueva, dentro del sandbox
```
