import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync as renameSyncReal, rmSync as rmSyncReal, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ALLOW_RULES,
  ASK_RULES,
  DOMAINS,
  CURSOR_NOTE,
  SetupSandboxError,
  appendGitignore,
  applyAll,
  assertInside,
  claudeConflicts,
  claudeLevel,
  cursorConflicts,
  isBroadRule,
  lineDiff,
  mergeCursor,
  mergeInto,
  parseArgs,
  parseOrigin,
  readGlobal,
  redactText,
  redactUrl,
  run,
  verifyChecks,
  watchmanState,
} from "../.apm/skills/setup-sandbox/scripts/setup-sandbox.mjs";

// git no lee la config global de quien ejecuta los tests: sus reglas de ignore cambiarían los resultados.
const isolation = mkdtempSync(join(tmpdir(), "ss-git-"));
writeFileSync(join(isolation, "gitconfig"), "");
process.env.GIT_CONFIG_GLOBAL = join(isolation, "gitconfig");
process.env.GIT_CONFIG_NOSYSTEM = "1";
process.env.XDG_CONFIG_HOME = isolation;

// Un proyecto git desechable con las carpetas de agentes que se pidan.
function project({ tools = ["claude", "cursor"], origin = "https://github.com/acme/app.git", gitignore = "node_modules\n" } = {}) {
  const root = mkdtempSync(join(tmpdir(), "ss-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  if (origin) execFileSync("git", ["remote", "add", "origin", origin], { cwd: root });
  for (const t of tools) mkdirSync(join(root, `.${t}`, "agents"), { recursive: true });
  if (gitignore !== null) writeFileSync(join(root, ".gitignore"), gitignore);
  mkdirSync(join(root, "_home"));
  return root;
}
const homeOf = (root) => join(root, "_home");
const read = (root, file) => readFileSync(join(root, file), "utf8");
const json = (root, file) => JSON.parse(read(root, file));
const write = (base, file, text) => {
  mkdirSync(join(base, file, ".."), { recursive: true });
  writeFileSync(join(base, file), text);
};
// PATH vacío: watchman no aparece y el resultado no depende de la máquina.
const env = { PATH: "", HOME: "/nadie" };
const exec = (root, args) => JSON.parse(run([...args, "--root", root, "--home", homeOf(root)], env));
const fails = (root, args, code) => {
  assert.throws(() => run([...args, "--root", root, "--home", homeOf(root)], env), (e) => e instanceof SetupSandboxError && e.code === code);
};

test("el nivel 1 trae el sandbox activo, los tres dominios y solo lecturas concretas", () => {
  const c = claudeLevel();
  assert.equal(c.sandbox.enabled, true);
  assert.equal(c.sandbox.failIfUnavailable, true);
  assert.equal(c.sandbox.autoAllowBashIfSandboxed, false);
  assert.equal(c.sandbox.allowUnsandboxedCommands, false);
  assert.deepEqual(c.sandbox.network.allowedDomains, ["github.com", "api.github.com", "registry.npmjs.org"]);
  assert.ok(!("excludedCommands" in c.sandbox), "ningún comando sale del sandbox");
  assert.deepEqual(c.permissions.allow, ALLOW_RULES);
  assert.deepEqual(c.permissions.ask, ["Bash(git push *)", "Bash(git reset*)", "Bash(git clean*)", "Bash(git config*)", "Bash(git remote*)", "Bash(git -C *)"]);
  assert.deepEqual(ASK_RULES, c.permissions.ask);
  assert.ok(!ASK_RULES.some((r) => /\b(gh|pnpm)\b/.test(r)), "ask no lleva reglas de gh ni de pnpm");
  assert.ok(ALLOW_RULES.includes("Bash(git branch --show-current *)") && ALLOW_RULES.includes("Bash(git branch --list *)"));
  assert.deepEqual(ALLOW_RULES.filter(isBroadRule), [], "ninguna regla amplia");
  assert.ok(!ALLOW_RULES.some((r) => /\.env|\.ssh|\.aws|\.gnupg|\.config/.test(r)));
});

test("isBroadRule distingue reglas amplias de concretas", () => {
  for (const r of ["Bash", "Bash(*)", "Bash(git *)", "Bash(gh:*)", "Bash(pnpm*)", "Bash(git * status)"]) assert.equal(isBroadRule(r), true, r);
  for (const r of ["Bash(git status *)", "Bash(gh pr view *)", "Read(./src/**)"]) assert.equal(isBroadRule(r), false, r);
});

test("mergeInto suma listas sin repetir, conserva claves y fija valores", () => {
  const out = mergeInto({ a: 1, sandbox: { enabled: false, network: { allowedDomains: ["x.com", "github.com"] } } }, claudeLevel());
  assert.equal(out.a, 1);
  assert.equal(out.sandbox.enabled, true);
  assert.deepEqual(out.sandbox.network.allowedDomains, ["x.com", "github.com", "api.github.com", "registry.npmjs.org"]);
  assert.throws(() => mergeInto({ sandbox: [] }, claudeLevel()), (e) => e.code === 3);
});

test("mergeCursor fija deny y quita insecure_none", () => {
  const { data, notes } = mergeCursor({ type: "insecure_none", networkPolicy: { default: "allow", allow: ["x.com"] } });
  assert.equal(data.networkPolicy.default, "deny");
  assert.ok(!("type" in data));
  assert.deepEqual(data.networkPolicy.allow, ["x.com", ...DOMAINS]);
  assert.equal(notes.length, 1);
});

test("parseArgs lee las opciones y rechaza lo desconocido, también --level y --exclude", () => {
  const o = parseArgs(["apply", "--overwrite", "--gitignore", "--watchman", "doc"]);
  assert.equal(o.overwrite && o.gitignore, true);
  assert.equal(o.watchman, "doc");
  for (const gone of [["--level", "1"], ["--exclude", "x y *"]]) assert.throws(() => parseArgs(["apply", ...gone]), SetupSandboxError);
  assert.throws(() => parseArgs(["apply", "--watchman", "todo"]), SetupSandboxError);
  assert.throws(() => parseArgs(["apply", "--nope"]), SetupSandboxError);
  assert.throws(() => run(["otra"], env), (e) => e.code === 2);
});

test("detect y apply en un proyecto limpio", () => {
  const root = project();
  const d = exec(root, ["detect"]);
  assert.deepEqual(d.files.map((f) => f.result), ["nuevo", "nuevo"]);
  assert.ok(d.files.every((f) => f.diff.includes("+++ b/")));
  assert.ok(!existsSync(join(root, ".claude/settings.local.json")), "detect no escribe");
  assert.ok(d.files[1].notes.includes(CURSOR_NOTE));
  assert.match(d.applyCommand, /^node ".*setup-sandbox\.mjs" apply$/, "detect da el comando de apply para la terminal");
  exec(root, ["apply"]);
  assert.deepEqual(json(root, ".claude/settings.local.json"), claudeLevel());
  assert.deepEqual(json(root, ".cursor/sandbox.json"), { networkPolicy: { default: "deny", allow: DOMAINS } });
  assert.ok(!existsSync(join(root, ".claude/settings.json")), "no escribe el fichero compartido");
  for (const text of [read(root, ".claude/settings.local.json"), read(root, ".cursor/sandbox.json")]) {
    assert.ok(!text.includes("insecure_none") && !text.includes('"allow": "') && !text.includes("Bash(*)"));
    assert.ok(!text.includes("excludedCommands"), "ningún fichero generado saca comandos del sandbox");
  }
  assert.deepEqual(json(root, ".claude/settings.local.json").permissions.ask, ASK_RULES);
});

test("apply dos veces da igual", () => {
  const root = project();
  exec(root, ["apply", "--gitignore"]);
  const before = [read(root, ".claude/settings.local.json"), read(root, ".cursor/sandbox.json"), read(root, ".gitignore")];
  const again = exec(root, ["apply", "--gitignore"]);
  assert.deepEqual(again.files.map((f) => f.result), ["igual", "igual"]);
  assert.equal(again.gitignore.result, "sin cambios");
  assert.deepEqual([read(root, ".claude/settings.local.json"), read(root, ".cursor/sandbox.json"), read(root, ".gitignore")], before);
  assert.deepEqual(exec(root, ["detect"]).files.map((f) => f.result), ["igual", "igual"]);
});

test("apply fusiona y pide --overwrite", () => {
  const root = project();
  write(root, ".claude/settings.local.json", JSON.stringify({ model: "x", permissions: { allow: ["Bash(ls *)", "Bash(git *)"] } }));
  const d = exec(root, ["detect"]);
  assert.equal(d.files[0].result, "cambiado");
  assert.ok(d.files[0].notes.some((n) => n.includes("Bash(git *)")), "avisa de la regla amplia que ya estaba");
  fails(root, ["apply"], 4);
  assert.ok(!existsSync(join(root, ".cursor/sandbox.json")), "con un bloqueo no escribe ningún fichero");
  exec(root, ["apply", "--overwrite"]);
  const c = json(root, ".claude/settings.local.json");
  assert.equal(c.model, "x");
  assert.deepEqual(c.permissions.allow, ["Bash(ls *)", "Bash(git *)", ...ALLOW_RULES]);
  assert.equal(c.sandbox.allowUnsandboxedCommands, false);
});

test("un fichero del proyecto con JSON inválido no se toca", () => {
  const root = project();
  write(root, ".cursor/sandbox.json", "{");
  fails(root, ["apply", "--overwrite"], 3);
  assert.equal(read(root, ".cursor/sandbox.json"), "{");
});

test("gitignore: diff, añade una vez y avisa de lo versionado", () => {
  const root = project();
  const d = exec(root, ["detect"]);
  assert.deepEqual(d.gitignore.missing, [".claude/settings.local.json", ".cursor/sandbox.json"]);
  assert.ok(d.gitignore.diff.includes("+ .cursor/sandbox.json"));
  exec(root, ["apply"]);
  assert.equal(read(root, ".gitignore"), "node_modules\n", "sin --gitignore no cambia");
  exec(root, ["apply", "--gitignore"]);
  const text = read(root, ".gitignore");
  assert.equal(text.split("\n").filter((l) => l === ".cursor/sandbox.json").length, 1);
  assert.equal(exec(root, ["detect"]).gitignore.missing.length, 0);
  assert.equal(execFileSync("git", ["status", "--porcelain", "--", ".claude", ".cursor"], { cwd: root, encoding: "utf8" }), "");

  const tracked = project({ gitignore: ".claude/settings.local.json\n.cursor/sandbox.json\n" });
  write(tracked, ".cursor/sandbox.json", "{}\n");
  execFileSync("git", ["add", "-f", ".cursor/sandbox.json"], { cwd: tracked });
  const t = exec(tracked, ["detect"]);
  assert.deepEqual(t.gitignore.missing, []);
  assert.ok(t.gitignore.notes.some((n) => n.includes("ya está versionado")));

  assert.equal(appendGitignore("a", ["b"]), `a\n\n# setup-sandbox: configuración personal del sandbox, no se versiona\nb\n`);
  assert.equal(appendGitignore("a\nb\n", ["b"]), "a\nb\n");
});

test("globales con conflicto e ilegibles", () => {
  const root = project();
  const home = homeOf(root);
  write(home, ".claude/settings.json", JSON.stringify({ sandbox: { enabled: false, excludedCommands: ["docker *"] }, permissions: { allow: ["Bash(git *)"] } }));
  write(home, ".cursor/sandbox.json", JSON.stringify({ networkPolicy: { default: "allow" } }));
  const before = [read(home, ".claude/settings.json"), read(home, ".cursor/sandbox.json")];
  const d = exec(root, ["detect"]);
  const [claude, cursor] = d.globals;
  assert.equal(claude.state, "leido");
  assert.deepEqual(claude.conflicts.map((c) => c.key), ["sandbox.enabled", "sandbox.excludedCommands", "permissions.allow"]);
  assert.deepEqual(cursor.conflicts.map((c) => c.key), ["networkPolicy.default"]);
  exec(root, ["apply"]);
  assert.deepEqual([read(home, ".claude/settings.json"), read(home, ".cursor/sandbox.json")], before, "los globales no cambian");

  write(home, ".claude/settings.json", "{ no json");
  assert.match(exec(root, ["detect"]).globals[0].summary, /^no pude leer el global/);
  if (process.getuid?.() !== 0) {
    chmodSync(join(home, ".cursor/sandbox.json"), 0o000);
    const g = exec(root, ["detect"]).globals[1];
    chmodSync(join(home, ".cursor/sandbox.json"), 0o600);
    assert.equal(g.state, "ilegible");
    assert.match(g.summary, /^no pude leer el global/);
    assert.equal(g.conflicts.length, 0);
  }
  const empty = project();
  assert.deepEqual(exec(empty, ["detect"]).globals.map((g) => g.state), ["ausente", "ausente"]);
  assert.equal(readGlobal(join(empty, "nada.json")).state, "ausente");
});

test("claudeConflicts y cursorConflicts", () => {
  assert.deepEqual(claudeConflicts({}), []);
  const keys = claudeConflicts({ sandbox: { allowUnsandboxedCommands: true, autoAllowBashIfSandboxed: true, network: { allowedDomains: ["github.com", "*.npmjs.org"] } } }).map((c) => c.key);
  assert.deepEqual(keys, ["sandbox.allowUnsandboxedCommands", "sandbox.autoAllowBashIfSandboxed", "sandbox.network.allowedDomains"]);
  assert.deepEqual(cursorConflicts({ type: "insecure_none", additionalReadPaths: ["~/.ssh"] }).map((c) => c.key), ["type", "additionalReadPaths"]);
});

test("origin ssh", () => {
  assert.deepEqual(parseOrigin("git@github.com:acme/app.git"), { url: "git@github.com:acme/app.git", ssh: true, https: "https://github.com/acme/app.git" });
  assert.equal(parseOrigin("ssh://git@ssh.github.com:443/acme/app.git").https, "https://github.com/acme/app.git");
  assert.equal(parseOrigin("https://github.com/acme/app.git").ssh, false);
  const root = project({ origin: "git@github.com:acme/app.git" });
  const d = exec(root, ["detect"]);
  assert.equal(d.origin.ssh, true);
  assert.equal(d.origin.https, "https://github.com/acme/app.git");
  const a = exec(root, ["apply"]);
  assert.equal(a.origin.result, "ssh sin cambiar");
  const url = () => execFileSync("git", ["remote", "get-url", "origin"], { cwd: root, encoding: "utf8" }).trim();
  assert.equal(url(), "git@github.com:acme/app.git");
  assert.equal(exec(root, ["apply", "--origin-https"]).origin.result, "cambiado");
  assert.equal(url(), "https://github.com/acme/app.git");
});

test("watchman socket y doc", () => {
  const root = project();
  const bin = join(root, "_bin");
  write(bin, "watchman", "");
  const ok = watchmanState({ PATH: bin }, () => ({ stdout: JSON.stringify({ sockname: "/run/w/sock" }), stderr: "" }));
  assert.deepEqual(ok, { installed: true, path: join(bin, "watchman"), socket: "/run/w/sock" });
  const state = join(root, "_state/ada-state");
  write(state, "sock", "");
  const deduced = watchmanState({ PATH: bin }, () => ({ stdout: "", stderr: `2026-12-01T10:00:00,000: [] fchmod(${state}, 2700): Operation not permitted\n` }));
  assert.equal(deduced.socket, join(state, "sock"));
  assert.equal(deduced.deduced, true);
  assert.equal(watchmanState({ PATH: bin }, () => ({ stdout: "", stderr: "algo raro" })).socket, null);
  assert.equal(watchmanState({ PATH: "" }).installed, false);

  const withSock = (args) => JSON.parse(run([...args, "--root", root, "--home", homeOf(root)], { PATH: "", WATCHMAN_SOCK: "/run/w/sock" }));
  // Sin watchman en el PATH no hay socket: --watchman socket se rechaza.
  fails(root, ["apply", "--watchman", "socket"], 3);
  write(bin, "watchman", "");
  const a = JSON.parse(run(["apply", "--watchman", "socket", "--root", root, "--home", homeOf(root)], { PATH: bin, WATCHMAN_SOCK: "/run/w/sock" }));
  assert.deepEqual(json(root, ".claude/settings.local.json").sandbox.network.allowUnixSockets, ["/run/w/sock"]);
  assert.equal(a.files[0].result, "nuevo");
  const doc = withSock(["apply", "--watchman", "doc"]);
  assert.ok(doc.notes.some((n) => n.includes("--no-watchman")));
});

test("verify clasifica los resultados", () => {
  const root = project();
  const home = homeOf(root);
  mkdirSync(join(home, ".cursor"));
  mkdirSync(join(home, ".ssh"));
  write(root, "package.json", JSON.stringify({ scripts: { test: "jest" } }));
  write(root, "pnpm-lock.yaml", "");
  const calls = [];
  // Un sandbox simulado: escribe solo en TMPDIR y llega a api.github.com.
  const sandboxed = (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "touch") return { status: args[0].startsWith("/fake-tmpdir/") ? 0 : 1, stdout: "", stderr: "" };
    if (cmd === "ls") return { status: 1, stdout: "", stderr: "Operation not permitted" };
    if (cmd === "curl") return args.at(-1) === "https://api.github.com" ? { status: 0, stdout: "200", stderr: "" } : { status: 56, stdout: "000", stderr: "" };
    if (cmd === "git") return { status: 0, stdout: "", stderr: "" };
    if (cmd === "pnpm") return { status: 0, stdout: "", stderr: "" };
    return { status: 127, stdout: "", stderr: "", error: "ENOENT" };
  };
  const v = verifyChecks({ root, home, env: { TMPDIR: "/fake-tmpdir" }, exec: sandboxed });
  const by = Object.fromEntries(v.checks.map((c) => [c.id, c]));
  assert.deepEqual(Object.keys(by), ["tmp", "tmpdir", "cursor", "ssh", "github", "example", "origin", "tests"]);
  for (const id of ["tmp", "tmpdir", "cursor", "ssh", "github", "example", "origin", "tests"]) assert.equal(by[id].ok, true, id);
  // verify no comprueba ningún token: no lanza gh ni gh.sh, y no nombra el .env.
  assert.ok(!calls.some((c) => /^(gh|bash) |gh\.sh|\.env/.test(c)), calls.join("\n"));
  assert.ok(calls.includes("pnpm test --no-watchman"));
  assert.deepEqual(v.notes, []);

  // Sin sandbox: touch funciona en todas partes, el fichero se borra y se avisa.
  const open = (cmd, args) => {
    if (cmd !== "touch") return sandboxed(cmd, args);
    if (args[0].startsWith(home)) writeFileSync(args[0], "");
    return { status: 0, stdout: "", stderr: "" };
  };
  const loose = verifyChecks({ root, home, env: { TMPDIR: "/fake-tmpdir" }, exec: open, skipTests: true });
  const lb = Object.fromEntries(loose.checks.map((c) => [c.id, c]));
  assert.equal(lb.tmp.ok, false);
  assert.equal(lb.cursor.ok, false);
  assert.deepEqual(readdirSync(join(home, ".cursor")), [], "el fichero de prueba no se queda en ~/.cursor");
  assert.ok(loose.notes.some((n) => n.includes("no corrió dentro del sandbox")));

  // Basta con un touch fuera de sitio: /tmp escribible y sin ~/.cursor también avisa.
  const noCursor = project();
  const onlyTmp = (cmd, args) => (cmd === "touch" && args[0].startsWith("/tmp/") ? { status: 0, stdout: "", stderr: "" } : sandboxed(cmd, args));
  const half = verifyChecks({ root: noCursor, home: homeOf(noCursor), env: { TMPDIR: "/fake-tmpdir" }, exec: onlyTmp, skipTests: true });
  const hb = Object.fromEntries(half.checks.map((c) => [c.id, c]));
  assert.equal(hb.tmp.ok, false);
  assert.equal(hb.cursor.ok, null, "sin ~/.cursor la prueba no es comprobable");
  assert.ok(half.notes.some((n) => n.includes("no corrió dentro del sandbox")), "un solo touch fuera de sitio basta para avisar");
  assert.equal(lb.tests.result, "no comprobable");

  // Sin ~/.cursor ni ~/.ssh ni TMPDIR, y origin SSH: no comprobable y fallo esperado.
  const bare = project({ origin: "git@github.com:acme/app.git" });
  const b = verifyChecks({ root: bare, home: homeOf(bare), env: {}, exec: sandboxed });
  const bb = Object.fromEntries(b.checks.map((c) => [c.id, c]));
  for (const id of ["tmpdir", "cursor", "ssh", "tests"]) assert.equal(bb[id].ok, null, id);
  assert.equal(bb.origin.expected, "falla (origin es SSH)");
  assert.ok(b.notes.some((n) => n.startsWith("Sin comprobar desde el sandbox")));
});

test("la skill nunca escribe fuera del proyecto", () => {
  const root = project();
  assert.throws(() => assertInside(root, join(root, "..", "x")), SetupSandboxError);
  assert.throws(() => assertInside(root, join(homeOf(root), "..", "..", ".claude", "settings.json")), SetupSandboxError);
  assertInside(root, join(root, ".claude", "settings.local.json"));
});

test("sin carpetas de agentes pide apm install", () => {
  const root = project({ tools: [] });
  fails(root, ["detect"], 3);
  const only = project({ tools: ["cursor"] });
  assert.deepEqual(exec(only, ["detect"]).files.map((f) => f.tool), ["cursor"]);
  fails(only, ["detect", "--target", "claude"], 3);
});

test("lineDiff marca lo añadido y lo quitado", () => {
  assert.equal(lineDiff(null, "a\n", "f"), "--- /dev/null\n+++ b/f\n+ a\n");
  assert.equal(lineDiff("a\nb\n", "a\nc\n", "f"), "--- a/f\n+++ b/f\n  a\n- b\n+ c\n");
});

// --- Escritura atómica: un fallo no deja temporales ni toca el otro fichero ---

// Operaciones de fichero reales, salvo rename hacia un destino que termina en `failOn`: falla con EPERM, como en el sandbox.
function failingFs(failOn) {
  const real = { writeFileSync, renameSync: (a, b) => renameSyncReal(a, b), rmSync: rmSyncReal, mkdirSync };
  return {
    ...real,
    renameSync: (from, to) => {
      if (to.endsWith(failOn)) throw Object.assign(new Error(`EPERM: operation not permitted, rename '${from}' -> '${to}'`), { code: "EPERM" });
      return real.renameSync(from, to);
    },
  };
}
const applyOpts = { overwrite: true, gitignore: false, originHttps: false, watchman: null };
const leftovers = (root) => ["", ".claude", ".cursor"].flatMap((d) => (existsSync(join(root, d)) ? readdirSync(join(root, d)) : []).filter((f) => f.endsWith(".tmp")));

test("si falla la escritura no queda ningún temporal", () => {
  const root = project();
  assert.throws(
    () => applyAll({ root, home: homeOf(root), tools: ["claude", "cursor"], opts: applyOpts, env, watchman: { socket: null }, fsOps: failingFs("settings.local.json") }),
    (e) => e instanceof SetupSandboxError && e.code === 5,
  );
  assert.deepEqual(leftovers(root), [], "no queda ningún .tmp");
});

test("si falla un fichero, el otro no se toca y se dice qué se escribió", () => {
  // Falla el segundo (Cursor): el primero ya renombrado vuelve a no existir.
  const root = project();
  assert.throws(
    () => applyAll({ root, home: homeOf(root), tools: ["claude", "cursor"], opts: applyOpts, env, watchman: { socket: null }, fsOps: failingFs("sandbox.json") }),
    (e) => {
      assert.equal(e.code, 5);
      assert.deepEqual(e.written, []);
      assert.deepEqual(e.failed, ".cursor/sandbox.json");
      assert.match(e.message, /fuera de la sesión de Claude/);
      return true;
    },
  );
  assert.ok(!existsSync(join(root, ".claude/settings.local.json")), "el fichero de Claude Code no se queda a medias");
  assert.ok(!existsSync(join(root, ".cursor/sandbox.json")));
  assert.deepEqual(leftovers(root), []);

  // Falla el primero con un fichero previo en el otro: el otro conserva su contenido.
  const prev = project();
  write(prev, ".cursor/sandbox.json", '{"mio":1}\n');
  assert.throws(() => applyAll({ root: prev, home: homeOf(prev), tools: ["claude", "cursor"], opts: applyOpts, env, watchman: { socket: null }, fsOps: failingFs("settings.local.json") }), (e) => e.code === 5);
  assert.equal(read(prev, ".cursor/sandbox.json"), '{"mio":1}\n');
  assert.ok(!existsSync(join(prev, ".claude/settings.local.json")));
  assert.deepEqual(leftovers(prev), []);
});

// Fallo real: en macOS, un destino con la marca uchg hace fallar el rename con EPERM aunque el temporal se escriba.
const canLock = process.platform === "darwin" && spawnSync("chflags", ["-h"], { encoding: "utf8" }).error === undefined;
test("con un fallo real del rename no queda temporal ni se toca el otro fichero", { skip: canLock ? false : "chflags uchg solo existe en macOS" }, () => {
  const root = project();
  write(root, ".claude/settings.local.json", "{}\n");
  execFileSync("chflags", ["uchg", join(root, ".claude/settings.local.json")]);
  try {
    assert.throws(() => run(["apply", "--overwrite", "--root", root, "--home", homeOf(root)], env), (e) => e instanceof SetupSandboxError && e.code === 5);
  } finally {
    execFileSync("chflags", ["nouchg", join(root, ".claude/settings.local.json")]);
  }
  assert.equal(read(root, ".claude/settings.local.json"), "{}\n");
  assert.ok(!existsSync(join(root, ".cursor/sandbox.json")), "Cursor no se escribe si falla Claude Code");
  assert.deepEqual(leftovers(root), []);
});

// Rollback: el primer fichero se renombra bien y el segundo falla.
const failSecond = (root) => applyAll({ root, home: homeOf(root), tools: ["claude", "cursor"], opts: applyOpts, env, watchman: { socket: null }, fsOps: failingFs("sandbox.json") });

test("rollback: un primer fichero que no existía se borra si falla el segundo", () => {
  const root = project();
  assert.throws(() => failSecond(root), (e) => {
    assert.equal(e.code, 5);
    assert.deepEqual(e.restored, [".claude/settings.local.json"]);
    assert.deepEqual(e.written, []);
    return true;
  });
  assert.ok(!existsSync(join(root, ".claude/settings.local.json")), "el primero no existía y no se queda creado");
  assert.ok(!existsSync(join(root, ".cursor/sandbox.json")), "el segundo no se crea");
  assert.deepEqual(leftovers(root), [], "no queda ningún .tmp");
});

test("rollback: un primer fichero que existía conserva su contenido si falla el segundo", () => {
  const root = project();
  const original = '{\n  "model": "x",\n  "permissions": { "allow": ["Bash(ls *)"] }\n}\n';
  write(root, ".claude/settings.local.json", original);
  assert.throws(() => failSecond(root), (e) => e.code === 5 && e.restored.includes(".claude/settings.local.json"));
  assert.equal(read(root, ".claude/settings.local.json"), original, "vuelve byte a byte a su contenido original");
  assert.ok(!existsSync(join(root, ".cursor/sandbox.json")));
  assert.deepEqual(leftovers(root), []);
});

// --- Ninguna salida lleva las credenciales de origin (RNF-05) ---

test("las credenciales de origin no salen en detect, apply ni en la URL propuesta", () => {
  assert.equal(redactUrl("https://x-access-token:SECRETO@github.com/o/r.git"), "https://github.com/o/r.git");
  assert.equal(redactUrl("https://SECRETO@github.com/o/r.git"), "https://github.com/o/r.git");
  assert.equal(redactUrl("ssh://git:SECRETO@github.com/o/r.git"), "ssh://git@github.com/o/r.git");
  assert.equal(redactUrl("git@github.com:o/r.git"), "git@github.com:o/r.git");
  assert.equal(parseOrigin("ssh://git:SECRETO@github.com/o/r.git").https, "https://github.com/o/r.git");
  assert.equal(redactText("fatal: unable to access 'https://u:SECRETO@github.com/o/r.git/'"), "fatal: unable to access 'https://github.com/o/r.git/'");

  for (const origin of ["https://x-access-token:SECRETO@github.com/o/r.git", "ssh://git:SECRETO@github.com/o/r.git"]) {
    const root = project({ origin });
    const outputs = [
      run(["detect", "--root", root, "--home", homeOf(root)], env),
      run(["apply", "--root", root, "--home", homeOf(root)], env),
      run(["apply", "--origin-https", "--root", root, "--home", homeOf(root)], env),
    ];
    for (const out of outputs) assert.ok(!out.includes("SECRETO"), `${origin}: una salida trae la credencial`);
  }
});

test("applyCommand lleva todas las opciones que se pasan a detect", () => {
  const root = project({ origin: "git@github.com:acme/app.git" });
  write(root, ".claude/settings.local.json", '{"model":"x"}\n');
  const d = JSON.parse(run(["detect", "--gitignore", "--origin-https", "--watchman", "doc", "--target", "claude", "--root", root, "--home", homeOf(root)], env));
  assert.match(d.applyCommand, / apply --overwrite --gitignore --origin-https --watchman doc --target claude$/);
});

// --- Lo que enseña detect es lo que escribe apply ---

test("el socket de watchman de detect viaja en applyCommand y apply no lo recalcula", () => {
  const root = project();
  const bin = join(root, "_bin");
  write(bin, "watchman", "");
  const shown = { PATH: bin, WATCHMAN_SOCK: "/run/visto/sock" };
  const d = JSON.parse(run(["detect", "--watchman", "socket", "--root", root, "--home", homeOf(root)], shown));
  assert.match(d.applyCommand, / --watchman socket --socket "\/run\/visto\/sock"$/);
  assert.ok(d.files[0].diff.includes("/run/visto/sock"), "el diff enseña el socket");
  // En la terminal el entorno es otro: apply usa la ruta del comando, no la que detectaría ahora.
  const other = { PATH: bin, WATCHMAN_SOCK: "/run/otro/sock" };
  const a = JSON.parse(run(["apply", "--watchman", "socket", "--socket", "/run/visto/sock", "--root", root, "--home", homeOf(root)], other));
  assert.equal(a.socket, "/run/visto/sock", "apply dice qué socket escribió");
  assert.deepEqual(json(root, ".claude/settings.local.json").sandbox.network.allowUnixSockets, ["/run/visto/sock"]);
  assert.throws(() => run(["apply", "--socket", "/run/x", "--root", root, "--home", homeOf(root)], other), (e) => e.code === 2, "--socket sin --watchman socket");
  assert.throws(() => run(["apply", "--watchman", "socket", "--socket", "relativa/sock", "--root", root, "--home", homeOf(root)], other), (e) => e.code === 2);
});

test("el fichero local avisa de lo mismo que el global", () => {
  const root = project();
  write(root, ".claude/settings.local.json", JSON.stringify({
    permissions: { defaultMode: "bypassPermissions" },
    sandbox: { network: { allowAllUnixSockets: true }, filesystem: { allowWrite: ["~/x"], allowRead: ["~/y"] } },
  }));
  const notes = exec(root, ["detect"]).files[0].notes.join("\n");
  for (const key of ["defaultMode", "allowAllUnixSockets", "filesystem.allowWrite", "filesystem.allowRead"]) assert.ok(notes.includes(key), key);
});

test("los dos globales se leen aunque el proyecto tenga una sola herramienta", () => {
  const root = project({ tools: ["claude"] });
  write(homeOf(root), ".cursor/sandbox.json", JSON.stringify({ networkPolicy: { default: "allow" } }));
  const d = exec(root, ["detect"]);
  assert.deepEqual(d.files.map((f) => f.tool), ["claude"]);
  assert.deepEqual(d.globals.map((g) => g.tool), ["claude", "cursor"]);
  assert.deepEqual(d.globals[1].conflicts.map((c) => c.key), ["networkPolicy.default"]);
});
