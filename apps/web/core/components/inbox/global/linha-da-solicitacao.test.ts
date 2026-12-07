/**
 * Each row of the global request list: number, entity and where the request
 * is. Run with `bun test core/components/inbox/global`.
 */
import { describe, expect, it } from "bun:test";
import { buildLinhaDaSolicitacao } from "@/components/inbox/global/linha-da-solicitacao";

describe("buildLinhaDaSolicitacao", () => {
  it("annual number, system name with the number, entity and stage with department", () => {
    const linha = buildLinhaDaSolicitacao({
      project: { identifier: "ALMOXA", name: "Almoxarifado" },
      issue: { sequence_id: 11, ticket_number: "12-2026", state_name: "Em Análise" },
      entity: { name: "Prefeitura de Teste" },
      setor: "Qualidade",
    });
    expect(linha).toEqual({
      numero: "12-2026",
      noSistema: "Almoxarifado · ALMOXA-11",
      entidade: "Prefeitura de Teste",
      ondeEsta: "Em Análise · Qualidade",
    });
  });

  it("without annual number, entity or stage, shows what there is", () => {
    expect(
      buildLinhaDaSolicitacao({
        project: { identifier: "ALMOXA" },
        issue: { sequence_id: 3 },
        entity: null,
        setor: null,
      })
    ).toEqual({ numero: null, noSistema: "ALMOXA-3", entidade: null, ondeEsta: null });
  });
});
