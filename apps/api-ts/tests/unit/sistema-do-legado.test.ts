/**
 * How a legacy system (`quality_site.sistemas`) becomes a Plane system
 * (tests for the new intranet 3, 18/11/2026):
 *
 *  - the legacy has two "Licitação", two "Recursos Humanos", two "Frotas"...:
 *    one desktop and one web. The intranet shows "(WEB)" next to the category 3 ones;
 *    here the indicator goes in the name itself: "Licitação Web".
 *  - all of them have status 1. The inactive ones are the fixed list the intranet
 *    hides in the system selector (funcoesAjaxTickets.php): in Plane they are
 *    archived.
 */
import { describe, expect, it } from "bun:test";
import {
  buildAjusteDoSistema,
  buildNomeDoSistema,
  isSistemaInativoNoLegado,
} from "@modules/project/sistema-do-legado.rules";

const sistema = (extra: Partial<Parameters<typeof buildNomeDoSistema>[0]>) => ({
  sistemas_id: 8,
  sistemas_nome: "Licitação",
  sistemas_apelido: "",
  categoria: 0,
  ...extra,
});

describe("buildNomeDoSistema", () => {
  it("a desktop system keeps the legacy name", () => {
    expect(buildNomeDoSistema(sistema({}))).toBe("Licitação");
  });

  it("a web system (category 3) gets 'Web' after the name", () => {
    expect(buildNomeDoSistema(sistema({ sistemas_id: 139, categoria: 3 }))).toBe("Licitação Web");
  });

  it("a name that already says web does not repeat", () => {
    expect(buildNomeDoSistema(sistema({ sistemas_nome: "Almoxarifado Web", categoria: 3 }))).toBe("Almoxarifado Web");
    expect(buildNomeDoSistema(sistema({ sistemas_nome: "Protocolo Web (descontinuado)", categoria: 3 }))).toBe(
      "Protocolo Web (descontinuado)"
    );
  });

  it("'Web' goes before the note in parentheses", () => {
    expect(buildNomeDoSistema(sistema({ sistemas_nome: "GED (descontinuado)", categoria: 3 }))).toBe(
      "GED Web (descontinuado)"
    );
  });

  it("the nickname, when it exists, is worth more than the name", () => {
    expect(buildNomeDoSistema(sistema({ sistemas_apelido: "Licitações e Contratos", categoria: 3 }))).toBe(
      "Licitações e Contratos Web"
    );
  });

  it("without a name or nickname, uses the legacy number", () => {
    expect(buildNomeDoSistema(sistema({ sistemas_nome: null, sistemas_apelido: null }))).toBe("Sistema 8");
  });

  it("respects the column size", () => {
    expect(buildNomeDoSistema(sistema({ sistemas_nome: "x".repeat(300), categoria: 3 })).length).toBe(255);
  });
});

describe("isSistemaInativoNoLegado", () => {
  it("the ten the intranet hides are inactive", () => {
    for (const id of [65, 12, 70, 55, 21, 22, 24, 103, 104, 105]) expect(isSistemaInativoNoLegado(id)).toBe(true);
  });

  it("the rest stay active", () => {
    expect(isSistemaInativoNoLegado(8)).toBe(false);
    expect(isSistemaInativoNoLegado(139)).toBe(false);
  });
});

describe("buildAjusteDoSistema (what was already imported)", () => {
  const agora = new Date("2026-11-19T12:00:00Z");

  it("a web system still with the import name gets the 'Web'", () => {
    expect(
      buildAjusteDoSistema({ name: "Licitação", archivedAt: null }, sistema({ sistemas_id: 139, categoria: 3 }), agora)
    ).toEqual({ name: "Licitação Web" });
  });

  it("an imported name with the legacy space ('Licitação ') is also fixed", () => {
    expect(
      buildAjusteDoSistema(
        { name: "Licitação ", archivedAt: null },
        sistema({ sistemas_id: 139, sistemas_nome: "Licitação ", categoria: 3 }),
        agora
      )
    ).toEqual({ name: "Licitação Web" });
  });

  it("a name changed by hand in Plane is not undone", () => {
    expect(
      buildAjusteDoSistema({ name: "Licitação Nuvem", archivedAt: null }, sistema({ categoria: 3 }), agora)
    ).toEqual({});
  });

  it("a system inactive in the legacy is archived", () => {
    expect(
      buildAjusteDoSistema(
        { name: "Mala Direta", archivedAt: null },
        sistema({ sistemas_id: 22, sistemas_nome: "Mala Direta" }),
        agora
      )
    ).toEqual({ archivedAt: agora });
  });

  it("already archived or already with the right name: nothing to do", () => {
    const arquivado = new Date("2026-01-01T00:00:00Z");
    expect(
      buildAjusteDoSistema(
        { name: "Mala Direta", archivedAt: arquivado },
        sistema({ sistemas_id: 22, sistemas_nome: "Mala Direta" }),
        agora
      )
    ).toEqual({});
    expect(buildAjusteDoSistema({ name: "Licitação Web", archivedAt: null }, sistema({ categoria: 3 }), agora)).toEqual(
      {}
    );
  });
});
