/**
 * Sidebar pinning rule: which item appears on the bar and which stays in the
 * More menu, given what the person saved. Pure.
 * Run with `bun test core/components/workspace/sidebar`.
 */
import { describe, expect, it } from "bun:test";
import {
  ITENS_DO_ESPACO_NA_BARRA,
  ITENS_DO_MENU_MAIS,
  buildItensDaBarra,
  buildItensDoMenuMais,
  isItemFixadoNaBarra,
} from "./fixacao-na-barra";

const item = (key: string) => ({ key });

// What the bar showed for anyone who never touched the preferences.
const FIXADOS_DE_FABRICA = [
  "your_work",
  "drafts",
  "projects",
  "all-work-items",
  "global-intake",
  "visits",
  "contatos",
  "mural",
  "wiki",
  "ouvidoria",
  "denuncias",
  "curriculos",
  "pos-atendimento",
  "links-uteis",
  "reports",
];
const DESFIXADOS_DE_FABRICA = ["stickies", "chat", "views", "analytics", "archives"];

describe("isItemFixadoNaBarra", () => {
  it.each(FIXADOS_DE_FABRICA)("%s stays on the bar while the person does not change it", (chave) => {
    expect(isItemFixadoNaBarra(chave, {})).toBe(true);
  });

  it.each(DESFIXADOS_DE_FABRICA)("%s stays only in More while the person does not change it", (chave) => {
    expect(isItemFixadoNaBarra(chave, {})).toBe(false);
  });

  it.each(ITENS_DO_MENU_MAIS.map((i) => i.key))("%s obeys the saved choice in both directions", (chave) => {
    expect(isItemFixadoNaBarra(chave, { [chave]: { is_pinned: false, sort_order: 0 } })).toBe(false);
    expect(isItemFixadoNaBarra(chave, { [chave]: { is_pinned: true, sort_order: 0 } })).toBe(true);
  });

  it("the Home page stays on the bar even when unpinned", () => {
    expect(isItemFixadoNaBarra("home", { home: { is_pinned: false, sort_order: 0 } })).toBe(true);
  });

  it("a saved preference without the pinning field falls back to the item default", () => {
    expect(isItemFixadoNaBarra("mural", { mural: { sort_order: 3 } })).toBe(true);
    expect(isItemFixadoNaBarra("chat", { chat: { sort_order: 3 } })).toBe(false);
  });
});

describe("ITENS_DO_MENU_MAIS", () => {
  it("brings every catalog item, workspace and personal, except the Home page", () => {
    const esperadas = [...FIXADOS_DE_FABRICA, ...DESFIXADOS_DE_FABRICA];
    const chaves = ITENS_DO_MENU_MAIS.map((i) => i.key);
    expect(chaves).toHaveLength(esperadas.length);
    expect(new Set(chaves)).toEqual(new Set(esperadas));
  });
});

describe("ITENS_DO_ESPACO_NA_BARRA", () => {
  // Customer request (10/23/2026): Request/Triagem, All work items and Systems open the group.
  it("opens with triage, all work items and systems, in that order", () => {
    expect(ITENS_DO_ESPACO_NA_BARRA.slice(0, 3).map((i) => i.key)).toEqual([
      "global-intake",
      "all-work-items",
      "projects",
    ]);
  });

  it("keeps that order on the bar for anyone who never reordered", () => {
    const naBarra = buildItensDaBarra(ITENS_DO_ESPACO_NA_BARRA, {});
    expect(naBarra.slice(0, 4).map((i) => i.key)).toEqual(["global-intake", "all-work-items", "projects", "visits"]);
  });

  it("the order saved by the person beats the default order", () => {
    const naBarra = buildItensDaBarra(ITENS_DO_ESPACO_NA_BARRA, { mural: { is_pinned: true, sort_order: -1 } });
    expect(naBarra[0].key).toBe("mural");
  });
});

describe("buildItensDaBarra", () => {
  it("removes from the bar what the person unpinned and adds what they pinned", () => {
    const itens = [item("mural"), item("wiki"), item("chat")];
    const naBarra = buildItensDaBarra(itens, {
      wiki: { is_pinned: false, sort_order: 0 },
      chat: { is_pinned: true, sort_order: 0 },
    });
    expect(naBarra.map((i) => i.key)).toEqual(["mural", "chat"]);
  });

  it("sorts by the saved order and keeps the catalog one on ties", () => {
    const itens = [item("mural"), item("wiki"), item("contatos")];
    const naBarra = buildItensDaBarra(itens, { contatos: { is_pinned: true, sort_order: -10 } });
    expect(naBarra.map((i) => i.key)).toEqual(["contatos", "mural", "wiki"]);
  });
});

describe("buildItensDoMenuMais", () => {
  it("lists pinned first and unpinned after, each with the resolved state", () => {
    const itens = [item("chat"), item("mural"), item("wiki")];
    const mais = buildItensDoMenuMais(itens, { mural: { is_pinned: false, sort_order: 0 } });
    expect(mais.map((i) => [i.key, i.is_pinned])).toEqual([
      ["wiki", true],
      ["chat", false],
      ["mural", false],
    ]);
  });

  it("does not offer the Home page for unpinning", () => {
    expect(buildItensDoMenuMais([item("home"), item("mural")], {}).map((i) => i.key)).toEqual(["mural"]);
  });
});
