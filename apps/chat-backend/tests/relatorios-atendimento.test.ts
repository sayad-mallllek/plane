/**
 * Service reports (legacy `relatorio/chatSemanal*`,
 * `relatorioMotivoEncerramento`, `relatorioChatAbandSiste`,
 * `relatorioChatAtendimento`): the aggregation is pure and runs without a database; the record filter
 * becomes the Prisma `where`.
 */
import { describe, expect, it } from "bun:test";
import { aggregateAtendimentos, buildFiltroDosRegistros, readPeriodo } from "@/relatorios/atendimentos";

const h = (iso: string) => new Date(iso);
const linha = (over: Record<string, unknown>) => ({
  assignedAttendantId: "ana",
  createdAt: h("2026-09-21T13:00:00Z"),
  closedAt: h("2026-09-21T13:30:00Z"),
  abandonType: null,
  endKind: "atendente",
  projectName: "SIART",
  closeReason: "Dúvida",
  ...over,
});

const nomes = new Map([
  ["ana", "Ana"],
  ["bia", "Bia"],
]);

describe("aggregateAtendimentos", () => {
  const sessoes = [
    linha({}),
    linha({ closeReason: "Acesso", createdAt: h("2026-09-22T13:00:00Z"), closedAt: h("2026-09-22T13:10:00Z") }),
    linha({
      assignedAttendantId: "bia",
      abandonType: 5,
      endKind: "inatividade",
      closeReason: null,
      projectName: "ALMOXA",
    }),
    linha({ assignedAttendantId: null, abandonType: 3, endKind: "inatividade", closeReason: null, projectName: null }),
    linha({ assignedAttendantId: "bia", abandonType: null, endKind: "abandono", closeReason: null }),
  ];
  const r = aggregateAtendimentos(sessoes as any, { fuso: "America/Campo_Grande", nomes });

  it("finished vs abandoned (SAC abandonment without a type counts as abandonment)", () => {
    expect(r.finalizacao).toEqual({ total: 5, finalizados: 2, abandonados: 3 });
  });

  it("by attendant, with average duration in minutes of the finished ones", () => {
    expect(r.por_atendente).toEqual([
      { user_id: "ana", name: "Ana", total: 2, finalizados: 2, abandonados: 0, duracao_media_min: 20 },
      { user_id: "bia", name: "Bia", total: 2, finalizados: 0, abandonados: 2, duracao_media_min: null },
      { user_id: null, name: "No agent", total: 1, finalizados: 0, abandonados: 1, duracao_media_min: null },
    ]);
  });

  it("by abandonment type, with label", () => {
    expect(r.por_tipo_abandono).toEqual([
      { tipo: 3, rotulo: "In the waiting queue", total: 1 },
      { tipo: 5, rotulo: "Inactivity", total: 1 },
      { tipo: null, rotulo: "Not reported", total: 1 },
    ]);
  });

  it("by system and by reason", () => {
    expect(r.por_sistema).toEqual([
      { sistema: "SIART", total: 3, finalizados: 2, abandonados: 1 },
      { sistema: "ALMOXA", total: 1, finalizados: 0, abandonados: 1 },
      { sistema: "No system", total: 1, finalizados: 0, abandonados: 1 },
    ]);
    expect(r.por_motivo).toEqual([
      { motivo: "Acesso", total: 1 },
      { motivo: "Dúvida", total: 1 },
    ]);
  });

  it("by weekday in the company timezone (seven rows, Sunday first)", () => {
    expect(r.por_dia_da_semana).toHaveLength(7);
    // 2026-09-21 is Monday; 2026-09-22 Tuesday.
    expect(r.por_dia_da_semana[1]).toEqual({ dia: 1, rotulo: "Monday", total: 4 });
    expect(r.por_dia_da_semana[2]).toEqual({ dia: 2, rotulo: "Tuesday", total: 1 });
    expect(r.por_dia_da_semana[0]).toEqual({ dia: 0, rotulo: "Sunday", total: 0 });
  });
});

describe("readPeriodo", () => {
  it("default: last 7 days until now", () => {
    const agora = h("2026-09-22T12:00:00Z");
    const p = readPeriodo({}, agora);
    expect(p.ate.toISOString()).toBe(agora.toISOString());
    expect(p.de.toISOString()).toBe("2026-09-15T12:00:00.000Z");
  });

  it("accepts YYYY-MM-DD dates and closes the whole final day", () => {
    const p = readPeriodo({ from: "2026-09-01", to: "2026-09-10" }, new Date());
    expect(p.de.toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(p.ate.toISOString()).toBe("2026-09-11T00:00:00.000Z");
  });

  it("invalid date falls back to the default", () => {
    const agora = h("2026-09-22T12:00:00Z");
    expect(readPeriodo({ from: "ontem" }, agora).de.toISOString()).toBe("2026-09-15T12:00:00.000Z");
  });
});

describe("buildFiltroDosRegistros", () => {
  const periodo = { de: h("2026-09-01T00:00:00Z"), ate: h("2026-09-11T00:00:00Z") };

  it("only closed ones from the workspace, in the period", () => {
    expect(buildFiltroDosRegistros("quality", {}, periodo)).toEqual({
      workspaceId: "quality",
      status: "closed",
      closedAt: { gte: periodo.de, lt: periodo.ate },
    });
  });

  it("filters by entity, system, reason and attendant; ignores an id that is not a uuid", () => {
    const uuid = "019ffadb-aa94-7138-888a-d4ceabd3c2c1";
    expect(
      buildFiltroDosRegistros(
        "quality",
        { entity_id: uuid, project_id: "nao-e-uuid", motivo: "Dúvida", attendant_id: "ana" },
        periodo
      )
    ).toEqual({
      workspaceId: "quality",
      status: "closed",
      closedAt: { gte: periodo.de, lt: periodo.ate },
      entityId: uuid,
      closeReason: "Dúvida",
      assignedAttendantId: "ana",
    });
  });
});
