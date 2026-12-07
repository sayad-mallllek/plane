/**
 * Technical visit status: the Plane status table and the translation of the legacy SAC.
 *
 * The old importer wrote `visita_situacao === 1 ? 1 : 0` and brought only the visits
 * with `visita_status = 1`. In Plane 1 is "In Progress": every visit already completed
 * in the SAC showed up as in progress, and the cancelled ones did not even arrive. Pure functions, no database.
 */
import { describe, expect, it } from "bun:test";
import {
  getLegacyImportStatusV1,
  LEGACY_VISITA_STATUS_SQL,
  mapLegacyVisitStatus,
  planVisitStatusCorrections,
} from "@modules/technical-visit/legacy-visit-status";
import { getVisitStatusLabel, VISIT_STATUS } from "@modules/technical-visit/visit-status";

describe("VISIT_STATUS", () => {
  it("keeps the codes stored in the database", () => {
    expect(VISIT_STATUS).toEqual({
      AGENDADA: 0,
      EM_ANDAMENTO: 1,
      RELATORIO: 2,
      AGUARDANDO_ASSINATURA: 3,
      CONCLUIDA: 4,
      CANCELADA: 5,
    });
  });

  it("translates the code to the screen label", () => {
    expect(getVisitStatusLabel(VISIT_STATUS.CONCLUIDA)).toBe("Completed");
    expect(getVisitStatusLabel(VISIT_STATUS.CANCELADA)).toBe("Cancelled");
    expect(getVisitStatusLabel(99)).toBe("Unknown");
  });
});

describe("mapLegacyVisitStatus", () => {
  it("status 0 is a scheduled visit", () => {
    expect(mapLegacyVisitStatus({ visita_situacao: 0, visita_status: 1 })).toBe(VISIT_STATUS.AGENDADA);
  });

  it("status 1 is a completed visit, not in progress", () => {
    expect(mapLegacyVisitStatus({ visita_situacao: 1, visita_status: 1 })).toBe(VISIT_STATUS.CONCLUIDA);
  });

  it("status 0 is a cancelled visit, whatever the situation", () => {
    expect(mapLegacyVisitStatus({ visita_situacao: 0, visita_status: 0 })).toBe(VISIT_STATUS.CANCELADA);
    expect(mapLegacyVisitStatus({ visita_situacao: 1, visita_status: 0 })).toBe(VISIT_STATUS.CANCELADA);
  });

  it("accepts the number as text", () => {
    expect(mapLegacyVisitStatus({ visita_situacao: "1", visita_status: "1" })).toBe(VISIT_STATUS.CONCLUIDA);
    expect(mapLegacyVisitStatus({ visita_situacao: "0", visita_status: "0" })).toBe(VISIT_STATUS.CANCELADA);
  });

  it("null status does NOT become cancelled (Number(null) would be 0)", () => {
    expect(mapLegacyVisitStatus({ visita_situacao: 1, visita_status: null })).toBe(VISIT_STATUS.CONCLUIDA);
  });

  it("unknown situation falls back to scheduled", () => {
    expect(mapLegacyVisitStatus({ visita_situacao: 7, visita_status: 1 })).toBe(VISIT_STATUS.AGENDADA);
    expect(mapLegacyVisitStatus({ visita_situacao: null, visita_status: 1 })).toBe(VISIT_STATUS.AGENDADA);
  });
});

describe("getLegacyImportStatusV1", () => {
  it("reproduces what the old importer wrote", () => {
    expect(getLegacyImportStatusV1({ visita_situacao: 1, visita_status: 1 })).toBe(1);
    expect(getLegacyImportStatusV1({ visita_situacao: 0, visita_status: 1 })).toBe(0);
    expect(getLegacyImportStatusV1({ visita_situacao: "1", visita_status: 0 })).toBe(1);
  });
});

describe("LEGACY_VISITA_STATUS_SQL", () => {
  it("brings the active and the cancelled ones", () => {
    expect(LEGACY_VISITA_STATUS_SQL).toBe("v.visita_status IN (0, 1)");
  });
});

describe("planVisitStatusCorrections", () => {
  it("groups by (from, to) and only lists what changes", () => {
    const plano = planVisitStatusCorrections([
      { visita_id: 10, visita_situacao: 1, visita_status: 1 },
      { visita_id: 11, visita_situacao: 1, visita_status: 1 },
      { visita_id: 12, visita_situacao: 0, visita_status: 1 },
      { visita_id: 13, visita_situacao: 0, visita_status: 0 },
      { visita_id: 14, visita_situacao: 1, visita_status: 0 },
    ]);

    expect(plano).toEqual([
      { from: 1, to: VISIT_STATUS.CONCLUIDA, legacyIds: [10, 11] },
      { from: 0, to: VISIT_STATUS.CANCELADA, legacyIds: [13] },
      { from: 1, to: VISIT_STATUS.CANCELADA, legacyIds: [14] },
    ]);
  });

  it("a scheduled visit in the legacy generates no correction (it was already right)", () => {
    expect(planVisitStatusCorrections([{ visita_id: 1, visita_situacao: 0, visita_status: 1 }])).toEqual([]);
  });

  it("ignores a row without id", () => {
    expect(planVisitStatusCorrections([{ visita_id: null, visita_situacao: 1, visita_status: 1 }])).toEqual([]);
  });
});
