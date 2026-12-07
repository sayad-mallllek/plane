/**
 * Which sector the issue is in: the urgent strip and the lists show it, so
 * whoever opened it knows who holds the request. Everything comes from the Roles
 * matrix (transitions and actions), no fixed sector list. Pure, no database.
 */
import { describe, expect, it } from "bun:test";
import {
  buildDonosPorEtapa,
  buildSetorDoChamado,
  findSetorDaTriagem,
  type FuncaoDoEspaco,
} from "@modules/urgentes/setor-do-chamado.rules";

const ATENDIMENTO: FuncaoDoEspaco = { id: "a", name: "Atendimento", level: 6, permissions: ["intake.create"] };
const QUALIDADE: FuncaoDoEspaco = { id: "q", name: "Qualidade", level: 8, permissions: ["intake.review"] };
const TI: FuncaoDoEspaco = { id: "t", name: "TI", level: 12, permissions: [] };
const ADMIN: FuncaoDoEspaco = { id: "z", name: "Administrador", level: 20, permissions: ["intake.review"] };
const FUNCOES = [ATENDIMENTO, QUALIDADE, TI, ADMIN];

const DONOS = buildDonosPorEtapa(
  [
    { fromStateName: "Em Análise", roleId: "q" },
    { fromStateName: "Em Análise", roleId: "t" },
    { fromStateName: "Em Desenvolvimento", roleId: "t" },
    { fromStateName: "Em Teste", roleId: "q" },
    { fromStateName: "", roleId: "a" },
    { fromStateName: "Em Teste", roleId: "sumiu" },
  ],
  FUNCOES
);

const contexto = { donosPorEtapa: DONOS, setorDaTriagem: findSetorDaTriagem(FUNCOES) };

describe("findSetorDaTriagem", () => {
  it("is the most specific role that triages: the lowest level with intake.review", () => {
    expect(findSetorDaTriagem(FUNCOES)).toBe("Qualidade");
  });

  it("nobody triages: no sector", () => {
    expect(findSetorDaTriagem([ATENDIMENTO, TI])).toBeNull();
  });
});

describe("buildDonosPorEtapa", () => {
  it("the stage owner is whoever can leave it; a transition from a deleted role is left out", () => {
    expect(DONOS.get("Em Análise")).toEqual(["Qualidade", "TI"]);
    expect(DONOS.get("Em Teste")).toEqual(["Qualidade"]);
  });
});

describe("buildSetorDoChamado", () => {
  it("in intake it is the sector that triages, even with the agent as assignee", () => {
    const chamado = { etapa: "Triagem", grupo: "triage", setoresDosResponsaveis: ["Atendimento"] };
    expect(buildSetorDoChamado(chamado, contexto)).toBe("Qualidade");
  });

  it("with an assignee from a sector that owns the stage, it is their sector", () => {
    const chamado = { etapa: "Em Análise", grupo: "started", setoresDosResponsaveis: ["Atendimento", "TI"] };
    expect(buildSetorDoChamado(chamado, contexto)).toBe("TI");
  });

  it("without an assignee who owns the stage, it is the stage owners", () => {
    const chamado = { etapa: "Em Análise", grupo: "started", setoresDosResponsaveis: ["Atendimento"] };
    expect(buildSetorDoChamado(chamado, contexto)).toBe("Qualidade / TI");
  });

  it("stage without an owner in the matrix: the assignees' sector, or none", () => {
    expect(
      buildSetorDoChamado({ etapa: "Pendências", grupo: "backlog", setoresDosResponsaveis: ["TI", "TI"] }, contexto)
    ).toBe("TI");
    expect(
      buildSetorDoChamado({ etapa: "Pendências", grupo: "backlog", setoresDosResponsaveis: [] }, contexto)
    ).toBeNull();
  });
});
