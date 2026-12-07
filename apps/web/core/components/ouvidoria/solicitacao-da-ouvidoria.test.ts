/**
 * The "Solicitação" block of each ombudsman record: the process when the
 * request already exists, the create button for whoever has the action, nothing
 * for the rest. Run with `bun test core/components/ouvidoria`.
 */
import { describe, expect, it } from "bun:test";
import { readBlocoDaSolicitacao } from "@/components/ouvidoria/solicitacao-da-ouvidoria";

const solicitacao = {
  issue_id: "c1",
  project_id: "p1",
  numero: "SIART · SIART-1",
  titulo: "Reclamação",
  situacao: "No atendimento",
  etapa: "Triagem",
  atendente: "u1",
  processo: [],
};

describe("readBlocoDaSolicitacao", () => {
  it("with the request, shows the process (for whoever reads, even without create permission)", () => {
    expect(readBlocoDaSolicitacao({ solicitacao, canCriar: false })).toBe("processo");
  });

  it("without the request, whoever can, creates", () => {
    expect(readBlocoDaSolicitacao({ solicitacao: null, canCriar: true })).toBe("criar");
  });

  it("without the request and without the action, nothing", () => {
    expect(readBlocoDaSolicitacao({ solicitacao: null, canCriar: false })).toBe("nada");
  });
});
