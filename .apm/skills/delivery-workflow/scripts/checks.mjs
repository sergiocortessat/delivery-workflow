#!/usr/bin/env node
import { exec } from "node:child_process";
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { findSecret } from "../../issue-spec/scripts/issue-spec.mjs";

const launch = promisify(exec);

// Los cuatro que ejecuta el ciclo, en orden. «Instalar» se pregunta y se escribe, pero no se ejecuta.
export const CHECKS = ["lint", "format", "boundaries", "tests"];
// Segundos por comando: 10 minutos por defecto.
export const DEFAULT_TIMEOUT = 600;
// En un fallo, como mucho las últimas 20 líneas de la salida.
const LINES = 20;
// Los valores que dejan la comprobación sin comando.
const NO_COMMAND = ["", "no hay", "por decidir"];
const USAGE = "Uso: checks.mjs run [--only lint,format,boundaries,tests] [--timeout SEGUNDOS]";

export class ChecksError extends Error {
  constructor(message, code = 2) {
    super(message);
    this.code = code;
  }
}

function parseArgs(argv) {
  const [order, ...rest] = argv;
  if (order !== "run") throw new ChecksError(USAGE, 2);
  const options = { only: null, timeout: DEFAULT_TIMEOUT };
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--only") {
      const names = String(rest[++i] ?? "").split(",").map((name) => name.trim()).filter(Boolean);
      if (!names.length || names.some((name) => !CHECKS.includes(name))) {
        throw new ChecksError(`--only solo admite: ${CHECKS.join(",")}.`, 2);
      }
      options.only = [...new Set(names)];
    } else if (rest[i] === "--timeout") {
      const value = rest[++i];
      if (!/^\d+$/.test(String(value ?? "")) || Number(value) < 1) {
        throw new ChecksError("--timeout pide los segundos por comando, un número entero mayor que cero.", 2);
      }
      options.timeout = Number(value);
    } else {
      throw new ChecksError(USAGE, 2);
    }
  }
  return options;
}

// Las líneas de «## Comandos» del AGENTS.md: «no hay» y cualquier otro formato cuentan como «sin comando».
export function parseAgentsCommands(text) {
  const keys = { Lint: "lint", Formato: "format", Tests: "tests" };
  const commands = {};
  let inCommands = false;
  for (const line of String(text ?? "").replace(/\r\n/g, "\n").split("\n")) {
    if (/^## /.test(line)) inCommands = /^## Comandos[ \t]*$/.test(line);
    else if (inCommands) {
      const match = line.match(/^[ \t]*- (Lint|Formato|Tests):[ \t]*(.*)$/);
      if (match) commands[keys[match[1]]] = match[2].trim();
    }
  }
  return commands;
}

// La primera línea «- Comando:» de docs/ARCHITECTURE.md con un comando real de fronteras.
export function parseBoundaryCommand(text) {
  for (const line of String(text ?? "").replace(/\r\n/g, "\n").split("\n")) {
    const value = line.match(/^[ \t]*- Comando:[ \t]*(.*)$/)?.[1]?.trim();
    if (value && !NO_COMMAND.includes(value.toLowerCase())) return value;
  }
  return null;
}

function isCommand(value) {
  return value != null && !NO_COMMAND.includes(String(value).trim().toLowerCase());
}

async function readCheckCommands(root) {
  const read = async (path) => readFile(path, "utf8").catch(() => "");
  const agents = parseAgentsCommands(await read(join(root, "AGENTS.md")));
  const boundaries = parseBoundaryCommand(await read(join(root, "docs", "ARCHITECTURE.md")));
  return {
    lint: isCommand(agents.lint) ? agents.lint : null,
    format: isCommand(agents.format) ? agents.format : null,
    boundaries,
    tests: isCommand(agents.tests) ? agents.tests : null,
  };
}

const KEY_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/;
const KEY_END = /-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/;

// Una línea con un secreto se cambia por su tipo; una clave privada ocupa varias y se quita entera.
function redactSecrets(lines) {
  const result = [];
  let inside = false;
  for (const line of lines) {
    if (inside) inside = !KEY_END.test(line);
    else if (KEY_BEGIN.test(line)) {
      result.push("[redactado: clave privada]");
      inside = !KEY_END.test(line);
    } else {
      const kind = findSecret(line);
      result.push(kind ? `[redactado: ${kind}]` : line);
    }
  }
  return result;
}

// La salida de un comando que falla: sin colores, sin líneas vacías, sin secretos y solo las últimas líneas.
export function excerptLines(text, limit = LINES) {
  const lines = String(text ?? "")
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
    .split(/\r\n|\r|\n/)
    .filter((line) => line.trim());
  return redactSecrets(lines).slice(-limit);
}

async function executeCheck(name, command, { root, timeout }) {
  const started = Date.now();
  try {
    await launch(command, { cwd: root, timeout: timeout * 1000, maxBuffer: 8 * 1024 * 1024 });
    return { name, status: "pass", duration: Date.now() - started };
  } catch (error) {
    const duration = Date.now() - started;
    if (error.killed && error.signal === "SIGTERM" && error.code !== "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
      return { name, status: "fail", duration, lines: ["tiempo agotado"] };
    }
    const output = `${error.stdout ?? ""}\n${error.stderr ?? ""}`.trim();
    const lines = excerptLines(output || `No se pudo lanzar el comando: ${error.message}`);
    return { name, status: "fail", duration, lines };
  }
}

// La raíz del repositorio: de ahí se leen los ficheros y desde ahí se lanzan los comandos.
async function repoRoot(cwd) {
  try {
    return (await launch("git rev-parse --show-toplevel", { cwd })).stdout.trim();
  } catch {
    return cwd;
  }
}

// El JSON del ciclo: veredicto global y un resultado por comprobación elegida, en orden de ejecución.
export async function run(argv, { cwd = process.cwd() } = {}) {
  const options = parseArgs(argv);
  const root = await repoRoot(cwd);
  const commands = await readCheckCommands(root);
  const chosen = options.only ?? CHECKS;
  const results = [];
  for (const name of CHECKS) {
    if (!chosen.includes(name)) continue;
    const command = commands[name];
    results.push(
      command
        ? await executeCheck(name, command, { root, timeout: options.timeout })
        : { name, status: "missing", duration: 0 },
    );
  }
  const verdict = results.some((item) => item.status === "fail")
    ? "fail"
    : results.some((item) => item.status === "pass")
      ? "pass"
      : "none";
  const report =
    verdict === "none" ? { verdict, message: "sin comandos", commands: results } : { verdict, commands: results };
  return JSON.stringify(report, null, 2);
}

// Node da en import.meta.url la ruta real: la de la llamada puede pasar por un enlace simbólico.
if (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url) {
  run(process.argv.slice(2))
    .then((output) => {
      console.log(output);
      process.exitCode = JSON.parse(output).verdict === "fail" ? 1 : 0;
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = error.code ?? 1;
    });
}
