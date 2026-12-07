/**
 * Reports screen filters: parameters sent to the API (multiple systems, full-day
 * date in the browser time zone, only the filters the report uses), the summary
 * printed in the header and the TV panel sound alert decision. Pure.
 * Run with `bun test core/components/reports`.
 */
import { describe, expect, it } from "bun:test";
import {
  ESTADO_INICIAL_DOS_FILTROS,
  buildPrintMeta,
  buildReportParams,
  hasFiltroAtivo,
} from "@/components/reports/filtros-do-relatorio";
import { readAlertasNovos } from "@/components/painel-tv/alerta-sonoro";

describe("buildReportParams", () => {
  it("sends multiple systems separated by commas", () => {
    const params = buildReportParams({ ...ESTADO_INICIAL_DOS_FILTROS, projectIds: ["a", "b"] }, ["project"]);
    expect(params.project_ids).toBe("a,b");
  });

  it("the period covers the whole day in the time zone of whoever is on the screen", () => {
    const params = buildReportParams({ ...ESTADO_INICIAL_DOS_FILTROS, dateFrom: "2026-09-01", dateTo: "2026-09-30" }, [
      "period",
    ]);
    expect(params.date_from).toBe(new Date("2026-09-01T00:00:00").toISOString());
    expect(params.date_to).toBe(new Date("2026-09-30T23:59:59.999").toISOString());
  });

  it("sends only the filter the report declares", () => {
    const params = buildReportParams(
      { ...ESTADO_INICIAL_DOS_FILTROS, projectIds: ["a"], uf: "MS", city: "Campo Grande", userId: "u1" },
      ["location"]
    );
    expect(params).toEqual({ uf: "MS", city: "Campo Grande" });
  });

  it("list values go with the name the API expects", () => {
    const params = buildReportParams(
      {
        ...ESTADO_INICIAL_DOS_FILTROS,
        perfil: "homologacao",
        situacao: "abertos",
        granularidade: "ano",
        etapa: "Em Teste",
        funcao: "ti",
        userId: "u1",
      },
      ["perfil", "situacao", "granularidade", "etapa", "funcao", "user"]
    );
    expect(params).toEqual({
      perfil: "homologacao",
      situacao: "abertos",
      granularidade: "ano",
      etapa: "Em Teste",
      funcao: "ti",
      user_id: "u1",
    });
  });
});

describe("hasFiltroAtivo", () => {
  it("the initial state does not count as a filter", () => {
    expect(hasFiltroAtivo(ESTADO_INICIAL_DOS_FILTROS)).toBe(false);
    expect(hasFiltroAtivo({ ...ESTADO_INICIAL_DOS_FILTROS, projectIds: ["a"] })).toBe(true);
    expect(hasFiltroAtivo({ ...ESTADO_INICIAL_DOS_FILTROS, city: "Dourados" })).toBe(true);
  });
});

describe("buildPrintMeta", () => {
  it("summarizes the filters for the print header", () => {
    const meta = buildPrintMeta(
      { ...ESTADO_INICIAL_DOS_FILTROS, dateFrom: "2026-09-01", uf: "MS", city: "Dourados" },
      { sistemas: ["Tributos", "Folha"], usuario: "Davi Dev" }
    );
    expect(meta).toEqual([
      { label: "Period", value: "01/09/2026 to today" },
      { label: "Systems", value: "Tributos, Folha" },
      { label: "Person", value: "Davi Dev" },
      { label: "Location", value: "Dourados / MS" },
    ]);
  });

  it("without a filter, says it is the entire period and all systems", () => {
    expect(buildPrintMeta(ESTADO_INICIAL_DOS_FILTROS, { sistemas: [] })).toEqual([
      { label: "Period", value: "Entire period" },
      { label: "Systems", value: "All" },
    ]);
  });
});

describe("readAlertasNovos", () => {
  it("rings only when an urgent ticket appears that has not rung yet", () => {
    expect(readAlertasNovos(new Set(), ["a"])).toEqual(["a"]);
    expect(readAlertasNovos(new Set(["a"]), ["a"])).toEqual([]);
    expect(readAlertasNovos(new Set(["a"]), ["a", "b"])).toEqual(["b"]);
    expect(readAlertasNovos(new Set(["a"]), [])).toEqual([]);
  });
});
