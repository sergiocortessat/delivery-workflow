// El script de comprobaciones: lectura de AGENTS.md y docs/ARCHITECTURE.md, ejecución en orden y veredictos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHECKS, DEFAULT_TIMEOUT, excerptLines, parseAgentsCommands, parseBoundaryCommand, run } from "../.apm/skills/delivery-workflow/scripts/checks.mjs";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", ".apm/skills/delivery-workflow/scripts/checks.mjs");

// Un repositorio temporal con su AGENTS.md y su docs/ARCHITECTURE.md.
function repo(agents, architecture) {
  const root = mkdtempSync(join(tmpdir(), "checks-"));
  execFileSync("git", ["init", "-q"], { cwd: root });
  writeFileSync(join(root, "AGENTS.md"), agents);
  mkdirSync(join(root, "docs"), { recursive: true });
  writeFileSync(join(root, "docs", "ARCHITECTURE.md"), architecture ?? "- Comando: no hay\n");
  return root;
}
const COMANDOS = ({ lint = "true", format = "true", tests = "true", install = "true" } = {}) => `# Proyecto

## Comandos

- Lint: ${lint}
- Formato: ${format}
- Tests: ${tests}
- Instalar: ${install}
`;
const cli = (root, ...args) => spawnSync("node", [SCRIPT, ...args], { cwd: root, encoding: "utf8" });

test("el script declara las cuatro comprobaciones y el tiempo máximo por defecto", () => {
  assert.deepEqual(CHECKS, ["lint", "format", "boundaries", "tests"]);
  assert.equal(DEFAULT_TIMEOUT, 600);
});

test("parseAgentsCommands lee las líneas de Comandos y no las de otras secciones", () => {
  const commands = parseAgentsCommands(`# Proyecto

## Comandos

- Lint: npm run lint
- Formato: no hay
- Tests:    npm test
- Instalar: npm ci

## Otro

- Lint: otra cosa
`);
  assert.deepEqual(commands, { lint: "npm run lint", format: "no hay", tests: "npm test" });
});

test("parseBoundaryCommand toma la primera línea Comando con un comando real", () => {
  const text = "# Arquitectura\n\n- Comando: Por decidir\n- Comando: no hay\n- Comando: uv run check\n- Comando: otra\n";
  assert.equal(parseBoundaryCommand(text), "uv run check");
  assert.equal(parseBoundaryCommand("# Arquitectura\n"), null);
  assert.equal(parseBoundaryCommand(""), null);
});

test("run ejecuta los cuatro en orden desde la raíz y no ejecuta Instalar", async () => {
  const root = repo(
    COMANDOS({
      lint: "echo lint >> orden.txt",
      format: "echo formato >> orden.txt",
      tests: "echo tests >> orden.txt",
      install: "echo instalar >> orden.txt",
    }),
    "- Comando: echo fronteras >> orden.txt\n",
  );
  const report = JSON.parse(await run(["run"], { cwd: root }));
  assert.equal(report.verdict, "pass");
  assert.deepEqual(report.commands.map((item) => item.name), CHECKS);
  for (const item of report.commands) {
    assert.equal(item.status, "pass");
    assert.equal(typeof item.duration, "number");
    assert.equal("lines" in item, false);
  }
  assert.equal(readFileSync(join(root, "orden.txt"), "utf8"), "lint\nformato\nfronteras\ntests\n");
  assert.equal(cli(root, "run").status, 0);
});

test("un lint que falla da fail, las últimas 20 líneas y salida 1", async () => {
  const command = 'i=1; while [ $i -le 25 ]; do echo "línea $i"; i=$((i+1)); done; exit 3';
  const root = repo(COMANDOS({ lint: command }), "- Comando: true\n");
  const report = JSON.parse(await run(["run"], { cwd: root }));
  assert.equal(report.verdict, "fail");
  const lint = report.commands.find((item) => item.name === "lint");
  assert.equal(lint.status, "fail");
  assert.deepEqual(lint.lines, Array.from({ length: 20 }, (_, i) => `línea ${i + 6}`));
  for (const item of report.commands.slice(1)) assert.equal(item.status, "pass");
  const result = cli(root, "run");
  assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout).verdict, "fail");
});

test("las líneas de un fallo van sin códigos de color", async () => {
  const command = "printf '\\033[31merror de lint\\033[0m\\n' >&2; exit 1";
  const root = repo(COMANDOS({ lint: command }));
  const report = JSON.parse(await run(["run"], { cwd: root }));
  const lint = report.commands.find((item) => item.name === "lint");
  assert.equal(lint.status, "fail");
  assert.deepEqual(lint.lines, ["error de lint"]);
});

test("un secreto en la salida queda redactado y su valor no se copia", async () => {
  const secret = `sk-${"a".repeat(24)}`;
  const root = repo(COMANDOS({ lint: `echo "token ${secret}" >&2; exit 1` }));
  const report = JSON.parse(await run(["run"], { cwd: root }));
  const lint = report.commands.find((item) => item.name === "lint");
  assert.deepEqual(lint.lines, ["[redactado: clave de API]"]);
  assert.equal(JSON.stringify(report).includes(secret), false);
});

test("excerptLines recorta a las últimas líneas y redacta una clave privada entera", () => {
  const key = "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----";
  assert.deepEqual(excerptLines(`\u001b[31mrojo\u001b[0m\n\n${key}\nx`), ["rojo", "[redactado: clave privada]", "x"]);
  assert.deepEqual(excerptLines(Array.from({ length: 25 }, (_, i) => `l ${i + 1}`).join("\n")), Array.from({ length: 20 }, (_, i) => `l ${i + 6}`));
});

test("sin comandos el veredicto global es none, con su mensaje, y sale con 0", async () => {
  const root = repo("# Proyecto\n\n## Comandos\n\n- Lint: no hay\n- Formato: no hay\n- Tests: no hay\n- Instalar: no hay\n");
  const report = JSON.parse(await run(["run"], { cwd: root }));
  assert.equal(report.verdict, "none");
  assert.equal(report.message, "sin comandos");
  assert.deepEqual(report.commands.map((item) => [item.name, item.status]), CHECKS.map((name) => [name, "missing"]));
  for (const item of report.commands) assert.equal(item.duration, 0);
  const result = cli(root, "run");
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).message, "sin comandos");
});

test("un AGENTS.md sin la sección Comandos o sin el formato nuevo también da none", async () => {
  const sinSeccion = repo("# Proyecto\n\nSin sección de comandos.\n");
  assert.equal(JSON.parse(await run(["run"], { cwd: sinSeccion })).verdict, "none");
  const sinFormato = repo("# Proyecto\n\n## Comandos\n\nnpm test\n");
  assert.equal(JSON.parse(await run(["run"], { cwd: sinFormato })).verdict, "none");
});

test("un comando que agota el tiempo da fail con el motivo tiempo agotado", async () => {
  const root = repo(COMANDOS({ tests: "sleep 5" }));
  const report = JSON.parse(await run(["run", "--timeout", "1"], { cwd: root }));
  assert.equal(report.verdict, "fail");
  const tests = report.commands.find((item) => item.name === "tests");
  assert.equal(tests.status, "fail");
  assert.deepEqual(tests.lines, ["tiempo agotado"]);
});

test("el formato en modo comprobación no cambia el árbol: git status igual antes y después", async () => {
  const root = repo(COMANDOS({ format: "node --check src.js" }));
  writeFileSync(join(root, "src.js"), "const x = 1;\n");
  const before = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
  const report = JSON.parse(await run(["run"], { cwd: root }));
  assert.equal(report.verdict, "pass");
  const after = execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
  assert.equal(after, before);
});

test("fronteras sin comando es missing y no falla el veredicto", async () => {
  const root = repo(COMANDOS(), "- Comando: Por decidir\n");
  const report = JSON.parse(await run(["run"], { cwd: root }));
  assert.equal(report.verdict, "pass");
  const boundaries = report.commands.find((item) => item.name === "boundaries");
  assert.equal(boundaries.status, "missing");
  assert.equal(boundaries.duration, 0);
});

test("--only ejecuta solo los nombrados y solo ellos cuentan para el veredicto", async () => {
  const root = repo(COMANDOS({ lint: "false", tests: "echo tests >> solo.txt" }));
  const report = JSON.parse(await run(["run", "--only", "tests"], { cwd: root }));
  assert.deepEqual(report.commands.map((item) => item.name), ["tests"]);
  assert.equal(report.verdict, "pass");
  const soloFronteras = JSON.parse(await run(["run", "--only", "boundaries"], { cwd: root }));
  assert.equal(soloFronteras.verdict, "none");
  assert.equal(soloFronteras.message, "sin comandos");
});

test("un error de uso sale con 2, nombra el problema en stderr y no ejecuta nada", async () => {
  const root = repo(COMANDOS({ tests: "echo ejecutado >> marca.txt" }));
  for (const args of [["comprobar"], ["run", "sorpresa"], ["run", "--only", "lint,install"], ["run", "--only"], ["run", "--timeout", "cero"], ["run", "--timeout"]]) {
    const result = cli(root, ...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.ok(result.stderr.trim(), args.join(" "));
    assert.equal(result.stdout.trim(), "", args.join(" "));
  }
  assert.equal(existsSync(join(root, "marca.txt")), false);
  await assert.rejects(run(["run", "--only", "nada"], { cwd: root }), (error) => error.code === 2);
});

test("un comando que no se puede lanzar es fail y su error va en las líneas", async () => {
  const root = repo(COMANDOS({ lint: "comando-que-no-existe-en-el-path" }));
  const report = JSON.parse(await run(["run"], { cwd: root }));
  assert.equal(report.verdict, "fail");
  const lint = report.commands.find((item) => item.name === "lint");
  assert.equal(lint.status, "fail");
  assert.ok(lint.lines.some((line) => /comando-que-no-existe-en-el-path/.test(line)));
  assert.equal(cli(root, "run").status, 1);
});
