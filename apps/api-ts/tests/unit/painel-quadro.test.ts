/**
 * Columns of the IT and Quality TV panel: default mapping, count with
 * percentage, urgent tickets, the filter the DAO uses and the validation of the
 * configuration saved by the workspace. Pure, no database.
 */
import { describe, expect, it } from "bun:test";
import {
  COLUNAS_PADRAO,
  buildFiltroDoQuadro,
  buildQuadro,
  parseColunasDoPainel,
  readColunasDoPainel,
  type ChamadoDoQuadro,
} from "@modules/painel-tv/quadro/colunas";

const AGORA = new Date("2026-09-22T12:00:00.000Z");

const chamado = (over: Partial<ChamadoDoQuadro> = {}): ChamadoDoQuadro => ({
  id: crypto.randomUUID(),
  etapa: "A Fazer",
  grupo: "unstarted",
  prioridade: "medium",
  temResponsavel: false,
  concluidoEm: null,
  ...over,
});

describe("panel columns", () => {
  it("the IT default reproduces the legacy panel: Pending, Assigned, In development, Completed and Sent", () => {
    expect(COLUNAS_PADRAO.ti.map((c) => c.chave)).toEqual([
      "pendente",
      "atribuido",
      "em_desenvolvimento",
      "concluido",
      "enviado",
    ]);
    expect(COLUNAS_PADRAO.ti[0]).toMatchObject({ rotulo: "Pending", responsavel: "sem" });
    expect(COLUNAS_PADRAO.ti[1]).toMatchObject({ rotulo: "Assigned", responsavel: "com" });
  });

  it("the Quality default reproduces Verify, Analyze, Validate and Validated", () => {
    expect(COLUNAS_PADRAO.qualidade.map((c) => c.chave)).toEqual(["verificar", "analisar", "homologar", "homologado"]);
    expect(COLUNAS_PADRAO.qualidade.map((c) => c.etapas[0])).toEqual([
      "Triagem",
      "Em Análise",
      "Em Teste",
      "Concluído",
    ]);
  });

  it("separates pending from assigned by the assignee", () => {
    const quadro = buildQuadro(COLUNAS_PADRAO.ti, [chamado(), chamado({ temResponsavel: true })], AGORA);
    expect(quadro.colunas[0]!.total).toBe(1);
    expect(quadro.colunas[1]!.total).toBe(1);
  });

  it("each ticket goes into a single column, the first that matches", () => {
    const quadro = buildQuadro(COLUNAS_PADRAO.qualidade, [chamado({ etapa: "Em Teste", grupo: "started" })], AGORA);
    expect(quadro.colunas.map((c) => c.total)).toEqual([0, 0, 1, 0]);
  });

  it("percentage only over the columns that count toward the total (the legacy does not add up Validated)", () => {
    const emTeste = Array.from({ length: 3 }, () => chamado({ etapa: "Em Teste", grupo: "started" }));
    const naTriagem = chamado({ etapa: "Triagem", grupo: "triage" });
    const concluido = chamado({ etapa: "Concluído", grupo: "completed", concluidoEm: AGORA });
    const quadro = buildQuadro(COLUNAS_PADRAO.qualidade, [...emTeste, naTriagem, concluido], AGORA);
    expect(quadro.total).toBe(4);
    expect(quadro.colunas[0]).toMatchObject({ chave: "verificar", total: 1, percentual: 25 });
    expect(quadro.colunas[2]).toMatchObject({ chave: "homologar", total: 3, percentual: 75 });
    expect(quadro.colunas[3]).toMatchObject({ chave: "homologado", total: 1, percentual: null });
  });

  it("completed column only shows what finished within the configured window", () => {
    const recente = chamado({ etapa: "Concluído", grupo: "completed", concluidoEm: new Date("2026-09-20T12:00:00Z") });
    const antigo = chamado({ etapa: "Concluído", grupo: "completed", concluidoEm: new Date("2026-08-01T12:00:00Z") });
    const semData = chamado({ etapa: "Concluído", grupo: "completed", concluidoEm: null });
    const quadro = buildQuadro(COLUNAS_PADRAO.qualidade, [recente, antigo, semData], AGORA);
    expect(quadro.colunas[3]!.chamados.map((c) => c.id)).toEqual([recente.id]);
  });

  it("a ticket in a stage no column wants is left out", () => {
    const quadro = buildQuadro(COLUNAS_PADRAO.qualidade, [chamado({ etapa: "Cancelado", grupo: "cancelled" })], AGORA);
    expect(quadro.total).toBe(0);
  });

  it("urgent tickets leave the open columns, and the alert ignores the completed ones", () => {
    const parado = chamado({ etapa: "Triagem", grupo: "triage", prioridade: "urgent" });
    const entregue = chamado({
      etapa: "Concluído",
      grupo: "completed",
      prioridade: "urgent",
      concluidoEm: AGORA,
    });
    const quadro = buildQuadro(COLUNAS_PADRAO.qualidade, [parado, entregue], AGORA);
    expect(quadro.urgentes.map((c) => c.id)).toEqual([parado.id]);
  });

  it("in IT, an urgent ticket already in Concluído (validation) does not trigger the alert; in Quality it does", () => {
    const emDesenvolvimento = chamado({ etapa: "Em Desenvolvimento", grupo: "started", prioridade: "urgent" });
    const emHomologacao = chamado({ etapa: "Em Teste", grupo: "started", prioridade: "urgent" });
    const ti = buildQuadro(COLUNAS_PADRAO.ti, [emDesenvolvimento, emHomologacao], AGORA);
    expect(ti.colunas.find((c) => c.chave === "concluido")?.chamados.map((c) => c.id)).toEqual([emHomologacao.id]);
    expect(ti.urgentes.map((c) => c.id)).toEqual([emDesenvolvimento.id]);

    const qualidade = buildQuadro(COLUNAS_PADRAO.qualidade, [emDesenvolvimento, emHomologacao], AGORA);
    expect(qualidade.urgentes.map((c) => c.id)).toEqual([emHomologacao.id]);
  });

  it("in Quality, an urgent ticket in development appears in no column or in the alert: it is IT only", () => {
    const emDesenvolvimento = chamado({ etapa: "Em Desenvolvimento", grupo: "started", prioridade: "urgent" });
    const qualidade = buildQuadro(COLUNAS_PADRAO.qualidade, [emDesenvolvimento], AGORA);
    expect(qualidade.colunas.flatMap((c) => c.chamados)).toEqual([]);
    expect(qualidade.urgentes).toEqual([]);
  });

  it("the DAO filter asks for the stages of all columns and the cutoff date of the completed ones", () => {
    const filtro = buildFiltroDoQuadro(COLUNAS_PADRAO.qualidade, AGORA);
    expect(filtro.etapas).toEqual(["Triagem", "Em Análise", "Em Teste", "Concluído"]);
    expect(filtro.concluidosDesde?.toISOString()).toBe("2026-09-15T12:00:00.000Z");
  });

  it("without a completed column, the filter does not limit by date", () => {
    const filtro = buildFiltroDoQuadro([{ chave: "x", rotulo: "X", cor: "azul", etapas: ["A Fazer"] }], AGORA);
    expect(filtro.concluidosDesde).toBeNull();
  });
});

describe("column configuration saved by the workspace", () => {
  const valida = [
    { chave: "espera", rotulo: "Waiting", cor: "laranja", etapas: ["Triagem", "Pendências"] },
    { chave: "feito", rotulo: "Done", cor: "verde", etapas: ["Concluído"], concluido_em_dias: 3, no_total: false },
    { chave: "teste", rotulo: "Em teste", cor: "ouro", etapas: ["Em Teste"], alerta: false },
  ];

  it("accepts the complete configuration and returns the internal columns", () => {
    const { colunas, erros } = parseColunasDoPainel(valida);
    expect(erros).toEqual([]);
    expect(colunas).toEqual([
      { chave: "espera", rotulo: "Waiting", cor: "laranja", etapas: ["Triagem", "Pendências"] },
      { chave: "feito", rotulo: "Done", cor: "verde", etapas: ["Concluído"], concluidoEmDias: 3, noTotal: false },
      { chave: "teste", rotulo: "Em teste", cor: "ouro", etapas: ["Em Teste"], alerta: false },
    ]);
  });

  it("rejects a column with no label, no stage, an unknown color and an empty list", () => {
    expect(parseColunasDoPainel([{ chave: "a", rotulo: " ", cor: "azul", etapas: ["A Fazer"] }]).erros).toEqual([
      { path: "columns[0].rotulo", message: "Enter the column name." },
    ]);
    expect(parseColunasDoPainel([{ chave: "a", rotulo: "A", cor: "azul", etapas: [] }]).erros).toEqual([
      { path: "columns[0].etapas", message: "Choose at least one stage." },
    ]);
    expect(parseColunasDoPainel([{ chave: "a", rotulo: "A", cor: "turquesa", etapas: ["A Fazer"] }]).erros).toEqual([
      { path: "columns[0].cor", message: "Unknown color: turquesa." },
    ]);
    expect(parseColunasDoPainel([]).erros).toEqual([{ path: "columns", message: "Choose at least one column." }]);
  });

  it("rejects an assignee filter other than com/sem", () => {
    expect(
      parseColunasDoPainel([{ chave: "a", rotulo: "A", cor: "azul", etapas: ["A Fazer"], responsavel: "talvez" }]).erros
    ).toEqual([{ path: "columns[0].responsavel", message: "Use com, sem or leave blank." }]);
  });

  it("without saved configuration the code default applies", () => {
    expect(readColunasDoPainel("ti", null)).toEqual(COLUNAS_PADRAO.ti);
    expect(readColunasDoPainel("ti", [])).toEqual(COLUNAS_PADRAO.ti);
    expect(readColunasDoPainel("qualidade", [{ chave: "a", rotulo: "A", cor: "azul", etapas: ["A Fazer"] }])).toEqual([
      { chave: "a", rotulo: "A", cor: "azul", etapas: ["A Fazer"] },
    ]);
  });

  it("invalid saved configuration does not take the panel down: the default applies", () => {
    expect(readColunasDoPainel("ti", [{ chave: "a" }])).toEqual(COLUNAS_PADRAO.ti);
  });
});
