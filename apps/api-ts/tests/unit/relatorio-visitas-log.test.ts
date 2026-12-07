/**
 * Filters and per-system count of visits, analytic hours per analyst and
 * label of the ticket log rows. No database. (The TV panel became the
 * `painel-tv` module, tested in `painel-quadro.test.ts`.)
 */
import { describe, expect, it } from "bun:test";
import { groupLancamentosPorAnalista } from "@modules/reports/horas-analiticas/horas-analiticas";
import { describeAtividade, mergeLogDeChamados } from "@modules/reports/log-chamados/log-chamados";
import { countVisitasPorSistema, filterVisitas, readProjetosDaVisita } from "@modules/reports/visitas/visitas";
import { STATE } from "@utils/permissions";

describe("visitas", () => {
  const visitas = [
    { id: "1", city: "Campo Grande", entityCity: "Campo Grande", entityUf: "MS", projectIds: ["p1", "p2"] },
    { id: "2", city: null, entityCity: "Dourados", entityUf: "ms", projectIds: ["p1"] },
    { id: "3", city: "Cuiabá", entityCity: null, entityUf: "MT", projectIds: "lixo" },
  ];

  it("reads the visit systems even when the JSON came malformed", () => {
    expect(readProjetosDaVisita(["a", 1, "b"])).toEqual(["a", "b"]);
    expect(readProjetosDaVisita(null)).toEqual([]);
    expect(readProjetosDaVisita("x")).toEqual([]);
  });

  it("filters by state and city ignoring case and accents", () => {
    expect(filterVisitas(visitas, { uf: "MS" }).map((v) => v.id)).toEqual(["1", "2"]);
    expect(filterVisitas(visitas, { cidade: "cuiaba" }).map((v) => v.id)).toEqual(["3"]);
    // Without a city on the visit, the entity city applies
    expect(filterVisitas(visitas, { cidade: "DOURADOS" }).map((v) => v.id)).toEqual(["2"]);
    expect(filterVisitas(visitas, { projetoIds: ["p2"] }).map((v) => v.id)).toEqual(["1"]);
    expect(filterVisitas(visitas, {}).length).toBe(3);
  });

  it("counts each system served in the visit", () => {
    expect([...countVisitasPorSistema(visitas).entries()]).toEqual([
      ["p1", 2],
      ["p2", 1],
    ]);
  });
});

const d = (dia: number) => new Date(Date.UTC(2026, 8, dia));

describe("analytic hours", () => {
  it("groups the entries by analyst, from the one with most entries to the least", () => {
    const grupos = groupLancamentosPorAnalista([
      { id: "l1", usuarioId: "a", minutos: 30, data: d(3) },
      { id: "l2", usuarioId: "b", minutos: 120, data: d(1) },
      { id: "l3", usuarioId: "a", minutos: 60, data: d(1) },
    ]);
    expect(grupos.map((g) => [g.usuarioId, g.minutos, g.lancamentos.map((l) => l.id)])).toEqual([
      ["b", 120, ["l2"]],
      ["a", 90, ["l3", "l1"]],
    ]);
  });
});

describe("ticket log", () => {
  it("describes the activity in English", () => {
    expect(describeAtividade({ verb: "created", field: "issue" })).toBe("Created the ticket");
    expect(describeAtividade({ verb: "updated", field: "state" })).toBe("Changed the stage");
    expect(describeAtividade({ verb: "updated", field: "assignees" })).toBe("Changed the assignees");
    expect(describeAtividade({ verb: "updated", field: "campo_novo" })).toBe("Changed campo_novo");
  });

  it("merges activities and comments from newest to oldest", () => {
    const linhas = mergeLogDeChamados(
      [{ id: "a", em: new Date(Date.UTC(2026, 0, 2)) }],
      [{ id: "c", em: new Date(Date.UTC(2026, 0, 3)) }]
    );
    expect(linhas.map((l) => l.id)).toEqual(["c", "a"]);
  });
});
