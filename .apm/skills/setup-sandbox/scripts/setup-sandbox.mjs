#!/usr/bin/env node
// Deja el proyecto con el sandbox activo y permisos acotados en Claude Code y Cursor.
// Solo escribe dentro del proyecto. Los ficheros globales solo se leen, para avisar de conflictos.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export class SetupSandboxError extends Error {
  constructor(message, code = 1) {
    super(message);
    this.code = code;
  }
}

export const DOMAINS = ["github.com", "api.github.com", "registry.npmjs.org"];
// Solo lecturas concretas. Con espacio antes del *, `git diff *` no aprueba `git difftool`.
export const ALLOW_RULES = [
  "Bash(git status *)",
  "Bash(git log *)",
  "Bash(git diff *)",
  "Bash(git branch --show-current *)",
  "Bash(git branch --list *)",
  "Bash(gh pr view *)",
  "Bash(gh issue view *)",
];
// Acciones de git que cambian el repositorio o su configuración: piden aprobación aunque otra regla las permita.
export const ASK_RULES = [
  "Bash(git push *)",
  "Bash(git reset*)",
  "Bash(git clean*)",
  "Bash(git config*)",
  "Bash(git remote*)",
  "Bash(git -C *)",
];

// file: el fichero del proyecto que escribe la skill. global: el de la carpeta personal, que solo se lee.
export const TOOLS = {
  claude: { name: "Claude Code", file: ".claude/settings.local.json", global: ".claude/settings.json", marks: [".claude/agents", ".claude/skills"] },
  cursor: { name: "Cursor", file: ".cursor/sandbox.json", global: ".cursor/sandbox.json", marks: [".cursor/agents"] },
};

export const CURSOR_NOTE =
  "En pruebas anteriores, los comandos dentro del sandbox de Cursor se ejecutaron sin preguntar. El proyecto no lo puede cambiar: el modo de aprobación y la allowlist están en Settings > Agents > Approvals & Execution de cada persona.";
export const PUSH_NOTE = "git push por HTTPS dentro del sandbox no está verificado con tus credenciales: compruébalo con tu primer push.";

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const toText = (data) => `${JSON.stringify(data, null, 2)}\n`;

// --- Reglas y patrones ---

// Los tokens fijos de un patrón, sin el comodín final (`*`, ` *` o `:*`).
function fixedTokens(pattern) {
  const body = pattern.trim().replace(/(:\*|\s*\*)$/, "").trim();
  return body ? body.split(/\s+/) : [];
}

// Una regla Bash es amplia si no fija nada después del nombre del comando: `Bash`, `Bash(*)`, `Bash(git *)`.
export function isBroadRule(rule) {
  if (typeof rule !== "string") return false;
  const m = rule.trim().match(/^Bash(?:\((.*)\))?$/s);
  if (!m) return false;
  if (m[1] === undefined) return true;
  const tokens = fixedTokens(m[1]);
  return tokens.length <= 1 || tokens.some((t) => t.includes("*"));
}

// --- Configuración que escribe la skill ---

export function claudeLevel({ socket = null } = {}) {
  const sandbox = {
    enabled: true,
    failIfUnavailable: true,
    autoAllowBashIfSandboxed: false,
    allowUnsandboxedCommands: false,
    network: { allowedDomains: [...DOMAINS], ...(socket ? { allowUnixSockets: [socket] } : {}) },
  };
  return { sandbox, permissions: { allow: [...ALLOW_RULES], ask: [...ASK_RULES] } };
}

export function cursorPolicy() {
  return { networkPolicy: { default: "deny", allow: [...DOMAINS] } };
}

// Fusiona `wanted` en `existing`: las listas suman sin repetir, los objetos se recorren y los valores se fijan.
export function mergeInto(existing, wanted, path = "") {
  const out = { ...existing };
  for (const [key, value] of Object.entries(wanted)) {
    const here = path ? `${path}.${key}` : key;
    const current = out[key];
    if (Array.isArray(value)) {
      if (current !== undefined && !Array.isArray(current)) throw new SetupSandboxError(`«${here}» no es una lista: no se toca.`, 3);
      const list = [...(current ?? [])];
      for (const item of value) if (!list.some((x) => sameJson(x, item))) list.push(item);
      out[key] = list;
    } else if (isObject(value)) {
      if (current !== undefined && !isObject(current)) throw new SetupSandboxError(`«${here}» no es un objeto: no se toca.`, 3);
      out[key] = mergeInto(current ?? {}, value, here);
    } else {
      out[key] = value;
    }
  }
  return out;
}

// Lo que se escribe en el fichero de Cursor. `type: insecure_none` apaga el sandbox: se quita.
export function mergeCursor(existing, wanted = cursorPolicy()) {
  const out = mergeInto(existing, wanted);
  const notes = [];
  if (out.type === "insecure_none") {
    delete out.type;
    notes.push("Se quita «type: insecure_none» del fichero del proyecto: apagaba el sandbox.");
  }
  return { data: out, notes };
}

export function mergeClaude(existing, wanted) {
  const data = mergeInto(existing, wanted);
  const notes = [];
  const broad = (data.permissions?.allow ?? []).filter(isBroadRule);
  if (broad.length) notes.push(`El fichero ya tenía reglas amplias en permissions.allow: ${broad.join(", ")}. La skill no las quita: decide si las conservas.`);
  const excluded = data.sandbox?.excludedCommands ?? [];
  if (excluded.length) notes.push(`sandbox.excludedCommands ya tenía ${excluded.join(", ")}. Esos comandos se ejecutan fuera del sandbox completo; la skill no los quita.`);
  // Lo mismo que se avisa en el global (claudeConflicts), si ya estaba en el fichero local.
  if (data.permissions?.defaultMode === "bypassPermissions") notes.push("permissions.defaultMode ya era bypassPermissions: salta todas las aprobaciones. La skill no lo cambia.");
  if (data.sandbox?.network?.allowAllUnixSockets === true) notes.push("sandbox.network.allowAllUnixSockets ya era true: abre todos los sockets Unix. La skill no lo cambia.");
  for (const key of ["allowWrite", "allowRead"]) {
    const paths = data.sandbox?.filesystem?.[key];
    if (Array.isArray(paths) && paths.length) notes.push(`sandbox.filesystem.${key} ya tenía ${paths.join(", ")}: esas rutas quedan abiertas. La skill no las quita.`);
  }
  return { data, notes };
}

// --- Globales: solo se leen ---

export function readGlobal(path) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return { state: "ausente" };
    return { state: "ilegible", reason: e.code ?? e.message };
  }
  if (text.trim() === "") return { state: "leido", data: {} };
  try {
    const data = JSON.parse(text);
    if (!isObject(data)) return { state: "ilegible", reason: "no es un objeto JSON" };
    return { state: "leido", data };
  } catch {
    return { state: "ilegible", reason: "JSON inválido" };
  }
}

export function claudeConflicts(g) {
  const out = [];
  const s = isObject(g.sandbox) ? g.sandbox : {};
  const add = (key, value, why) => out.push({ key, value, why });
  if (s.enabled === false) add("sandbox.enabled", false, "Desactiva el sandbox. El fichero local del proyecto tiene más prioridad, pero en otros proyectos sigue apagado.");
  if (s.allowUnsandboxedCommands === true) add("sandbox.allowUnsandboxedCommands", true, "Permite reintentar fuera del sandbox. El fichero local lo fija en false.");
  if (s.autoAllowBashIfSandboxed === true) add("sandbox.autoAllowBashIfSandboxed", true, "Aprueba sin preguntar los comandos dentro del sandbox. El fichero local lo fija en false.");
  if (s.failIfUnavailable === false) add("sandbox.failIfUnavailable", false, "Deja seguir sin sandbox si no arranca. El fichero local lo fija en true.");
  if (Array.isArray(s.excludedCommands) && s.excludedCommands.length) add("sandbox.excludedCommands", s.excludedCommands, "Las listas se suman: estos comandos salen del sandbox también en este proyecto.");
  const net = isObject(s.network) ? s.network : {};
  const extraDomains = (net.allowedDomains ?? []).filter((d) => !DOMAINS.includes(d));
  if (extraDomains.length) add("sandbox.network.allowedDomains", extraDomains, "Las listas se suman: estos dominios también quedan abiertos en este proyecto.");
  if (net.allowAllUnixSockets === true) add("sandbox.network.allowAllUnixSockets", true, "Abre todos los sockets Unix.");
  if (Array.isArray(net.allowUnixSockets) && net.allowUnixSockets.length) add("sandbox.network.allowUnixSockets", net.allowUnixSockets, "Las listas se suman: estos sockets también quedan abiertos.");
  const fsys = isObject(s.filesystem) ? s.filesystem : {};
  for (const key of ["allowWrite", "allowRead"]) {
    if (Array.isArray(fsys[key]) && fsys[key].length) add(`sandbox.filesystem.${key}`, fsys[key], "Las listas se suman: estas rutas también quedan abiertas.");
  }
  if (fsys.disabled === true) add("sandbox.filesystem.disabled", true, "Apaga el aislamiento de ficheros. Solo se respeta desde la config de usuario, así que el proyecto no lo puede cambiar.");
  const broad = (g.permissions?.allow ?? []).filter(isBroadRule);
  if (broad.length) add("permissions.allow", broad, "Las listas se suman: estas reglas amplias también valen en este proyecto.");
  if (g.permissions?.defaultMode === "bypassPermissions") add("permissions.defaultMode", "bypassPermissions", "Salta todas las aprobaciones.");
  return out;
}

export function cursorConflicts(g) {
  const out = [];
  const add = (key, value, why) => out.push({ key, value, why });
  if (g.type === "insecure_none") add("type", "insecure_none", "Apaga el sandbox de Cursor.");
  const np = isObject(g.networkPolicy) ? g.networkPolicy : {};
  if (np.default === "allow") add("networkPolicy.default", "allow", "Abre toda la red por defecto.");
  const wild = (np.allow ?? []).filter((d) => typeof d === "string" && d.includes("*"));
  if (wild.length) add("networkPolicy.allow", wild, "Dominios con comodín.");
  if (Array.isArray(g.additionalReadPaths) && g.additionalReadPaths.length) add("additionalReadPaths", g.additionalReadPaths, "Rutas de lectura extra. Revisa que no incluyan ~/.ssh, ~/.aws, ~/.gnupg ni ficheros .env.");
  return out;
}

// Se leen los dos globales siempre, aunque el proyecto solo tenga una herramienta (RF-07).
export const allGlobals = (home) => Object.keys(TOOLS).map((tool) => globalReport(home, tool));

export function globalReport(home, tool) {
  const t = TOOLS[tool];
  const file = `~/${t.global}`;
  const read = readGlobal(join(home, t.global));
  if (read.state === "ausente") return { tool, file, state: "ausente", conflicts: [], summary: "no existe: sin conflictos" };
  if (read.state === "ilegible") return { tool, file, state: "ilegible", reason: read.reason, conflicts: [], summary: `no pude leer el global (${read.reason})` };
  const conflicts = tool === "claude" ? claudeConflicts(read.data) : cursorConflicts(read.data);
  return { tool, file, state: "leido", conflicts, summary: conflicts.length ? `${conflicts.length} conflicto(s)` : "sin conflictos" };
}

// --- Diff línea a línea (ficheros pequeños: todo el fichero, con + y -) ---

export function lineDiff(before, after, label) {
  const a = before === null ? [] : before.replace(/\n$/, "").split("\n");
  const b = after === null ? [] : after.replace(/\n$/, "").split("\n");
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const lines = [`--- ${before === null ? "/dev/null" : `a/${label}`}`, `+++ b/${label}`];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) lines.push(`  ${a[i++]}`), j++;
    else if (j < m && (i === n || lcs[i][j + 1] > lcs[i + 1][j])) lines.push(`+ ${b[j++]}`);
    else lines.push(`- ${a[i++]}`);
  }
  return `${lines.join("\n")}\n`;
}

// --- Ficheros del proyecto ---

export function assertInside(root, path) {
  const rel = relative(root, path);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) throw new SetupSandboxError(`Ruta fuera del proyecto: ${path}. La skill solo escribe dentro del proyecto.`, 1);
}

const REAL_FS = { writeFileSync, renameSync, rmSync, mkdirSync };

export const OUTSIDE_SESSION = "Ejecuta apply en tu terminal, fuera de la sesión de Claude Code: dentro de su sandbox estos ficheros están protegidos.";

// Escribe todos los ficheros o ninguno. Cada uno se prepara en un temporal, que se borra siempre (finally).
// Si un rename falla, los ya escritos vuelven a su contenido anterior, y el error dice qué se escribió y qué no.
// writes: [{file, path, before (texto o null), after}].
export function writeAll(root, writes, fsOps = REAL_FS) {
  for (const w of writes) assertInside(root, w.path);
  const temps = [];
  const committed = [];
  try {
    for (const w of writes) {
      fsOps.mkdirSync(dirname(w.path), { recursive: true });
      const tmp = `${w.path}.${process.pid}.tmp`;
      temps.push(tmp);
      fsOps.writeFileSync(tmp, w.after);
    }
    for (const [i, w] of writes.entries()) {
      try {
        fsOps.renameSync(temps[i], w.path);
      } catch (e) {
        const restored = [];
        const notRestored = [];
        for (const c of committed.reverse()) {
          try {
            if (c.before === null) fsOps.rmSync(c.path, { force: true });
            else fsOps.writeFileSync(c.path, c.before);
            restored.push(c.file);
          } catch {
            notRestored.push(c.file);
          }
        }
        const written = notRestored;
        const untouched = writes.map((x) => x.file).filter((f) => !written.includes(f));
        const err = new SetupSandboxError(
          [
            `No se pudo escribir ${w.file} (${e.code ?? e.message}).`,
            written.length ? `Quedaron escritos y no se pudieron deshacer: ${written.join(", ")}.` : "No se ha escrito nada.",
            untouched.length ? `Sin cambios: ${untouched.join(", ")}.` : "",
            e.code === "EPERM" || e.code === "EACCES" ? OUTSIDE_SESSION : "",
          ].filter(Boolean).join(" "),
          5,
        );
        Object.assign(err, { failed: w.file, written, untouched, restored });
        throw err;
      }
      committed.push(w);
    }
  } catch (e) {
    if (e instanceof SetupSandboxError) throw e;
    const err = new SetupSandboxError(`No se pudo preparar la escritura (${e.code ?? e.message}). No se ha escrito nada.${e.code === "EPERM" || e.code === "EACCES" ? ` ${OUTSIDE_SESSION}` : ""}`, 5);
    Object.assign(err, { failed: null, written: [], untouched: writes.map((x) => x.file), restored: [] });
    throw err;
  } finally {
    for (const tmp of temps) {
      try {
        fsOps.rmSync(tmp, { force: true });
      } catch {
        /* el temporal ya no existe o no se puede borrar: no tapa el error original */
      }
    }
  }
  return writes.map((w) => w.file);
}

function readIfExists(path) {
  try {
    return readFileSync(path, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

function parseProjectJson(text, file) {
  if (text === null || text.trim() === "") return {};
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new SetupSandboxError(`${file} no es un JSON válido: no se toca. Arréglalo y repite.`, 3);
  }
  if (!isObject(data)) throw new SetupSandboxError(`${file} no es un objeto JSON: no se toca.`, 3);
  return data;
}

// Lo que haría apply con un fichero: {tool, file, exists, result, before, after, diff, notes}.
export function planFile(root, tool, opts) {
  const t = TOOLS[tool];
  const path = join(root, t.file);
  const before = readIfExists(path);
  const existing = parseProjectJson(before, t.file);
  const merged = tool === "claude" ? mergeClaude(existing, claudeLevel(opts)) : mergeCursor(existing);
  const exists = before !== null;
  const unchanged = exists && sameJson(existing, merged.data);
  const after = unchanged ? before : toText(merged.data);
  const notes = [...merged.notes];
  if (tool === "cursor") notes.push(CURSOR_NOTE);
  return {
    tool,
    name: t.name,
    file: t.file,
    path,
    before,
    exists,
    result: unchanged ? "igual" : exists ? "cambiado" : "nuevo",
    diff: unchanged ? "" : lineDiff(before, after, t.file),
    after,
    notes,
  };
}

// --- git ---

function git(root, args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", timeout: 20000 });
  return { status: r.status, stdout: (r.stdout ?? "").trim(), stderr: (r.stderr ?? "").trim(), error: r.error };
}

export const isGitRepo = (root) => git(root, ["rev-parse", "--is-inside-work-tree"]).stdout === "true";

// Si la ignora el .gitignore del proyecto (y no solo una regla global), y si ya está versionada.
export function ignoreState(root, file) {
  const tracked = git(root, ["ls-files", "--error-unmatch", "--", file]).status === 0;
  const r = git(root, ["check-ignore", "-v", "--no-index", "--", file]);
  if (r.status !== 0) return { file, ignored: false, byProject: false, tracked };
  const source = r.stdout.split(":")[0];
  const byProject = !isAbsolute(source) && !source.startsWith(".git/") && source.split("/").pop() === ".gitignore";
  return { file, ignored: true, byProject, source, tracked };
}

export const GITIGNORE_HEADER = "# setup-sandbox: configuración personal del sandbox, no se versiona";

export function gitignorePlan(root, files) {
  if (!isGitRepo(root)) return { git: false, files: [], missing: [], diff: "", notes: ["No es un repositorio git: no hay nada que ignorar."] };
  const states = files.map((f) => ignoreState(root, f));
  const missing = states.filter((s) => !s.byProject).map((s) => s.file);
  const notes = [];
  for (const s of states) {
    if (s.tracked) notes.push(`${s.file} ya está versionado: .gitignore no lo saca de git. Si no quieres compartirlo, «git rm --cached ${s.file}».`);
    if (s.ignored && !s.byProject) notes.push(`${s.file} lo ignora otra regla (${s.source}), no el .gitignore del proyecto.`);
  }
  const before = readIfExists(join(root, ".gitignore"));
  const after = missing.length ? appendGitignore(before, missing) : before;
  return { git: true, files: states, missing, diff: missing.length ? lineDiff(before, after, ".gitignore") : "", after, notes };
}

export function appendGitignore(text, files) {
  const base = text ?? "";
  const lines = base.split(/\r?\n/);
  const add = files.filter((f) => !lines.includes(f));
  if (!add.length) return base;
  const block = [...(lines.includes(GITIGNORE_HEADER) ? [] : [GITIGNORE_HEADER]), ...add].join("\n");
  if (base === "") return `${block}\n`;
  return `${base}${base.endsWith("\n") ? "" : "\n"}\n${block}\n`;
}

// Quita las credenciales de una URL con esquema: en http(s), todo el usuario (puede ser un token);
// en ssh://, solo la contraseña. La forma scp (`git@host:o/r`) no lleva contraseña y queda igual.
export function redactUrl(url) {
  if (!url) return url;
  return url.replace(/^([a-z][a-z0-9+.-]*:\/\/)([^@/]*)@/i, (_, scheme, userinfo) => {
    if (!/^ssh/i.test(scheme)) return scheme;
    const user = userinfo.split(":")[0];
    return user ? `${scheme}${user}@` : scheme;
  });
}

// Lo mismo dentro de un texto libre, como un error de git.
export const redactText = (text) => String(text ?? "").replace(/([a-z][a-z0-9+.-]*:\/\/)[^@\s/]*@/gi, "$1");

// `git@host:o/r.git` o `ssh://git@host/o/r.git` → https://host/o/r.git. La URL que devuelve nunca lleva credenciales.
export function parseOrigin(raw) {
  if (!raw) return { url: null, ssh: false, https: null };
  const url = redactUrl(raw);
  const scp = raw.match(/^(?:[^@/]+@)([^:/]+):(?!\/)(.+?)(?:\.git)?\/?$/);
  const ssh = raw.match(/^ssh:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/);
  const m = scp ?? ssh;
  if (!m) return { url, ssh: false, https: null };
  const host = m[1] === "ssh.github.com" || m[1] === "altssh.gitlab.com" ? m[1].replace(/^(ssh|altssh)\./, "") : m[1];
  return { url, ssh: true, https: `https://${host}/${m[2]}.git` };
}

export function originState(root) {
  const r = git(root, ["remote", "get-url", "origin"]);
  const o = parseOrigin(r.status === 0 ? r.stdout : null);
  const notes = [];
  if (o.ssh) notes.push(`origin es SSH (${o.url}): dentro del sandbox no resuelve. Propuesta: ${o.https}. Solo se cambia con permiso (--origin-https).`);
  return { ...o, notes };
}

// --- watchman y tests ---

function onPath(cmd, env) {
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (dir && existsSync(join(dir, cmd))) return join(dir, cmd);
  }
  return null;
}

export function watchmanState(env = process.env, run = spawnSync) {
  const path = onPath("watchman", env);
  if (!path) return { installed: false, path: null, socket: null };
  if (env.WATCHMAN_SOCK) return { installed: true, path, socket: env.WATCHMAN_SOCK };
  const r = run(path, ["get-sockname", "--no-spawn"], { encoding: "utf8", timeout: 5000 });
  try {
    const socket = JSON.parse(r.stdout).sockname ?? null;
    return { installed: true, path, socket, ...(socket ? {} : { reason: "watchman no dio el socket" }) };
  } catch {
    const message = (r.stderr || r.error?.message || "watchman no respondió").trim().split("\n")[0];
    const reason = message.replace(/^\S+: \[[^\]]*\] /, "");
    // Dentro del sandbox, watchman falla al cambiar los permisos de su carpeta de estado y la nombra en el error.
    const stateDir = reason.match(/\((\/[^,()]+-state)\b/)?.[1];
    const deduced = stateDir ? join(stateDir, "sock") : null;
    if (deduced && exists(deduced)) return { installed: true, path, socket: deduced, deduced: true, reason };
    return { installed: true, path, socket: null, reason };
  }
}

const JEST_CONFIGS = ["jest.config.js", "jest.config.ts", "jest.config.mjs", "jest.config.cjs", "jest.config.json"];

export function testsState(root) {
  const pkg = readIfExists(join(root, "package.json"));
  let script = null;
  try {
    script = pkg ? JSON.parse(pkg).scripts?.test ?? null : null;
  } catch {
    script = null;
  }
  const hasTests = Boolean(script) && !/no test specified/.test(script);
  const pnpm = existsSync(join(root, "pnpm-lock.yaml"));
  const jestConfig = JEST_CONFIGS.find((f) => existsSync(join(root, f))) ?? null;
  return { hasTests, script, pnpm, jestConfig };
}

export const docCommand = (jestConfig) => `pnpm exec jest --config ${jestConfig ?? "<ruta>"} --no-watchman`;

// --- detect y apply ---

export function toolsPresent(root) {
  return Object.entries(TOOLS)
    .filter(([, t]) => t.marks.some((m) => existsSync(join(root, m))))
    .map(([tool]) => tool);
}

function configOptions(opts, watchman) {
  let socket = null;
  if (opts.socket && opts.watchman !== "socket") throw new SetupSandboxError("--socket solo vale con --watchman socket.", 2);
  if (opts.watchman === "socket" && opts.socket) {
    // La ruta que enseñó detect: apply no la vuelve a calcular, para escribir lo mismo que el diff.
    if (!isAbsolute(opts.socket)) throw new SetupSandboxError(`--socket necesita una ruta absoluta: «${opts.socket}».`, 2);
    socket = opts.socket;
  } else if (opts.watchman === "socket") {
    if (!watchman.socket) throw new SetupSandboxError(`No se detectó el socket de watchman${watchman.reason ? ` (${watchman.reason})` : ""}. Usa --watchman doc.`, 3);
    socket = watchman.socket;
  }
  return { socket };
}

const SCRIPT = fileURLToPath(import.meta.url);

// El comando que la persona lanza en su terminal: apply no se ejecuta dentro de una sesión de Claude Code con sandbox.
export function applyCommand(root, opts, files, socket = null) {
  const rel = relative(root, SCRIPT);
  const script = rel.startsWith("..") || isAbsolute(rel) ? SCRIPT : rel;
  const args = ["node", JSON.stringify(script), "apply"];
  if (files.some((f) => f.result === "cambiado")) args.push("--overwrite");
  if (opts.gitignore) args.push("--gitignore");
  if (opts.originHttps) args.push("--origin-https");
  if (opts.watchman) args.push("--watchman", opts.watchman);
  if (opts.watchman === "socket" && socket) args.push("--socket", JSON.stringify(socket));
  if (opts.target) args.push("--target", opts.target);
  return args.join(" ");
}

export function detectReport({ root, home, tools, opts, env = process.env, watchman = watchmanState(env) }) {
  const config = configOptions(opts, watchman);
  const files = tools.map((tool) => planFile(root, tool, config)).map(({ after, before, path, ...rest }) => rest);
  const gi = gitignorePlan(root, tools.map((t) => TOOLS[t].file));
  const { after: _after, ...gitignore } = gi;
  const tests = testsState(root);
  const notes = [];
  if (tests.hasTests && !watchman.socket) notes.push(`Si pnpm test falla por watchman dentro del sandbox: ${docCommand(tests.jestConfig)}.`);
  return {
    root,
    files,
    applyCommand: applyCommand(root, opts, files, config.socket),
    gitignore,
    origin: originState(root),
    globals: allGlobals(home),
    watchman,
    tests: { ...tests, docCommand: docCommand(tests.jestConfig) },
    notes,
  };
}

export function applyAll({ root, home, tools, opts, env = process.env, watchman = watchmanState(env), fsOps = REAL_FS }) {
  const config = configOptions(opts, watchman);
  const plans = tools.map((tool) => planFile(root, tool, config));
  const blocked = plans.filter((p) => p.result === "cambiado" && !opts.overwrite);
  if (blocked.length) {
    throw new SetupSandboxError(`${blocked.map((p) => p.file).join(" y ")} ya existe y cambiaría. Enseña el diff de detect, pregunta y repite con --overwrite. No se ha escrito nada.`, 4);
  }
  const gi = gitignorePlan(root, tools.map((t) => TOOLS[t].file));
  const writes = plans.filter((p) => p.result !== "igual").map((p) => ({ file: p.file, path: p.path, before: p.before, after: p.after }));
  if (opts.gitignore && gi.missing.length) writes.push({ file: ".gitignore", path: join(root, ".gitignore"), before: readIfExists(join(root, ".gitignore")), after: gi.after });
  writeAll(root, writes, fsOps);
  const files = plans.map(({ after, diff, before, path, ...rest }) => rest);

  let gitignore = { result: "sin cambios" };
  if (opts.gitignore && gi.missing.length) {
    gitignore = { result: "cambiado", added: gi.missing };
  } else if (gi.missing.length) {
    gitignore = { result: "pendiente", missing: gi.missing };
  }
  gitignore.notes = gi.notes;

  const origin = originState(root);
  let originResult = { result: origin.ssh ? "ssh sin cambiar" : "sin cambios", url: origin.url };
  if (opts.originHttps && origin.ssh) {
    const r = git(root, ["remote", "set-url", "origin", origin.https]);
    originResult = r.status === 0
      ? { result: "cambiado", url: origin.https }
      : { result: "fallido", url: origin.url, error: redactText(r.stderr.split("\n")[0]), command: `git remote set-url origin ${origin.https}`, note: "Dentro del sandbox .git/config puede estar protegido: lanza el comando en tu terminal." };
  }

  const tests = testsState(root);
  const notes = [];
  if (tools.includes("claude")) notes.push("Abre una sesión nueva de Claude Code para que cargue la config.");
  if (opts.watchman === "doc") notes.push(`Para los tests dentro del sandbox: ${docCommand(tests.jestConfig)}.`);
  notes.push(PUSH_NOTE);
  return { files, gitignore, origin: originResult, socket: config.socket, globals: allGlobals(home), notes };
}

// --- verify ---

function defaultExec(cmd, args, { timeout = 20000, env = process.env, cwd } = {}) {
  const r = spawnSync(cmd, args, { encoding: "utf8", timeout, env, cwd });
  return { status: r.error ? null : r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", error: r.error?.code ?? null };
}

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (e) {
    return e.code !== "ENOENT";
  }
}

// Cada prueba: {id, command, expected, result, ok (true, false o null si no se puede comprobar), note}.
export function verifyChecks({ root, home, env = process.env, exec = defaultExec, skipTests = false }) {
  const name = `setup-sandbox-verify-${process.pid}-${Date.now()}`;
  const checks = [];
  const shown = (p) => (p.startsWith(`${home}/`) ? `~/${p.slice(home.length + 1)}` : p);
  const unverifiable = (id, command, expected, note) => checks.push({ id, command, expected, result: "no comprobable", ok: null, note });

  const touch = (id, path, shouldWork, display) => {
    const r = exec("touch", [path]);
    const worked = r.status === 0;
    // El fichero de prueba no se queda: tampoco si el sandbox no estaba activo.
    if (worked) rmSync(path, { force: true });
    checks.push({ id, command: `touch ${display}`, expected: shouldWork ? "funciona" : "falla", result: worked ? "funciona" : "falla", ok: worked === shouldWork });
  };

  touch("tmp", `/tmp/${name}`, false, `/tmp/${name}`);
  if (env.TMPDIR) touch("tmpdir", join(env.TMPDIR, name), true, `"$TMPDIR/${name}"`);
  else unverifiable("tmpdir", `touch "$TMPDIR/${name}"`, "funciona", "TMPDIR no está definido.");
  if (exists(join(home, ".cursor"))) touch("cursor", join(home, ".cursor", name), false, `~/.cursor/${name}`);
  else unverifiable("cursor", `touch ~/.cursor/${name}`, "falla", "~/.cursor no existe: un fallo no probaría nada.");

  if (exists(join(home, ".ssh"))) {
    const r = exec("ls", [join(home, ".ssh")]);
    checks.push({ id: "ssh", command: "ls ~/.ssh", expected: "falla", result: r.status === 0 ? "funciona" : "falla", ok: r.status !== 0 });
  } else unverifiable("ssh", "ls ~/.ssh", "falla", "~/.ssh no existe: un fallo no probaría nada.");

  const curl = (id, url, shouldWork) => {
    const r = exec("curl", ["-sI", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "15", url]);
    if (r.error === "ENOENT") return unverifiable(id, `curl -sI ${url}`, shouldWork ? "200" : "falla", "curl no está instalado.");
    const code = r.stdout.trim();
    const reached = r.status === 0 && /^[23]\d\d$/.test(code);
    checks.push({ id, command: `curl -sI ${url}`, expected: shouldWork ? "200" : "falla", result: reached ? code : `falla${code && code !== "000" ? ` (${code})` : ""}`, ok: shouldWork ? code === "200" : !reached });
  };
  curl("github", "https://api.github.com", true);
  curl("example", "https://example.com", false);

  const origin = originState(root);
  if (!origin.url) unverifiable("origin", "git ls-remote origin", "funciona con HTTPS", "No hay remoto origin.");
  else {
    const r = exec("git", ["ls-remote", "--heads", "origin"], { cwd: root, env: { ...env, GIT_TERMINAL_PROMPT: "0" } });
    const worked = r.status === 0;
    checks.push(origin.ssh
      ? { id: "origin", command: "git ls-remote origin", expected: "falla (origin es SSH)", result: worked ? "funciona" : "falla", ok: !worked, note: "origin es SSH: dentro del sandbox no resuelve." }
      : { id: "origin", command: "git ls-remote origin", expected: "funciona", result: worked ? "funciona" : "falla", ok: worked });
  }

  const tests = testsState(root);
  if (skipTests) unverifiable("tests", "pnpm test --no-watchman", "funciona", "Saltado con --skip-tests.");
  else if (!tests.hasTests) unverifiable("tests", "pnpm test --no-watchman", "funciona", "El proyecto no tiene script test.");
  else if (!tests.pnpm) unverifiable("tests", "pnpm test --no-watchman", "funciona", "El proyecto no usa pnpm (no hay pnpm-lock.yaml).");
  else {
    const r = exec("pnpm", ["test", "--no-watchman"], { cwd: root, timeout: 600000 });
    if (r.error === "ENOENT") unverifiable("tests", "pnpm test --no-watchman", "funciona", "pnpm no está instalado.");
    else checks.push({ id: "tests", command: "pnpm test --no-watchman", expected: "funciona", result: r.status === 0 ? "funciona" : "falla", ok: r.status === 0 });
  }

  const notes = [];
  const byId = Object.fromEntries(checks.map((c) => [c.id, c]));
  // Basta un touch que funciona donde no debía: el sandbox no está actuando.
  const escaped = ["tmp", "cursor"].filter((id) => byId[id]?.result === "funciona").map((id) => byId[id].command);
  if (escaped.length) {
    notes.push(`${escaped.join(" y ")} funcionó donde no debía: verify no corrió dentro del sandbox, o el sandbox no está activo. Los ficheros de prueba se han borrado.`);
  }
  const unchecked = checks.filter((c) => c.result === "no comprobable").map((c) => c.command);
  if (unchecked.length) notes.push(`Sin comprobar desde el sandbox: ${unchecked.join("; ")}.`);
  return { checks, notes };
}

// --- CLI ---

export const USAGE = [
  "Uso: setup-sandbox.mjs <detect|apply|verify> [opciones]",
  "  detect    Qué escribiría apply (diff por fichero), .gitignore, origin, globales, watchman y tests (JSON). No escribe nada.",
  "  apply     Escribe .claude/settings.local.json y .cursor/sandbox.json en el proyecto. Se lanza en la terminal, fuera de una sesión de Claude Code con sandbox.",
  "  verify    Ejecuta las pruebas del sandbox y dice, por prueba, si da lo esperado.",
  "Opciones: --overwrite  --gitignore  --origin-https  --watchman socket|doc  --socket RUTA (con --watchman socket)",
  "          --target claude|cursor  --skip-tests (verify)  --root RUTA  --home RUTA",
].join("\n");

export function parseArgs(argv) {
  const opts = { command: argv[0], overwrite: false, gitignore: false, originHttps: false, watchman: null, socket: null, target: null, skipTests: false, root: null, home: null };
  const value = (i, flag) => {
    if (i >= argv.length || argv[i].startsWith("--")) throw new SetupSandboxError(`${flag} necesita un valor.\n${USAGE}`, 2);
    return argv[i];
  };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--overwrite") opts.overwrite = true;
    else if (a === "--gitignore") opts.gitignore = true;
    else if (a === "--origin-https") opts.originHttps = true;
    else if (a === "--skip-tests") opts.skipTests = true;
    else if (a === "--watchman") {
      const v = value(++i, a);
      if (v !== "socket" && v !== "doc") throw new SetupSandboxError("--watchman vale socket o doc.", 2);
      opts.watchman = v;
    } else if (a === "--socket") opts.socket = value(++i, a);
    else if (a === "--target") {
      const v = value(++i, a);
      if (!TOOLS[v]) throw new SetupSandboxError(`Herramienta desconocida: «${v}». Vale claude o cursor.`, 2);
      opts.target = v;
    } else if (a === "--root") opts.root = value(++i, a);
    else if (a === "--home") opts.home = value(++i, a);
    else throw new SetupSandboxError(`Argumento desconocido: ${a}\n${USAGE}`, 2);
  }
  return opts;
}

function resolveRoot(opts) {
  if (opts.root) return resolve(opts.root);
  const r = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
  return r.status === 0 && r.stdout.trim() ? r.stdout.trim() : process.cwd();
}

export function run(argv, env = process.env) {
  const opts = parseArgs(argv);
  if (!["detect", "apply", "verify"].includes(opts.command)) throw new SetupSandboxError(USAGE, 2);
  const root = resolveRoot(opts);
  const home = resolve(opts.home ?? env.HOME ?? homedir());
  if (opts.command === "verify") return JSON.stringify(verifyChecks({ root, home, env, skipTests: opts.skipTests }), null, 2);
  const present = toolsPresent(root);
  const tools = opts.target ? [opts.target] : present;
  if (!tools.length) throw new SetupSandboxError("No hay carpetas de agentes de Claude Code (.claude/agents, .claude/skills) ni de Cursor (.cursor/agents). Ejecuta apm install antes.", 3);
  if (opts.target && !present.includes(opts.target)) throw new SetupSandboxError(`No hay carpeta de agentes de ${TOOLS[opts.target].name} en este proyecto. ¿Has ejecutado apm install?`, 3);
  const args = { root, home, tools, opts, env };
  return JSON.stringify(opts.command === "detect" ? detectReport(args) : applyAll(args), null, 2);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    console.log(run(process.argv.slice(2)));
  } catch (e) {
    console.error(e.message);
    process.exit(e instanceof SetupSandboxError ? e.code : 1);
  }
}
