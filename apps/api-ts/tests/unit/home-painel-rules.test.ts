/**
 * Home page panel: pure rules (series period, days without activity,
 * ranking, current month, type of each activity event, systems summary,
 * monthly metrics by role and who can complete a task).
 * No database. The day is counted in the office time zone (America/Campo_Grande, UTC-4).
 */
import { describe, expect, it } from "bun:test";
import {
  buildMetricasDeEncerramento,
  buildMetricasDeMovimentacao,
  classifyAtividade,
  fillSerie,
  formatDuracao,
  isConcluivel,
  mergeEventos,
  rankPosicao,
  readPerfilDeMetricas,
  readPeriodoDaSerie,
  resolveJanelaDaSerie,
  resolveMesCorrente,
  summarizeSistemas,
} from "@modules/home/painel.rules";
import {
  DEFAULT_ROLES,
  DEFAULT_TRANSITIONS,
  STATE,
  type EffectiveRole,
  type EtapaDaTransicao,
} from "@utils/permissions";

/** 09/23/2026 at 10am at the office (2pm UTC). */
const AGORA = new Date("2026-09-23T14:00:00Z");

describe("series period", () => {
  it("accepts week, month and quarter and falls back to week for the rest", () => {
    expect(readPeriodoDaSerie("semana")).toBe("semana");
    expect(readPeriodoDaSerie("mes")).toBe("mes");
    expect(readPeriodoDaSerie("trimestre")).toBe("trimestre");
    expect(readPeriodoDaSerie("ano")).toBe("semana");
    expect(readPeriodoDaSerie(undefined)).toBe("semana");
    expect(readPeriodoDaSerie("toString")).toBe("semana");
  });

  it("the week is the 7 days ending today, starting at office midnight", () => {
    const janela = resolveJanelaDaSerie("semana", AGORA);
    expect(janela.dias).toEqual([
      "2026-09-17",
      "2026-09-18",
      "2026-09-19",
      "2026-09-20",
      "2026-09-21",
      "2026-09-22",
      "2026-09-23",
    ]);
    expect(janela.inicio.toISOString()).toBe("2026-09-17T04:00:00.000Z");
    expect(janela.fim).toEqual(AGORA);
  });

  it("a month has 30 days and a quarter 90, always ending today", () => {
    const mes = resolveJanelaDaSerie("mes", AGORA);
    const trimestre = resolveJanelaDaSerie("trimestre", AGORA);
    expect(mes.dias).toHaveLength(30);
    expect(mes.dias.at(-1)).toBe("2026-09-23");
    expect(mes.dias[0]).toBe("2026-08-25");
    expect(trimestre.dias).toHaveLength(90);
    expect(trimestre.dias[0]).toBe("2026-06-26");
  });
});

describe("daily series", () => {
  it("fills days without activity with zero and respects the day order", () => {
    const serie = fillSerie(
      ["2026-09-21", "2026-09-22", "2026-09-23"],
      [{ dia: "2026-09-21", total: 3 }],
      [
        { dia: "2026-09-23", total: 2 },
        { dia: "2026-09-21", total: 1 },
      ]
    );
    expect(serie).toEqual([
      { data: "2026-09-21", abertos: 3, encerrados: 1 },
      { data: "2026-09-22", abertos: 0, encerrados: 0 },
      { data: "2026-09-23", abertos: 0, encerrados: 2 },
    ]);
  });

  it("ignores a day count outside the window", () => {
    const serie = fillSerie(["2026-09-23"], [{ dia: "2026-09-01", total: 9 }], []);
    expect(serie).toEqual([{ data: "2026-09-23", abertos: 0, encerrados: 0 }]);
  });
});

describe("current month", () => {
  it("goes from day 1 at office midnight until now", () => {
    const mes = resolveMesCorrente(AGORA);
    expect(mes.inicio.toISOString()).toBe("2026-09-01T04:00:00.000Z");
    expect(mes.fim).toEqual(AGORA);
  });

  it("at the UTC month turnover the office month still applies", () => {
    // 10/01 at 2am UTC is still 09/30 at 10pm at the office.
    const mes = resolveMesCorrente(new Date("2026-10-01T02:00:00Z"));
    expect(mes.inicio.toISOString()).toBe("2026-09-01T04:00:00.000Z");
  });
});

describe("ranking of closed tickets", () => {
  const contagens = [
    { pessoaId: "ana", total: 12 },
    { pessoaId: "bia", total: 7 },
    { pessoaId: "caio", total: 7 },
    { pessoaId: "davi", total: 3 },
  ];

  it("the position is 1 + how many closed more", () => {
    expect(rankPosicao(contagens, "ana")).toEqual({ posicao: 1, total_pessoas: 4 });
    expect(rankPosicao(contagens, "davi")).toEqual({ posicao: 4, total_pessoas: 4 });
  });

  it("a tie shares the position", () => {
    expect(rankPosicao(contagens, "bia")).toEqual({ posicao: 2, total_pessoas: 4 });
    expect(rankPosicao(contagens, "caio")).toEqual({ posicao: 2, total_pessoas: 4 });
  });

  it("whoever closed nothing in the month has no position", () => {
    expect(rankPosicao(contagens, "eva")).toEqual({ posicao: null, total_pessoas: 4 });
    expect(rankPosicao([{ pessoaId: "eva", total: 0 }], "eva")).toEqual({ posicao: null, total_pessoas: 0 });
  });
});

describe("activity event type", () => {
  it("opening, stage change, completion and fulfilled request", () => {
    expect(classifyAtividade({ field: "issue", verb: "created" }, null)).toBe("abertura");
    expect(classifyAtividade({ field: "state", verb: "updated" }, "started")).toBe("etapa");
    expect(classifyAtividade({ field: "state", verb: "updated" }, "completed")).toBe("conclusao");
    expect(classifyAtividade({ field: "solicitacao_atendida", verb: "updated" }, null)).toBe("solicitacao_atendida");
  });

  it("the rest of the trail does not enter the panel", () => {
    expect(classifyAtividade({ field: "priority", verb: "updated" }, null)).toBeNull();
    expect(classifyAtividade({ field: "labels", verb: "updated" }, null)).toBeNull();
    expect(classifyAtividade({ field: null, verb: "updated" }, null)).toBeNull();
  });

  it("merges the sources from newest to oldest, up to the limit", () => {
    const a = { id: "a", criado_em: "2026-09-20T10:00:00.000Z" };
    const b = { id: "b", criado_em: "2026-09-22T10:00:00.000Z" };
    const c = { id: "c", criado_em: "2026-09-21T10:00:00.000Z" };
    expect(mergeEventos([[a], [b, c]], 2).map((e) => e.id)).toEqual(["b", "c"]);
  });
});

const sistema = (n: number) => ({ id: `p${n}`, name: `Sistema ${n}`, identifier: `S${n}` });
const varios = (quantos: number) => Array.from({ length: quantos }, (_, i) => sistema(i + 1));

describe("systems the person works on", () => {
  it("the same repeated system counts once", () => {
    const resumo = summarizeSistemas([sistema(1), sistema(2), sistema(1), sistema(2)], 5);
    expect(resumo).toEqual({ texto: null, etiquetas: [sistema(1), sistema(2)], restantes: 0 });
  });

  it("whoever works on all active systems of the workspace sees the total, without the list", () => {
    const resumo = summarizeSistemas([...varios(3), sistema(1), sistema(3)], 3);
    expect(resumo).toEqual({ texto: "All systems (3)", etiquetas: [], restantes: 0 });
  });

  it("more than 8 systems becomes a count", () => {
    expect(summarizeSistemas(varios(9), 20)).toEqual({ texto: "9 systems", etiquetas: [], restantes: 0 });
  });

  it("up to 8 systems: at most 6 tags and the rest as +N", () => {
    expect(summarizeSistemas(varios(8), 20)).toEqual({ texto: null, etiquetas: varios(6), restantes: 2 });
    expect(summarizeSistemas(varios(6), 20)).toEqual({ texto: null, etiquetas: varios(6), restantes: 0 });
  });

  it("with no system there is no text or tag", () => {
    expect(summarizeSistemas([], 4)).toEqual({ texto: null, etiquetas: [], restantes: 0 });
  });
});

describe("monthly metrics by role", () => {
  it("Quality, Service and Viewer are measured by what they move", () => {
    expect(readPerfilDeMetricas("qualidade")).toBe("movimentacao");
    expect(readPerfilDeMetricas("atendimento")).toBe("movimentacao");
    expect(readPerfilDeMetricas("guest")).toBe("movimentacao");
  });

  it("the other roles, including those created on screen, are measured by what they close", () => {
    expect(readPerfilDeMetricas("admin")).toBe("encerramento");
    expect(readPerfilDeMetricas("gestor_projeto")).toBe("encerramento");
    expect(readPerfilDeMetricas("member")).toBe("encerramento");
    expect(readPerfilDeMetricas("ti")).toBe("encerramento");
    expect(readPerfilDeMetricas("suporte_n2")).toBe("encerramento");
    expect(readPerfilDeMetricas("toString")).toBe("encerramento");
  });

  it("who closes: closed, open, average time and ranking, ready for the screen", () => {
    const metricas = buildMetricasDeEncerramento({
      encerrados: 12,
      em_aberto: 3,
      horas: 60,
      ranking: { posicao: 2, total_pessoas: 3 },
    });
    expect(metricas).toEqual([
      { rotulo: "Closed", valor: "12", complemento: "this month" },
      { rotulo: "Em aberto", valor: "3", complemento: "with you" },
      { rotulo: "Avg. time", valor: "2.5 days", complemento: "to close" },
      { rotulo: "Ranking", valor: "#2", complemento: "of 3 people" },
    ]);
  });

  it("who moves: moved, comments, open and ranking by moves", () => {
    const metricas = buildMetricasDeMovimentacao({
      movimentados: 5,
      comentarios: 4,
      em_aberto: 0,
      ranking: { posicao: 1, total_pessoas: 1 },
    });
    expect(metricas).toEqual([
      { rotulo: "Moved", valor: "5", complemento: "this month" },
      { rotulo: "Comments", valor: "4", complemento: "this month" },
      { rotulo: "Em aberto", valor: "0", complemento: "with you" },
      { rotulo: "Ranking", valor: "#1", complemento: "of 1 person" },
    ]);
  });

  it("with no ranking position, the empty marker and the reason for each profile", () => {
    const semPosicao = { posicao: null, total_pessoas: 4 };
    const encerramento = buildMetricasDeEncerramento({ encerrados: 0, em_aberto: 0, horas: null, ranking: semPosicao });
    const movimentacao = buildMetricasDeMovimentacao({
      movimentados: 0,
      comentarios: 0,
      em_aberto: 0,
      ranking: semPosicao,
    });
    expect(encerramento.at(-1)).toEqual({ rotulo: "Ranking", valor: "–", complemento: "none closed this month" });
    expect(movimentacao.at(-1)).toEqual({ rotulo: "Ranking", valor: "–", complemento: "no moves this month" });
  });

  it("duration: up to two days in hours, then in days with one decimal", () => {
    expect(formatDuracao(null)).toBe("–");
    expect(formatDuracao(0.4)).toBe("< 1 h");
    expect(formatDuracao(18.4)).toBe("18 h");
    expect(formatDuracao(60)).toBe("2.5 days");
  });
});

describe("can complete the task (the same rule as the board)", () => {
  const funcao = (key: string): EffectiveRole => {
    const padrao = DEFAULT_ROLES.find((r) => r.key === key)!;
    return { id: null, key, level: padrao.level, permissions: padrao.permissions };
  };
  const emTeste: EtapaDaTransicao = { group: "started", name: STATE.EM_TESTE };
  const aFazer: EtapaDaTransicao = { group: "unstarted", name: STATE.A_FAZER };
  const concluido: EtapaDaTransicao = { group: "completed", name: STATE.CONCLUIDO };
  const tarefa = (de: EtapaDaTransicao, isAutor = false) => ({ de, para: concluido, isAutor });

  it("administrator and manager complete from any stage", () => {
    expect(isConcluivel(funcao("admin"), [], tarefa(aFazer))).toBe(true);
    expect(isConcluivel(funcao("gestor_projeto"), [], tarefa(aFazer))).toBe(true);
  });

  it("Quality completes what is in testing, and only that", () => {
    const regras = DEFAULT_TRANSITIONS.qualidade;
    expect(isConcluivel(funcao("qualidade"), regras, tarefa(emTeste))).toBe(true);
    expect(isConcluivel(funcao("qualidade"), regras, tarefa(aFazer))).toBe(false);
  });

  it("IT edits the ticket but does not complete it", () => {
    expect(isConcluivel(funcao("ti"), DEFAULT_TRANSITIONS.ti, tarefa(emTeste))).toBe(false);
  });

  it("Viewer completes nothing", () => {
    expect(isConcluivel(funcao("guest"), [], tarefa(emTeste))).toBe(false);
  });

  it("whoever only edits their own tickets completes only the ones they opened", () => {
    const soOsProprios: EffectiveRole = {
      id: null,
      key: "x",
      level: 10,
      permissions: ["issue.edit.own", "state.unrestricted"],
    };
    expect(isConcluivel(soOsProprios, [], tarefa(aFazer, true))).toBe(true);
    expect(isConcluivel(soOsProprios, [], tarefa(aFazer, false))).toBe(false);
  });

  it("with no role in the system or no completion stage, does not complete", () => {
    expect(isConcluivel(null, [], tarefa(aFazer))).toBe(false);
    expect(isConcluivel(funcao("admin"), [], { de: aFazer, para: null, isAutor: true })).toBe(false);
  });
});
