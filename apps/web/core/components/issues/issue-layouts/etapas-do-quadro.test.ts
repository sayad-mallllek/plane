/**
 * "All tickets" board by stage (11/23/2026). Each system has its own
 * id for the same stage, so the column is the NAME. Dragging saves the state with the
 * same name in the ticket's system.
 */
import { describe, expect, it } from "bun:test";
import {
  buildEtapasDoQuadro,
  findEstadoDaEtapa,
  readChavesDosGruposDoQuadro,
  readEtapasPermitidas,
} from "@/components/issues/issue-layouts/etapas-do-quadro";

const ESTADOS = [
  { id: "c1", name: "Concluído", group: "completed", sequence: 60000, project_id: "p1" },
  { id: "d1", name: "Em Desenvolvimento", group: "started", sequence: 50000, project_id: "p1" },
  { id: "d2", name: "Em Desenvolvimento", group: "started", sequence: 48000, project_id: "p2" },
  { id: "t1", name: "Triagem", group: "triage", sequence: 5000, project_id: "p1" },
  { id: "t2", name: "Triagem", group: "triage", sequence: 5000, project_id: "p2" },
];

describe("buildEtapasDoQuadro", () => {
  it("one column per name, in stage order, with Triage first", () => {
    expect(buildEtapasDoQuadro(ESTADOS).map((etapa) => etapa.nome)).toEqual([
      "Triagem",
      "Em Desenvolvimento",
      "Concluído",
    ]);
  });

  it("each column carries a state of the stage for the icon", () => {
    expect(buildEtapasDoQuadro(ESTADOS).find((etapa) => etapa.nome === "Triagem")?.estado.group).toBe("triage");
  });
});

describe("findEstadoDaEtapa", () => {
  it("the state with the same name in the ticket's system", () => {
    expect(findEstadoDaEtapa(ESTADOS, "p2", "Em Desenvolvimento")).toBe("d2");
    expect(findEstadoDaEtapa(ESTADOS, "p1", "Em Desenvolvimento")).toBe("d1");
  });

  it("system without the stage has nowhere to go", () => {
    expect(findEstadoDaEtapa(ESTADOS, "p2", "Concluído")).toBeUndefined();
  });
});

describe("readEtapasPermitidas", () => {
  const nomes: Record<string, string> = { d1: "Em Desenvolvimento", d2: "Em Desenvolvimento", t1: "Triagem" };

  it("the names of the stages the state filter lets through", () => {
    expect(readEtapasPermitidas(["d1", "d2", "t1"], (id) => nomes[id])).toEqual(["Em Desenvolvimento", "Triagem"]);
  });

  it("without a state filter, everything passes", () => {
    expect(readEtapasPermitidas(undefined, (id) => nomes[id])).toBeUndefined();
  });
});

describe("readChavesDosGruposDoQuadro", () => {
  it("the board by state group also has the Triage column, first", () => {
    expect(readChavesDosGruposDoQuadro(["backlog", "started"])).toEqual(["triage", "backlog", "started"]);
  });
});
