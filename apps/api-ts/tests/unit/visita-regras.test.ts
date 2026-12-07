/**
 * Pure technical visit rules: N-YYYY number, closing lock, who
 * can change what (matrix + owning technician), overdue and list filters. No database.
 */
import { describe, expect, it } from "bun:test";
import { inicioDeHoje } from "@utils/prazo";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";
import { findMaiorSequencial, formatVisitNumber, getAnoDaVisita } from "@modules/technical-visit/visit-number";
import {
  findClosingErrors,
  isChamadoAberto,
  isTextoVazio,
  requiresClosingCheck,
} from "@modules/technical-visit/visit-closing";
import { findReportDenial, findVisitDenial } from "@modules/technical-visit/visit-access";
import { buildVisitListWhere, isVisitOverdue } from "@modules/technical-visit/visit-filters";

describe("visit number", () => {
  it("formats as N-YYYY", () => {
    expect(formatVisitNumber(3, 2026)).toBe("3-2026");
  });

  it("counts the year in the office time zone, not in UTC", () => {
    // 02:00 UTC on January 1st is still December 31st in Campo Grande.
    expect(getAnoDaVisita(new Date("2027-01-01T02:00:00Z"))).toBe(2026);
    expect(getAnoDaVisita(new Date("2027-01-01T05:00:00Z"))).toBe(2027);
  });

  it("finds the highest sequential of the year, ignoring other years and SAC junk", () => {
    expect(findMaiorSequencial(["12-2026", "3-2026", "40-2025", "abc", null, " 7-2026 "], 2026)).toBe(12);
  });

  it("with no number in the year the highest is zero", () => {
    expect(findMaiorSequencial(["9-2025"], 2026)).toBe(0);
  });
});

const RELATORIO_COMPLETO = {
  startedAt: new Date("2026-05-04T12:00:00Z"),
  finishedAt: new Date("2026-05-04T18:00:00Z"),
  summary: "<p>Sistema parado</p>",
  conclusion: "<p>Sistema funcionando</p>",
  motUpdate: false,
  motBugFix: true,
  motTraining: false,
  motImprovement: false,
  motCommercial: false,
  motOther: false,
};

describe("closing lock", () => {
  it("a complete report with no open ticket passes", () => {
    expect(findClosingErrors(RELATORIO_COMPLETO, [{ codigo: "ESIC-1", isOpen: false }])).toEqual([]);
  });

  it("points out each missing field, on the path the screen uses", () => {
    const erros = findClosingErrors(
      {
        ...RELATORIO_COMPLETO,
        startedAt: null,
        finishedAt: null,
        summary: "<p></p>",
        conclusion: null,
        motBugFix: false,
      },
      []
    );
    expect(erros.map((e) => e.path)).toEqual(["started_at", "finished_at", "summary", "conclusion", "motivos"]);
    expect(erros.every((e) => !e.message.includes("—"))).toBe(true);
  });

  it("an end before the start is rejected", () => {
    const erros = findClosingErrors({ ...RELATORIO_COMPLETO, finishedAt: new Date("2026-05-04T10:00:00Z") }, []);
    expect(erros.map((e) => e.path)).toEqual(["finished_at"]);
  });

  it("an open linked ticket blocks and is cited by its code", () => {
    const erros = findClosingErrors(RELATORIO_COMPLETO, [
      { codigo: "ESIC-1", isOpen: true },
      { codigo: "ESIC-2", isOpen: false },
      { codigo: "ALMOXA-9", isOpen: true },
    ]);
    expect(erros).toHaveLength(1);
    expect(erros[0].path).toBe("issues");
    expect(erros[0].message).toContain("ESIC-1");
    expect(erros[0].message).toContain("ALMOXA-9");
    expect(erros[0].message).not.toContain("ESIC-2");
  });

  it("editor text with no content counts as empty", () => {
    expect(isTextoVazio("<p></p>")).toBe(true);
    expect(isTextoVazio("<p>&nbsp; </p><p><br></p>")).toBe(true);
    expect(isTextoVazio(null)).toBe(true);
    expect(isTextoVazio("<p>ok</p>")).toBe(false);
  });

  it("a completed or canceled ticket is not open; without a stage it is", () => {
    expect(isChamadoAberto("completed")).toBe(false);
    expect(isChamadoAberto("cancelled")).toBe(false);
    expect(isChamadoAberto("started")).toBe(true);
    expect(isChamadoAberto("triage")).toBe(true);
    expect(isChamadoAberto(null)).toBe(true);
  });

  it("checks on completion and when sending for signature", () => {
    expect(requiresClosingCheck(VISIT_STATUS.CONCLUIDA)).toBe(true);
    expect(requiresClosingCheck(VISIT_STATUS.AGUARDANDO_ASSINATURA)).toBe(true);
    expect(requiresClosingCheck(VISIT_STATUS.RELATORIO)).toBe(false);
    expect(requiresClosingCheck(VISIT_STATUS.CANCELADA)).toBe(false);
  });
});

const DONO = "11111111-1111-4111-8111-111111111111";
const OUTRO = "22222222-2222-4222-8222-222222222222";
const VISITA = {
  technicianId: DONO,
  scheduledDate: new Date("2026-05-04T12:00:00Z"),
  status: VISIT_STATUS.EM_ANDAMENTO,
};
const tecnico = { userId: DONO, canManageAll: false };
const colega = { userId: OUTRO, canManageAll: false };
const gestor = { userId: OUTRO, canManageAll: true };

describe("who can change what", () => {
  it("the owning technician fills in the report", () => {
    expect(findVisitDenial({ summary: "<p>x</p>", mot_training: true }, VISITA, tecnico)).toBeNull();
  });

  it("another technician does not fill in a report that is not theirs", () => {
    expect(findVisitDenial({ summary: "<p>x</p>" }, VISITA, colega)?.status).toBe(403);
    expect(findReportDenial(VISITA, colega)?.status).toBe(403);
    expect(findReportDenial(VISITA, tecnico)).toBeNull();
  });

  it("the owner does not change the technician, date or cancel", () => {
    expect(findVisitDenial({ technician_id: OUTRO }, VISITA, tecnico)?.status).toBe(403);
    expect(findVisitDenial({ scheduled_date: "2026-06-01T12:00:00Z" }, VISITA, tecnico)?.status).toBe(403);
    expect(findVisitDenial({ status: VISIT_STATUS.CANCELADA }, VISITA, tecnico)?.status).toBe(403);
  });

  it("resending the technician and date already stored is not a change", () => {
    const corpo = { technician_id: DONO, scheduled_date: "2026-05-04T12:00:00.000Z", summary: "<p>x</p>" };
    expect(findVisitDenial(corpo, VISITA, tecnico)).toBeNull();
  });

  it("whoever manages changes technician and date, cancels and edits any report", () => {
    expect(findVisitDenial({ technician_id: DONO, scheduled_date: null }, VISITA, gestor)).toBeNull();
    expect(findVisitDenial({ status: VISIT_STATUS.CANCELADA }, VISITA, gestor)).toBeNull();
    expect(findVisitDenial({ summary: "<p>x</p>" }, VISITA, gestor)).toBeNull();
  });

  it("a closed visit is changed only by whoever manages", () => {
    const encerrada = { ...VISITA, status: VISIT_STATUS.CONCLUIDA };
    expect(findVisitDenial({ summary: "<p>x</p>" }, encerrada, tecnico)?.status).toBe(409);
    expect(findReportDenial(encerrada, tecnico)?.status).toBe(409);
    expect(findVisitDenial({ status: VISIT_STATUS.RELATORIO }, encerrada, gestor)).toBeNull();
  });
});

describe("overdue and list filters", () => {
  const agora = new Date("2026-05-10T15:00:00Z");

  it("overdue means it was left for a previous day and was not closed", () => {
    const ontem = new Date("2026-05-09T15:00:00Z");
    const hojeCedo = new Date("2026-05-10T11:00:00Z");
    expect(isVisitOverdue({ scheduledDate: ontem, status: VISIT_STATUS.AGENDADA }, agora)).toBe(true);
    expect(isVisitOverdue({ scheduledDate: ontem, status: VISIT_STATUS.RELATORIO }, agora)).toBe(true);
    expect(isVisitOverdue({ scheduledDate: hojeCedo, status: VISIT_STATUS.AGENDADA }, agora)).toBe(false);
    expect(isVisitOverdue({ scheduledDate: ontem, status: VISIT_STATUS.CONCLUIDA }, agora)).toBe(false);
    expect(isVisitOverdue({ scheduledDate: ontem, status: VISIT_STATUS.CANCELADA }, agora)).toBe(false);
    expect(isVisitOverdue({ scheduledDate: null, status: VISIT_STATUS.AGENDADA }, agora)).toBe(false);
  });

  it("builds the filter by technician, entity, period and status", () => {
    const where = buildVisitListWhere(
      "ws",
      { technician_id: DONO, entity_id: OUTRO, date_from: "2026-05-01", date_to: "2026-05-31", status: "0" },
      agora
    );
    expect(where).toMatchObject({ workspaceId: "ws", deletedAt: null, technicianId: DONO, entityId: OUTRO, status: 0 });
    expect(where.scheduledDate.gte.toISOString()).toBe("2026-05-01T04:00:00.000Z");
    expect(where.scheduledDate.lte.toISOString()).toBe("2026-06-01T03:59:59.999Z");
  });

  it("overdue adds today's edge to the period and excludes closed ones", () => {
    const where = buildVisitListWhere("ws", { overdue: "true", date_from: "2026-01-01" }, agora);
    expect(where.scheduledDate.lt).toEqual(inicioDeHoje(0, agora));
    expect(where.scheduledDate.gte).toBeInstanceOf(Date);
    expect(where.status).toEqual({ notIn: [VISIT_STATUS.CONCLUIDA, VISIT_STATUS.CANCELADA] });
  });

  it("a status that is not a number is ignored instead of becoming an error", () => {
    expect(buildVisitListWhere("ws", { status: "abc" }, agora).status).toBeUndefined();
  });
});
