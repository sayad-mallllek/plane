/**
 * Home page widget grid: pure rules for order, size,
 * merging the catalog (native + installed) with what the person saved, and
 * migrating what came from the old format. Run with `bun test core/components/home`.
 */
import { describe, expect, it } from "bun:test";
import {
  buildAnuncioDaPosicao,
  buildChaveDeInstalado,
  buildLayoutPadrao,
  mergeLayout,
  moveWidget,
  moveWidgetAoLado,
  moveWidgetBy,
  normalizeTamanho,
  readIdDeInstalado,
  readManifestoDaHome,
  resolveLadoDaBorda,
  resolveVizinhoDoPasso,
  setLigado,
  setTamanho,
  toPreferencias,
  type TEntradaDoCatalogo,
  type TItemDaGrade,
} from "@/components/home/grade/grade-rules";

const CATALOGO: TEntradaDoCatalogo[] = [
  { chave: "mural", tamanhoPadrao: "1/1" },
  { chave: "meus_chamados", tamanhoPadrao: "2/3" },
  { chave: "perfil", tamanhoPadrao: "1/3" },
];

const chaves = (layout: TItemDaGrade[]) => layout.map((item) => item.chave);

describe("buildLayoutPadrao", () => {
  it("follows the catalog order, all on and at each widget's default size", () => {
    expect(buildLayoutPadrao(CATALOGO)).toEqual([
      { chave: "mural", tamanho: "1/1", ligado: true },
      { chave: "meus_chamados", tamanho: "2/3", ligado: true },
      { chave: "perfil", tamanho: "1/3", ligado: true },
    ]);
  });
});

describe("mergeLayout", () => {
  it("with nothing saved it is the default layout", () => {
    expect(mergeLayout(CATALOGO, [])).toEqual(buildLayoutPadrao(CATALOGO));
  });

  it("respects the order, the size and the off state the person saved", () => {
    const layout = mergeLayout(CATALOGO, [
      { chave: "perfil", ordem: 0, tamanho: "1/2", ligado: true },
      { chave: "mural", ordem: 1, tamanho: "1/1", ligado: false },
      { chave: "meus_chamados", ordem: 2, tamanho: "1/1", ligado: true },
    ]);
    expect(layout).toEqual([
      { chave: "perfil", tamanho: "1/2", ligado: true },
      { chave: "mural", tamanho: "1/1", ligado: false },
      { chave: "meus_chamados", tamanho: "1/1", ligado: true },
    ]);
  });

  it("new widget in the catalog goes at the end, on and at the default size", () => {
    const layout = mergeLayout(CATALOGO, [
      { chave: "perfil", ordem: 0, tamanho: "1/3", ligado: true },
      { chave: "mural", ordem: 1, tamanho: "1/1", ligado: true },
    ]);
    expect(layout.at(-1)).toEqual({ chave: "meus_chamados", tamanho: "2/3", ligado: true });
  });

  it("widget that no longer exists leaves the grid", () => {
    const layout = mergeLayout(CATALOGO, [
      { chave: "widget:apagado", ordem: 0, tamanho: "1/2", ligado: true },
      { chave: "mural", ordem: 1, tamanho: "1/1", ligado: true },
    ]);
    expect(chaves(layout)).toEqual(["mural", "meus_chamados", "perfil"]);
  });

  it("invalid or missing size goes back to the widget default", () => {
    const layout = mergeLayout(CATALOGO, [
      { chave: "mural", ordem: 0, tamanho: "3/4" as never, ligado: true },
      { chave: "perfil", ordem: 1, tamanho: null, ligado: true },
    ]);
    expect(layout[0].tamanho).toBe("1/1");
    expect(layout[1].tamanho).toBe("1/3");
  });

  it("old format migration: the old keys disappear and the person gets the default", () => {
    const layout = mergeLayout(CATALOGO, [
      { chave: "my_work_items", ordem: 0, tamanho: null, ligado: true },
      { chave: "recents", ordem: 1, tamanho: null, ligado: false },
    ]);
    expect(layout).toEqual(buildLayoutPadrao(CATALOGO));
  });

  it("repeated key counts once, the first by order", () => {
    const layout = mergeLayout(CATALOGO, [
      { chave: "perfil", ordem: 3, tamanho: "1/1", ligado: true },
      { chave: "perfil", ordem: 0, tamanho: "1/3", ligado: false },
    ]);
    expect(layout.filter((item) => item.chave === "perfil")).toEqual([
      { chave: "perfil", tamanho: "1/3", ligado: false },
    ]);
    expect(layout[0].chave).toBe("perfil");
  });
});

describe("normalizeTamanho", () => {
  it("accepts the four fractions and replaces the rest with the default", () => {
    expect(normalizeTamanho("1/2", "1/3")).toBe("1/2");
    expect(normalizeTamanho("1/1", "1/3")).toBe("1/1");
    expect(normalizeTamanho("50%", "1/3")).toBe("1/3");
    expect(normalizeTamanho(undefined, "2/3")).toBe("2/3");
  });
});

describe("reordenar", () => {
  const layout = buildLayoutPadrao(CATALOGO);

  it("moveWidget takes it to the requested position, within the limits", () => {
    expect(chaves(moveWidget(layout, "perfil", 0))).toEqual(["perfil", "mural", "meus_chamados"]);
    expect(chaves(moveWidget(layout, "mural", 99))).toEqual(["meus_chamados", "perfil", "mural"]);
    expect(chaves(moveWidget(layout, "mural", -3))).toEqual(chaves(layout));
  });

  it("moveWidgetBy moves one slot to each side (arrows and keyboard)", () => {
    expect(chaves(moveWidgetBy(layout, "meus_chamados", -1))).toEqual(["meus_chamados", "mural", "perfil"]);
    expect(chaves(moveWidgetBy(layout, "meus_chamados", 1))).toEqual(["mural", "perfil", "meus_chamados"]);
  });

  it("moveWidgetAoLado drops before or after the target (drag and drop)", () => {
    expect(chaves(moveWidgetAoLado(layout, "perfil", "mural", "antes"))).toEqual(["perfil", "mural", "meus_chamados"]);
    expect(chaves(moveWidgetAoLado(layout, "mural", "perfil", "depois"))).toEqual(["meus_chamados", "perfil", "mural"]);
    expect(chaves(moveWidgetAoLado(layout, "mural", "meus_chamados", "antes"))).toEqual(chaves(layout));
  });

  it("unknown key does not touch the grid", () => {
    expect(moveWidget(layout, "nada", 0)).toEqual(layout);
    expect(moveWidgetAoLado(layout, "mural", "nada", "antes")).toEqual(layout);
  });
});

describe("keyboard and drop among the visible ones", () => {
  const visiveis = buildLayoutPadrao(CATALOGO);

  it("previous and next point to the visible neighbor; at the ends there is nowhere to go", () => {
    expect(resolveVizinhoDoPasso(visiveis, "meus_chamados", "anterior")).toEqual({ alvo: "mural", lado: "antes" });
    expect(resolveVizinhoDoPasso(visiveis, "meus_chamados", "proximo")).toEqual({ alvo: "perfil", lado: "depois" });
    expect(resolveVizinhoDoPasso(visiveis, "mural", "anterior")).toBeNull();
    expect(resolveVizinhoDoPasso(visiveis, "perfil", "proximo")).toBeNull();
  });

  it("first and last go to the ends", () => {
    expect(resolveVizinhoDoPasso(visiveis, "perfil", "primeiro")).toEqual({ alvo: "mural", lado: "antes" });
    expect(resolveVizinhoDoPasso(visiveis, "mural", "ultimo")).toEqual({ alvo: "perfil", lado: "depois" });
    expect(resolveVizinhoDoPasso(visiveis, "mural", "primeiro")).toBeNull();
  });

  it("top or left edge is before; bottom or right is after", () => {
    expect(resolveLadoDaBorda("top")).toBe("antes");
    expect(resolveLadoDaBorda("left")).toBe("antes");
    expect(resolveLadoDaBorda("bottom")).toBe("depois");
    expect(resolveLadoDaBorda("right")).toBe("depois");
    expect(resolveLadoDaBorda(null)).toBe("depois");
  });
});

describe("tamanho e ligado", () => {
  const layout = buildLayoutPadrao(CATALOGO);

  it("setTamanho changes only the requested widget", () => {
    expect(setTamanho(layout, "perfil", "1/2")[2]).toEqual({ chave: "perfil", tamanho: "1/2", ligado: true });
    expect(setTamanho(layout, "perfil", "1/2")[0]).toBe(layout[0]);
  });

  it("setLigado turns off without moving the widget", () => {
    const desligado = setLigado(layout, "mural", false);
    expect(desligado[0]).toEqual({ chave: "mural", tamanho: "1/1", ligado: false });
    expect(chaves(desligado)).toEqual(chaves(layout));
  });
});

describe("toPreferencias", () => {
  it("numbers the order by position and keeps those not in the catalog now at the end", () => {
    const layout = moveWidget(buildLayoutPadrao(CATALOGO), "perfil", 0);
    expect(toPreferencias(layout, [{ chave: "widget:fora-do-ar", ordem: 0, tamanho: "1/2", ligado: true }])).toEqual([
      { chave: "perfil", ordem: 0, tamanho: "1/3", ligado: true },
      { chave: "mural", ordem: 1, tamanho: "1/1", ligado: true },
      { chave: "meus_chamados", ordem: 2, tamanho: "2/3", ligado: true },
      { chave: "widget:fora-do-ar", ordem: 3, tamanho: "1/2", ligado: true },
    ]);
  });
});

describe("widgets instalados", () => {
  it("the key of an installed one is widget:<id>, and the id comes back from it", () => {
    expect(buildChaveDeInstalado("abc-123")).toBe("widget:abc-123");
    expect(readIdDeInstalado("widget:abc-123")).toBe("abc-123");
    expect(readIdDeInstalado("mural")).toBeNull();
  });

  it("the manifest gives title and default size; without them, the name and half width", () => {
    expect(readManifestoDaHome({ title: "Fila", defaultSize: "2/3" }, "Fila do suporte")).toEqual({
      titulo: "Fila",
      tamanhoPadrao: "2/3",
    });
    expect(readManifestoDaHome({ defaultSize: "3/4", title: 42 }, "Fila do suporte")).toEqual({
      titulo: "Fila do suporte",
      tamanhoPadrao: "1/2",
    });
    expect(readManifestoDaHome(null, "Fila do suporte").tamanhoPadrao).toBe("1/2");
  });
});

describe("buildAnuncioDaPosicao", () => {
  it("tells the screen reader where the widget ended up", () => {
    expect(buildAnuncioDaPosicao("Tarefas", 1, 7)).toBe("Tarefas moved to position 2 of 7.");
  });
});
