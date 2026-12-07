/**
 * Intersection between the filter restriction and each group's restriction.
 *
 * The grouped responses built the column with `{...where, stateId: <group
 * states>}` and, with that, ERASED the `stateId` the filter had imposed.
 * Filtering by "Triagem" returned `total_count: 23` and, next to it, "Em andamento
 * 1573" and "Concluído 49370": the screen seemed to ignore the filter entirely.
 */
import { describe, expect, it } from "bun:test";
import { restringirAoGrupo } from "@utils/filters";

describe("restringirAoGrupo", () => {
  it("without a filter on the field, the group restriction counts", () => {
    expect(restringirAoGrupo(undefined, "st-1")).toEqual({ in: ["st-1"] });
    expect(restringirAoGrupo(undefined, ["st-1", "st-2"])).toEqual({ in: ["st-1", "st-2"] });
  });

  it("keeps the filter: the column outside it stays empty", () => {
    const filtroTriagem = { in: ["triagem"] };
    expect(restringirAoGrupo(filtroTriagem, ["concluido-a", "concluido-b"])).toEqual({ in: [] });
  });

  it("the column inside the filter keeps only what both allow", () => {
    const filtro = { in: ["st-1", "st-2", "st-3"] };
    expect(restringirAoGrupo(filtro, ["st-2", "st-9"])).toEqual({ in: ["st-2"] });
  });

  it("a scalar filter (?project_id=) also restricts", () => {
    expect(restringirAoGrupo("proj-1", "proj-1")).toEqual({ in: ["proj-1"] });
    expect(restringirAoGrupo("proj-1", "proj-2")).toEqual({ in: [] });
  });

  it("a filter that already matches nothing keeps matching nothing", () => {
    expect(restringirAoGrupo({ in: [] }, ["st-1"])).toEqual({ in: [] });
  });

  it("a group without a list value is returned as it came", () => {
    expect(restringirAoGrupo({ in: ["st-1"] }, undefined)).toBeUndefined();
    expect(restringirAoGrupo({ in: ["st-1"] }, null)).toBeNull();
  });
});
