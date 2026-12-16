import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pendingDocs, ragLineValue, ragLine } from "../.apm/skills/check-status/scripts/rag-status.mjs";
import { projectDocFiles } from "../.apm/skills/setup-docs-rag/scripts/setup-docs-rag.mjs";

const write = (root, file, text) => {
  mkdirSync(join(root, file, ".."), { recursive: true });
  writeFileSync(join(root, file), typeof text === "string" ? text : JSON.stringify(text));
};
// La huella por fichero del inventario: el texto con los CRLF ya normalizados.
const digest = (text) => createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
const up = { qdrant: { ok: true, detail: "Qdrant responde." }, ollama: { ok: true, detail: "Ollama responde." } };
const down = (detail) => ({ ok: false, detail });
const okRun = async () => ({ ok: true, out: "NAME ID\nnomic-embed-text:latest x" });
const okFetch = async () => ({ ok: true });

test("ragLineValue: al día, N documentos sin reindexar y apagado con lo que falta", () => {
  assert.equal(ragLineValue({ pending: 0, services: up }), "al día");
  assert.equal(ragLineValue({ pending: 1, services: up }), "1 documento sin reindexar");
  assert.equal(ragLineValue({ pending: 2, services: up }), "2 documentos sin reindexar");
  assert.equal(ragLineValue({ pending: 3, services: { qdrant: down("Qdrant no responde en http://localhost:6333."), ollama: up.ollama } }), "apagado (Qdrant no responde en http://localhost:6333.)");
  assert.equal(ragLineValue({ pending: 1, services: { qdrant: down("Qdrant no responde."), ollama: down("Ollama no responde.") } }), "apagado (Qdrant no responde. Ollama no responde.)");
});

test("pendingDocs cuenta los cambiados y los nuevos, y sin paquete project no hay pendientes", () => {
  const root = mkdtempSync(join(tmpdir(), "ragline-"));
  write(root, "README.md", "# Demo\n");
  write(root, "docs/uno.md", "# Uno\n");
  write(root, "docs/nuevo.md", "# Nuevo\n");
  const inv = { packages: { "project:x": { package: "x", ecosystem: "project", status: "indexed", files: { "README.md": digest("# Distinto\n"), "docs/uno.md": digest("# Uno\n") } } } };
  // README cambió y docs/nuevo.md no está en el inventario: dos pendientes.
  assert.equal(pendingDocs(root, projectDocFiles(root), inv), 2);
  // Un fichero borrado también cuenta: quedaba en el inventario y ya no está.
  rmSync(join(root, "docs/uno.md"));
  assert.equal(pendingDocs(root, projectDocFiles(root), inv), 3, "el borrado cuenta como pendiente");
  // Sin paquete project indexado (--no-project): no hay nada de él que vigilar.
  const sinProyecto = { packages: { "npm:react": { package: "react", ecosystem: "npm", status: "indexed" } } };
  assert.equal(pendingDocs(root, projectDocFiles(root), sinProyecto), 0);
});

test("ragLine con dobles: al día, N documentos sin reindexar, apagado y sin inventario", async () => {
  const root = mkdtempSync(join(tmpdir(), "ragline-"));
  write(root, "README.md", "# Demo\n");
  // Sin .docs-rag no hay línea: lo dice y no lanza (RF-23: la línea solo existe con RAG).
  assert.match(await ragLine({ root, run: okRun, fetchImpl: okFetch }), /^no se pudo comprobar: falta \.docs-rag\/inventory\.json/);
  write(root, ".docs-rag/inventory.json", {
    collection: "docs_v2_x",
    updated: "hoy",
    packages: { "project:x": { package: "x", ecosystem: "project", status: "indexed", chunks: 1, files: { "README.md": digest("# Demo\n") } } },
  });
  assert.equal(await ragLine({ root, run: okRun, fetchImpl: okFetch }), "al día");
  write(root, "README.md", "# Demo editado\n");
  assert.equal(await ragLine({ root, run: okRun, fetchImpl: okFetch }), "1 documento sin reindexar");
  write(root, "docs/otro.md", "# Otro\n");
  assert.equal(await ragLine({ root, run: okRun, fetchImpl: okFetch }), "2 documentos sin reindexar");
  // Qdrant u Ollama caídos: apagado, con lo que falta (RF-23).
  assert.equal(await ragLine({ root, run: okRun, fetchImpl: async () => ({ ok: false }) }), "apagado (Qdrant no responde en http://localhost:6333.)");
  assert.equal(await ragLine({ root, run: async () => ({ ok: false, out: "" }), fetchImpl: okFetch }), "apagado (Ollama no responde.)");
});
