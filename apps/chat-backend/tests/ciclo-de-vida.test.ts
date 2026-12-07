/**
 * Pure rules of the service lifecycle: abandonment type (the 5 from SAC),
 * the client's response to the inactivity question, the end-of-day cutoff time
 * and the pause deadline. No database and no server.
 */
import { describe, expect, it } from "bun:test";
import {
  CAUSA_DO_FIM,
  TIPO_ABANDONO,
  classifyAbandono,
  isAbandonado,
  rotuloDoAbandono,
} from "@/ciclo-de-vida/abandono";
import {
  RESPOSTA_DE_INATIVIDADE,
  parseRespostaDeInatividade,
  isAguardandoCliente,
} from "@/ciclo-de-vida/inatividade-regras";
import { buildCorteDoDia } from "@/ciclo-de-vida/fim-do-dia-regras";
import { PRAZO_DA_PAUSA_MS, isPausaVencida } from "@/ciclo-de-vida/pausa-regras";
import { parseCatalogoDeMotivos, validateEncerramento } from "@/ciclo-de-vida/encerramento-regras";

describe("classifyAbandono", () => {
  it("client leaves with the conversation in progress: during the conversation (1)", () => {
    expect(classifyAbandono(CAUSA_DO_FIM.CLIENTE_SAIU, { status: "active", hasAttendantMessage: true })).toBe(
      TIPO_ABANDONO.DURANTE_A_CONVERSA
    );
  });

  it("chosen attendant who never wrote: before starting (2)", () => {
    expect(classifyAbandono(CAUSA_DO_FIM.CLIENTE_SAIU, { status: "active", hasAttendantMessage: false })).toBe(
      TIPO_ABANDONO.ANTES_DE_INICIAR
    );
    expect(classifyAbandono(CAUSA_DO_FIM.INATIVIDADE, { status: "active", hasAttendantMessage: false })).toBe(
      TIPO_ABANDONO.ANTES_DE_INICIAR
    );
  });

  it("still in the bot or in the queue: waiting queue (3)", () => {
    expect(classifyAbandono(CAUSA_DO_FIM.INATIVIDADE, { status: "queued", hasAttendantMessage: false })).toBe(
      TIPO_ABANDONO.NA_FILA
    );
    expect(classifyAbandono(CAUSA_DO_FIM.CLIENTE_SAIU, { status: "bot", hasAttendantMessage: false })).toBe(
      TIPO_ABANDONO.NA_FILA
    );
  });

  it("a pause that expired without the client returning: did not return from the pause (4)", () => {
    expect(classifyAbandono(CAUSA_DO_FIM.PAUSA_VENCIDA, { status: "paused", hasAttendantMessage: true })).toBe(
      TIPO_ABANDONO.NAO_VOLTOU_DA_PAUSA
    );
  });

  it("silence after the attendant message: inactivity (5)", () => {
    expect(classifyAbandono(CAUSA_DO_FIM.INATIVIDADE, { status: "active", hasAttendantMessage: true })).toBe(
      TIPO_ABANDONO.INATIVIDADE
    );
  });

  it("closure by the attendant, by the client (99) and at end of day is not abandonment", () => {
    for (const causa of [
      CAUSA_DO_FIM.ATENDENTE,
      CAUSA_DO_FIM.CLIENTE_ENCERROU,
      CAUSA_DO_FIM.FIM_DO_DIA,
      CAUSA_DO_FIM.ROBO,
    ])
      expect(classifyAbandono(causa, { status: "active", hasAttendantMessage: true })).toBeNull();
  });

  it("every type has a label", () => {
    for (const tipo of Object.values(TIPO_ABANDONO)) expect(rotuloDoAbandono(tipo)).toBeTruthy();
    expect(rotuloDoAbandono(null)).toBe("Not reported");
  });

  it("abandonment from the SAC history (no recorded type) also counts", () => {
    expect(isAbandonado({ abandonType: 3, endKind: "inatividade" })).toBe(true);
    expect(isAbandonado({ abandonType: null, endKind: "abandono" })).toBe(true);
    expect(isAbandonado({ abandonType: null, endKind: "atendente" })).toBe(false);
  });
});

describe("parseRespostaDeInatividade", () => {
  it("99 closes, 1 continues, the rest is invalid", () => {
    expect(parseRespostaDeInatividade(" 99 ")).toBe(RESPOSTA_DE_INATIVIDADE.ENCERRAR);
    expect(parseRespostaDeInatividade("*1*")).toBe(RESPOSTA_DE_INATIVIDADE.CONTINUAR);
    expect(parseRespostaDeInatividade("oi, voltei")).toBe(RESPOSTA_DE_INATIVIDADE.INVALIDA);
  });
});

describe("isAguardandoCliente", () => {
  const agora = new Date("2026-09-22T15:00:00Z").getTime();
  const min = 60_000;

  it("the last word was from the attendant more than 10 minutes ago", () => {
    expect(
      isAguardandoCliente(
        { lastAttendantMessageAt: new Date(agora - 11 * min), lastClientMessageAt: new Date(agora - 20 * min) },
        agora
      )
    ).toBe(true);
  });

  it("the client replied after the attendant: does not ask", () => {
    expect(
      isAguardandoCliente(
        { lastAttendantMessageAt: new Date(agora - 20 * min), lastClientMessageAt: new Date(agora - 11 * min) },
        agora
      )
    ).toBe(false);
  });

  it("less than 10 minutes or an attendant who never wrote: does not ask", () => {
    expect(
      isAguardandoCliente({ lastAttendantMessageAt: new Date(agora - 5 * min), lastClientMessageAt: null }, agora)
    ).toBe(false);
    expect(isAguardandoCliente({ lastAttendantMessageAt: null, lastClientMessageAt: null }, agora)).toBe(false);
  });
});

describe("buildCorteDoDia", () => {
  const horario = [
    { weekday: 2, start_time: "07:30", end_time: "11:30" },
    { weekday: 2, start_time: "13:00", end_time: "17:30" },
  ];

  it("uses the informed time, in the company timezone", () => {
    // 2026-09-22 is Tuesday (2). 18:00 in Campo Grande (UTC-4) = 22:00 UTC.
    const corte = buildCorteDoDia({
      agora: new Date("2026-09-22T23:00:00Z"),
      fuso: "America/Campo_Grande",
      horario: "18:00",
      expediente: horario,
    });
    expect(corte?.toISOString()).toBe("2026-09-22T22:00:00.000Z");
  });

  it("without an informed time, uses the end of the day business hours", () => {
    const corte = buildCorteDoDia({
      agora: new Date("2026-09-22T23:00:00Z"),
      fuso: "America/Campo_Grande",
      horario: null,
      expediente: horario,
    });
    expect(corte?.toISOString()).toBe("2026-09-22T21:30:00.000Z");
  });

  it("before the cutoff, or a day without business hours and without a time: nothing to close", () => {
    expect(
      buildCorteDoDia({
        agora: new Date("2026-09-22T15:00:00Z"),
        fuso: "America/Campo_Grande",
        horario: "18:00",
        expediente: horario,
      })
    ).toBeNull();
    expect(
      buildCorteDoDia({
        agora: new Date("2026-09-20T23:00:00Z"),
        fuso: "America/Campo_Grande",
        horario: null,
        expediente: horario,
      })
    ).toBeNull();
  });
});

describe("isPausaVencida", () => {
  it("expires 3 days after the client's last word (or the pause)", () => {
    const pausa = new Date("2026-09-01T12:00:00Z");
    expect(PRAZO_DA_PAUSA_MS).toBe(3 * 24 * 60 * 60 * 1000);
    expect(
      isPausaVencida({ pausedAt: pausa, lastClientMessageAt: null }, pausa.getTime() + PRAZO_DA_PAUSA_MS + 1)
    ).toBe(true);
    expect(
      isPausaVencida({ pausedAt: pausa, lastClientMessageAt: null }, pausa.getTime() + PRAZO_DA_PAUSA_MS - 1)
    ).toBe(false);
    expect(isPausaVencida({ pausedAt: null, lastClientMessageAt: null }, Date.now())).toBe(false);
  });
});

describe("validateEncerramento", () => {
  const catalogo = parseCatalogoDeMotivos([
    { key: "duvida", label: "Dúvida" },
    { key: "senha", label: "Senha" },
  ]);

  it("without an entity it does not close", () => {
    expect(validateEncerramento({ entityId: null, motivo: "Dúvida", catalogo })).toBe(
      "Enter the entity to close."
    );
  });

  it("a reason outside the catalog is rejected; without a reason it passes", () => {
    expect(validateEncerramento({ entityId: "e1", motivo: "Outro", catalogo })).toBe("Choose a reason from the list.");
    expect(validateEncerramento({ entityId: "e1", motivo: null, catalogo })).toBeNull();
    expect(validateEncerramento({ entityId: "e1", motivo: "Senha", catalogo })).toBeNull();
  });
});

describe("parseCatalogoDeMotivos", () => {
  it("discards an item without a label, trims spaces and generates the key", () => {
    expect(
      parseCatalogoDeMotivos([{ label: "  Acesso " }, { key: "x" }, "lixo", { key: "dup", label: "Dúvida" }])
    ).toEqual([
      { key: "acesso", label: "Acesso" },
      { key: "dup", label: "Dúvida" },
    ]);
  });

  it("a value that is not a list becomes an empty catalog", () => {
    expect(parseCatalogoDeMotivos(null)).toEqual([]);
  });
});
