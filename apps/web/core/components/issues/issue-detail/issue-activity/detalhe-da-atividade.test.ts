/**
 * Each line of the ticket activity shows who did it, the absolute date and time
 * and, on a stage change, from which stage to which (customer request, 10/23/2026).
 * Run with `bun test core/components/issues/issue-detail/issue-activity`.
 */
import { describe, expect, it } from "bun:test";
import { buildMudancaDeEtapa, formatDataHoraDaAtividade, readNomeDoAutor } from "./detalhe-da-atividade";

describe("formatDataHoraDaAtividade", () => {
  it("shows dd/mm/yyyy hh:mm in the browser time zone", () => {
    const instante = new Date(2026, 9, 3, 9, 5).toISOString();
    expect(formatDataHoraDaAtividade(instante)).toBe("03/10/2026 09:05");
  });

  it("without a date, shows nothing", () => {
    expect(formatDataHoraDaAtividade(undefined)).toBe("");
    expect(formatDataHoraDaAtividade("não é data")).toBe("");
  });
});

describe("buildMudancaDeEtapa", () => {
  it("shows the source stage and the destination one", () => {
    expect(buildMudancaDeEtapa({ old_value: "Triagem", new_value: "Em Análise" })).toBe("Triagem → Em Análise");
  });

  it("without the source stage saved, shows only the destination", () => {
    expect(buildMudancaDeEtapa({ old_value: null, new_value: "Em Análise" })).toBe("Em Análise");
    expect(buildMudancaDeEtapa({ old_value: "", new_value: "Em Análise" })).toBe("Em Análise");
  });
});

describe("readNomeDoAutor", () => {
  it("uses the full name", () => {
    expect(readNomeDoAutor({ first_name: "Ana", last_name: "Souza", display_name: "ana.souza" })).toBe("Ana Souza");
  });

  it("without a registered name, uses the display name", () => {
    expect(readNomeDoAutor({ first_name: "", last_name: "", display_name: "ana.souza" })).toBe("ana.souza");
  });

  it("without an author (system or portal action), does not invent a name", () => {
    expect(readNomeDoAutor(undefined)).toBe("");
  });
});
