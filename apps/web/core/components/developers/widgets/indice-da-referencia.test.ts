/**
 * Side index and search of the widgets reference: pure, over the
 * `referencia.json` generated from the SDK. Run with `bun test core/components/developers`.
 */
import { describe, expect, it } from "bun:test";
import { buildIndice, isItemDaBusca } from "@/components/developers/widgets/indice-da-referencia";
import { referencia } from "@/components/developers/widgets/referencia";

describe("buildIndice", () => {
  it("lists the fixed sections and one item per hook, API and type", () => {
    const indice = buildIndice(referencia, "");
    const ids = indice.flatMap((secao) => [secao.id].concat(secao.itens.map((item) => item.id)));
    expect(ids).toEqual(expect.arrayContaining(["instalar", "tutorial", "manifesto", "permissoes", "hooks"]));
    expect(ids).toContain("hook-useWorkerItems");
    expect(ids).toContain("api-workerItemsApi");
    expect(ids).toContain("tipo-WidgetManifest");
  });

  it("the search keeps only the sections with matching items", () => {
    const indice = buildIndice(referencia, "useworker");
    expect(indice.map((secao) => secao.id)).toEqual(["hooks"]);
    expect(indice[0].itens.map((item) => item.titulo)).toEqual(["useWorkerItems", "useWorkerItem"]);
  });

  it("the search looks at the description and ignores accents", () => {
    const indice = buildIndice(referencia, "solicitacoes da triagem");
    expect(indice.flatMap((secao) => secao.itens.map((item) => item.titulo))).toContain("intakesApi");
  });
});

describe("isItemDaBusca", () => {
  it("without a search, everything shows", () => {
    expect(isItemDaBusca(["qualquer"], "")).toBe(true);
  });

  it("all the words must appear", () => {
    expect(isItemDaBusca(["useStats", "Visão geral do espaço"], "visao espaco")).toBe(true);
    expect(isItemDaBusca(["useStats", "Visão geral do espaço"], "visao chamado")).toBe(false);
  });
});
