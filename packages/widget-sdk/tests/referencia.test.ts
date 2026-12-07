/**
 * The developer page reference is generated from code. These tests
 * fail when a public export is left out, when JSDoc is missing, and when the
 * committed `referencia.json` is stale (run `bun run referencia`).
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import * as sdk from "../src/index";
import { WIDGET_PERMISSIONS } from "../src/contrato";
import { buildReferencia } from "../scripts/gerar-referencia";

const RAIZ = path.resolve(import.meta.dir, "..");
const referencia = buildReferencia();

/** `export type { A, B }` from the index, read from the syntax tree (independent of the generator). */
function readExportsDeTipo(): string[] {
  const arquivo = path.join(RAIZ, "src/index.ts");
  const fonte = ts.createSourceFile(arquivo, readFileSync(arquivo, "utf8"), ts.ScriptTarget.Latest);
  return fonte.statements
    .filter((s): s is ts.ExportDeclaration => ts.isExportDeclaration(s) && s.isTypeOnly)
    .flatMap((s) => (s.exportClause && ts.isNamedExports(s.exportClause) ? s.exportClause.elements : []))
    .map((e) => e.name.text);
}

const nomesDocumentados = () => [
  ...referencia.funcoes.map((f) => f.nome),
  ...referencia.hooks.map((h) => h.nome),
  ...referencia.apis.map((a) => a.nome),
  ...referencia.tipos.map((t) => t.nome),
  ...referencia.constantes.map((c) => c.nome),
];

describe("export coverage", () => {
  it("every value export of the package is in the reference", () => {
    const faltando = Object.keys(sdk).filter((nome) => !nomesDocumentados().includes(nome));
    expect(faltando).toEqual([]);
  });

  it("every type export of the package is in the reference", () => {
    const faltando = readExportsDeTipo().filter((nome) => !nomesDocumentados().includes(nome));
    expect(faltando).toEqual([]);
  });

  it("the reference export list is exactly the package's", () => {
    const esperado = [...Object.keys(sdk), ...readExportsDeTipo()].toSorted();
    expect(referencia.exports).toEqual(esperado);
  });
});

describe("descriptions coming from JSDoc", () => {
  it("no export is left without a description", () => {
    const todos = [
      ...referencia.funcoes,
      ...referencia.hooks,
      ...referencia.apis,
      ...referencia.tipos,
      ...referencia.constantes,
    ];
    expect(todos.filter((item) => !item.descricao).map((item) => item.nome)).toEqual([]);
  });

  it("every hook and every API method has an example, return, and described parameters", () => {
    const funcoes = [...referencia.funcoes, ...referencia.hooks, ...referencia.apis.flatMap((a) => a.metodos)];
    const incompletas = funcoes.filter(
      (f) => !f.descricao || !f.exemplo || !f.retorno.tipo || f.parametros.some((p) => !p.descricao)
    );
    expect(incompletas.map((f) => f.nome)).toEqual([]);
  });

  it("every field of an exported type has a description", () => {
    const semDescricao = referencia.tipos.flatMap((t) =>
      t.campos.filter((c) => !c.descricao).map((c) => `${t.nome}.${c.nome}`)
    );
    expect(semDescricao).toEqual([]);
  });

  it("the hook carries the permission it requires", () => {
    const useWorkerItems = referencia.hooks.find((h) => h.nome === "useWorkerItems");
    expect(useWorkerItems?.permissao).toBe("worker-items.read");
    expect(useWorkerItems?.assinatura).toContain("WorkerItemFilters");
  });
});

describe("manifest, permissions, and contract", () => {
  it("the manifest lists the WidgetManifest fields with the right required flag", () => {
    const campos = Object.fromEntries(referencia.manifesto.campos.map((c) => [c.nome, c.obrigatorio]));
    expect(campos).toEqual({
      name: true,
      version: true,
      author: true,
      entry: true,
      description: false,
      permissions: false,
      title: false,
      defaultSize: false,
    });
  });

  it("each permission says what it unlocks and which APIs and hooks use it", () => {
    expect(referencia.permissoes.map((p) => p.chave)).toEqual(Object.keys(WIDGET_PERMISSIONS));
    const workerItems = referencia.permissoes.find((p) => p.chave === "worker-items.read");
    expect(workerItems?.usadaPor).toEqual(expect.arrayContaining(["workerItemsApi", "useWorkerItems"]));
  });

  it("lifecycle, events, errors, and limits come from the contract", () => {
    expect(referencia.cicloDeVida.map((e) => e.etapa)).toEqual([
      "envio",
      "carregar",
      "montar",
      "atualizar",
      "desmontar",
    ]);
    expect(referencia.eventos.map((e) => e.nome)).toEqual(["widget:notification", "widget:ui"]);
    expect(referencia.erros.map((e) => e.status)).toContain(403);
    expect(referencia.limites.find((l) => l.nome === "zipMaxBytes")?.valor).toBe(10 * 1024 * 1024);
  });
});

describe("committed referencia.json", () => {
  it("matches what the generator produces now", () => {
    const versionado = JSON.parse(readFileSync(path.join(RAIZ, "referencia.json"), "utf8"));
    expect(versionado).toEqual(referencia);
  });
});
