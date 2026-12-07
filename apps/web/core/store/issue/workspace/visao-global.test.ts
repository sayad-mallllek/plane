/**
 * Filters and grouping for the "All tickets" views (11/23/2026).
 */
import { describe, expect, it } from "bun:test";
import { readAgrupamentoDaVisaoGlobal, readRichFiltersDaVisao } from "@/store/issue/workspace/visao-global";

const DO_MODELO = { state_id__in: "a,b" };

describe("readRichFiltersDaVisao", () => {
  // "All tickets" is a static view: the filter comes from the sector model or
  // from the bar, which already saved it before the view finished loading.
  // Clearing it here made the first search go out with no filter, while the chips were on screen.
  it("in the static view, keeps the filter the bar already applied", () => {
    expect(readRichFiltersDaVisao({ isVisaoEstatica: true, daVisaoSalva: undefined, atual: DO_MODELO })).toBe(
      DO_MODELO
    );
  });

  it("in the saved view, the filter stored in it applies", () => {
    const salvo = { priority__in: "high" };
    expect(readRichFiltersDaVisao({ isVisaoEstatica: false, daVisaoSalva: salvo, atual: DO_MODELO })).toBe(salvo);
  });
});

describe("readAgrupamentoDaVisaoGlobal", () => {
  // Grouped by state group, Em Análise, Em Desenvolvimento and Em Teste got
  // mixed into "In progress". Anyone who had that grouping saved now sees one
  // column per stage.
  it("swaps the grouping by state group for the one by stage", () => {
    expect(
      readAgrupamentoDaVisaoGlobal({ group_by: "state_detail.group", sub_group_by: "state_detail.group" })
    ).toEqual({ group_by: "state_detail.name", sub_group_by: "state_detail.name" });
  });

  it("the other groupings stay as they are", () => {
    expect(readAgrupamentoDaVisaoGlobal({ group_by: "priority", sub_group_by: null })).toEqual({
      group_by: "priority",
      sub_group_by: null,
    });
  });
});
