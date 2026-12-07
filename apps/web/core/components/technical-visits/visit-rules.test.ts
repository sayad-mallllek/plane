/**
 * Screen rules for the technical visit: API errors per field, attendance list
 * sheets, list parameters and what the person may edit. Pure.
 * Run with `bun test core/components/technical-visits`.
 */
import { describe, expect, it } from "bun:test";
import {
  buildTechnicianNames,
  buildTrainingSheets,
  buildVisitListParams,
  findFotosDaVisita,
  getVisitEditMode,
  mapVisitErrors,
} from "./visit-rules";

describe("mapVisitErrors", () => {
  it("indexes the API messages by field, the first one wins", () => {
    const erros = mapVisitErrors({
      detail: "A visita ainda não pode ser encerrada.",
      errors: [
        { path: "summary", message: "Informe o resumo da visita." },
        { path: "finished_at", message: "Informe a data e a hora de fim." },
        { path: "finished_at", message: "O fim deve ser depois do início." },
      ],
    });
    expect(erros).toEqual({ summary: "Informe o resumo da visita.", finished_at: "Informe a data e a hora de fim." });
  });

  it("a response without field errors becomes an empty object", () => {
    expect(mapVisitErrors({ detail: "Sua função não permite esta ação." })).toEqual({});
    expect(mapVisitErrors(undefined)).toEqual({});
  });
});

describe("buildTrainingSheets", () => {
  const visita = {
    projects: [
      { id: "p2", name: "Folha", identifier: "FOLHA" },
      { id: "p1", name: "Contábil", identifier: "CONTAB" },
    ],
    modules: [
      { id: "m1", name: "Cálculo", project_id: "p2" },
      { id: "m2", name: "Empenho", project_id: "p1" },
      { id: "m3", name: "eSocial", project_id: "p2" },
    ],
    contact_records: [
      { id: "c1", name: "Maria" },
      { id: "c2", name: "João" },
    ],
  };

  it("one sheet per system, with its features and who received the technician", () => {
    const folhas = buildTrainingSheets(visita, 5);
    expect(folhas.map((f) => f.sistema)).toEqual(["Folha", "Contábil"]);
    expect(folhas[0].funcionalidades).toEqual(["Cálculo", "eSocial"]);
    expect(folhas[1].funcionalidades).toEqual(["Empenho"]);
    expect(folhas[0].participantes).toEqual(["Maria", "João", "", "", ""]);
  });

  it("more participants than rows does not cut anyone off", () => {
    expect(buildTrainingSheets(visita, 1)[0].participantes).toEqual(["Maria", "João"]);
  });

  it("a visit with no system still prints a sheet", () => {
    const folhas = buildTrainingSheets({ projects: [], modules: [], contact_records: [] }, 2);
    expect(folhas).toHaveLength(1);
    expect(folhas[0].sistema).toBeNull();
    expect(folhas[0].participantes).toEqual(["", ""]);
  });
});

describe("buildVisitListParams", () => {
  it("sends only the filled filters and the page in the cursor", () => {
    expect(
      buildVisitListParams(
        { status: null, technicianId: "u1", entityId: null, dateFrom: "2026-01-01", dateTo: "", overdue: true },
        2,
        25
      )
    ).toEqual({ technician_id: "u1", date_from: "2026-01-01", overdue: "true", cursor: "25:2:0" });
  });

  it("status zero (scheduled) is a filter, not the absence of a filter", () => {
    expect(buildVisitListParams({ status: 0 }, 0, 25)).toEqual({ status: "0", cursor: "25:0:0" });
  });
});

describe("getVisitEditMode", () => {
  const visita = { technician_id: "dono", status: 1 };

  it("who manages edits everything, even a closed visit", () => {
    expect(getVisitEditMode(visita, "outro", { canRegister: true, canManageAll: true })).toBe("tudo");
    expect(getVisitEditMode({ ...visita, status: 4 }, "outro", { canRegister: true, canManageAll: true })).toBe("tudo");
  });

  it("the owning technician edits the report, not the schedule", () => {
    expect(getVisitEditMode(visita, "dono", { canRegister: true, canManageAll: false })).toBe("relatorio");
  });

  it("a colleague, a visitor and a closed visit are read-only", () => {
    expect(getVisitEditMode(visita, "outro", { canRegister: true, canManageAll: false })).toBe("leitura");
    expect(getVisitEditMode(visita, "dono", { canRegister: false, canManageAll: false })).toBe("leitura");
    expect(getVisitEditMode({ ...visita, status: 5 }, "dono", { canRegister: true, canManageAll: false })).toBe(
      "leitura"
    );
  });
});

describe("buildTechnicianNames", () => {
  it("joins technician and 2nd technician", () => {
    expect(buildTechnicianNames({ technician: { display_name: "Ana" }, technician2: { display_name: "Rui" } })).toBe(
      "Ana and Rui"
    );
    expect(buildTechnicianNames({ technician: { display_name: "Ana" }, technician2: null })).toBe("Ana");
    expect(buildTechnicianNames({ technician: null, technician2: null })).toBe("");
  });
});

const anexo = (id: string, mime_type: string | null, name = `${id}.bin`) => ({
  id,
  name,
  size: 10,
  mime_type,
  uploaded_by: null,
  created_at: null,
});

describe("findFotosDaVisita", () => {
  it("returns only the attachments that are images, in the order they were attached", () => {
    const fotos = findFotosDaVisita([anexo("a", "image/jpeg"), anexo("b", "application/pdf"), anexo("c", "image/png")]);
    expect(fotos.map((f) => f.id)).toEqual(["a", "c"]);
  });

  it("recognizes the image by extension when the type is missing", () => {
    const fotos = findFotosDaVisita([anexo("a", null, "Foto.JPG"), anexo("b", null, "relatorio.pdf")]);
    expect(fotos.map((f) => f.id)).toEqual(["a"]);
  });

  it("accepts a visit with no attachments", () => {
    expect(findFotosDaVisita(undefined)).toEqual([]);
  });
});
