/**
 * Home page widget preferences: reading what is saved
 * (new format and migration of the old format), validation of what the screen sends and
 * building the saved JSON without losing the rest of the preferences. No database.
 */
import { describe, expect, it } from "bun:test";
import { buildDisplayFilters, parsePreferencias, readPreferenciasSalvas } from "@modules/home/widgets.rules";

const capture = (run: () => unknown) => {
  try {
    run();
  } catch (erro) {
    return erro as { status: number; message: string; errors: { path: string; message: string }[] };
  }
  throw new Error("should have rejected");
};

describe("readPreferenciasSalvas", () => {
  it("with nothing saved returns an empty list (the screen uses the default layout)", () => {
    expect(readPreferenciasSalvas(undefined)).toEqual([]);
    expect(readPreferenciasSalvas({})).toEqual([]);
    expect(readPreferenciasSalvas({ quick_links: [] })).toEqual([]);
  });

  it("new format comes back in the stored order, renumbered from zero", () => {
    const lido = readPreferenciasSalvas({
      home_widgets: [
        { chave: "tarefas", ordem: 7, tamanho: "2/3", ligado: true },
        { chave: "mural", ordem: 2, tamanho: "1/1", ligado: false },
      ],
    });
    expect(lido).toEqual([
      { chave: "mural", ordem: 0, tamanho: "1/1", ligado: false },
      { chave: "tarefas", ordem: 1, tamanho: "2/3", ligado: true },
    ]);
  });

  it("invalid size becomes null (the widget uses its default) and an item without a key disappears", () => {
    const lido = readPreferenciasSalvas({
      home_widgets: [
        { chave: "perfil", ordem: 0, tamanho: "3/4", ligado: "sim" },
        { ordem: 1, tamanho: "1/3", ligado: true },
        { chave: "perfil", ordem: 2, tamanho: "1/3", ligado: true },
        "lixo",
      ],
    });
    expect(lido).toEqual([{ chave: "perfil", ordem: 0, tamanho: null, ligado: true }]);
  });

  it("migrates the old format: highest sort_order first, ligado comes from is_enabled, size stays at the default", () => {
    const lido = readPreferenciasSalvas({
      widget_preferences: {
        recents: { is_enabled: false, sort_order: 3 },
        my_work_items: { is_enabled: true, sort_order: 7 },
        quick_links: { sort_order: 4 },
      },
    });
    expect(lido).toEqual([
      { chave: "my_work_items", ordem: 0, tamanho: null, ligado: true },
      { chave: "quick_links", ordem: 1, tamanho: null, ligado: true },
      { chave: "recents", ordem: 2, tamanho: null, ligado: false },
    ]);
  });

  it("with both formats stored, the new one wins", () => {
    const lido = readPreferenciasSalvas({
      widget_preferences: { recents: { is_enabled: true, sort_order: 1 } },
      home_widgets: [{ chave: "mural", ordem: 0, tamanho: "1/1", ligado: true }],
    });
    expect(lido.map((w) => w.chave)).toEqual(["mural"]);
  });
});

describe("parsePreferencias", () => {
  it("accepts the list, sorts by the sent order, and renumbers", () => {
    const widgets = parsePreferencias({
      widgets: [
        { chave: "widget:0198c1d2-aaaa-7bbb-8ccc-123456789abc", ordem: 5, tamanho: "1/2", ligado: true },
        { chave: "mural", ordem: 1, tamanho: "1/1", ligado: false },
      ],
    });
    expect(widgets).toEqual([
      { chave: "mural", ordem: 0, tamanho: "1/1", ligado: false },
      { chave: "widget:0198c1d2-aaaa-7bbb-8ccc-123456789abc", ordem: 1, tamanho: "1/2", ligado: true },
    ]);
  });

  it("without the list, rejects on the widgets field", () => {
    const erro = capture(() => parsePreferencias({}));
    expect(erro.status).toBe(400);
    expect(erro.errors).toEqual([{ path: "widgets", message: "Send the list of widgets." }]);
  });

  it("each invalid field comes back with the item path", () => {
    const erro = capture(() =>
      parsePreferencias({
        widgets: [
          { chave: "mural", ordem: 0, tamanho: "3/4", ligado: true },
          { chave: "Tarefas Novas!", ordem: -1, tamanho: "1/3", ligado: "sim" },
          { chave: "mural", ordem: 2, tamanho: "1/3", ligado: true },
        ],
      })
    );
    expect(erro.status).toBe(400);
    expect(erro.errors.map((e) => e.path)).toEqual([
      "widgets[0].tamanho",
      "widgets[1].chave",
      "widgets[1].ordem",
      "widgets[1].ligado",
      "widgets[2].chave",
    ]);
    expect(erro.errors[0].message).toBe("Choose a size: 1/3, 1/2, 2/3 or full.");
    expect(erro.errors[4].message).toBe("This widget is already in the list.");
  });

  it("rejects a list that is too large", () => {
    const widgets = Array.from({ length: 101 }, (_, i) => ({ chave: `w${i}`, ordem: i, tamanho: "1/3", ligado: true }));
    expect(capture(() => parsePreferencias({ widgets })).errors[0].path).toBe("widgets");
  });
});

describe("buildDisplayFilters", () => {
  it("saves in the new format, deletes the old one and keeps the rest of the preferences", () => {
    const widgets = [{ chave: "mural", ordem: 0, tamanho: "1/1" as const, ligado: true }];
    expect(buildDisplayFilters({ quick_links: [{ id: "1" }], widget_preferences: { recents: {} } }, widgets)).toEqual({
      quick_links: [{ id: "1" }],
      home_widgets: widgets,
    });
    expect(buildDisplayFilters(null, widgets)).toEqual({ home_widgets: widgets });
  });
});
