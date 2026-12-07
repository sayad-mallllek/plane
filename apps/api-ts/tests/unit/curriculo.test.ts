/**
 * Résumés: the PDF the bot receives, screen filters, marking read and
 * interviewed, permanent deletion (file + record) and the retention period
 * from the LGPD. DAO and storage mocked; no database.
 */
import { describe, expect, it, mock } from "bun:test";
import {
  RETENCAO_PADRAO_DIAS,
  buildCurriculoWhere,
  buildMarcacao,
  isVencido,
  validateCurriculoInput,
  validatePdf,
  validateRetencao,
} from "@modules/curriculo/curriculo.rules";
import { createCurriculoService, type CurriculoDeps } from "@modules/curriculo/curriculo.service";
import { FieldValidationError, NotFoundError } from "@utils/erro-de-dominio";

const WS = "11111111-1111-4111-8111-111111111111";
const AGORA = new Date("2026-09-22T15:00:00.000Z");
const PDF = new Blob(["%PDF-1.7\n..."], { type: "application/pdf" });

describe("validatePdf", () => {
  it("accepts a PDF by type and by content", async () => {
    expect(await validatePdf(PDF)).toEqual([]);
  });

  it("rejects a missing file, one that is not a PDF or one that only claims to be a PDF", async () => {
    expect(await validatePdf(null)).toEqual([{ path: "file", message: "Send the résumé as a PDF." }]);
    expect(await validatePdf(new Blob(["oi"], { type: "text/plain" }))).toEqual([
      { path: "file", message: "The uploaded file is not a PDF. Send the résumé as a PDF." },
    ]);
    expect(await validatePdf(new Blob(["MZ..."], { type: "application/pdf" }))).toEqual([
      { path: "file", message: "The uploaded file is not a PDF. Send the résumé as a PDF." },
    ]);
  });

  it("rejects a PDF over 10 MB", async () => {
    const grande = new Blob(["%PDF-", new Uint8Array(10 * 1024 * 1024)], { type: "application/pdf" });
    expect(await validatePdf(grande)).toEqual([{ path: "file", message: "The PDF can be at most 10 MB." }]);
  });
});

describe("validateCurriculoInput", () => {
  it("name and position are required", () => {
    expect(validateCurriculoInput({}).errors).toEqual([
      { path: "name", message: "Enter the name." },
      { path: "position", message: "Enter the position of interest." },
    ]);
  });

  it("cleans the fields", () => {
    const { data } = validateCurriculoInput({ name: " Ana ", position: " Programador ", phone: "5567", message: "" });
    expect(data).toEqual({
      name: "Ana",
      position: "Programador",
      phone: "5567",
      email: null,
      city: null,
      message: null,
      chatSessionId: null,
      source: "chat",
      consentAt: null,
    });
  });
});

describe("buildCurriculoWhere", () => {
  it("filtra vaga por trecho, lido e entrevistado", () => {
    expect(buildCurriculoWhere(WS, { position: "prog", read: "false", interviewed: "true" })).toEqual({
      workspaceId: WS,
      position: { contains: "prog", mode: "insensitive" },
      readAt: null,
      interviewedAt: { not: null },
    });
    expect(buildCurriculoWhere(WS, {})).toEqual({ workspaceId: WS });
  });
});

describe("buildMarcacao", () => {
  it("marking records who and when; unmarking clears both", () => {
    expect(buildMarcacao({ is_read: true, is_interviewed: false }, "u1", AGORA)).toEqual({
      readAt: AGORA,
      readById: "u1",
      interviewedAt: null,
      interviewedById: null,
    });
    expect(buildMarcacao({}, "u1", AGORA)).toEqual({});
  });
});

describe("retention", () => {
  it("default period of one year", () => {
    expect(RETENCAO_PADRAO_DIAS).toBe(365);
  });

  it("expires after the period, not on the day", () => {
    const recebido = new Date("2025-09-22T15:00:00.000Z");
    expect(isVencido(recebido, 365, AGORA)).toBe(false);
    expect(isVencido(recebido, 364, AGORA)).toBe(true);
  });

  it("prazo entre 30 e 3650 dias, inteiro", () => {
    expect(validateRetencao(180)).toEqual([]);
    expect(validateRetencao(10)).toEqual([
      { path: "retention_days", message: "Enter a period between 30 and 3650 days." },
    ]);
    expect(validateRetencao("abc")).toHaveLength(1);
    expect(validateRetencao(40.5)).toHaveLength(1);
  });
});

const linha = (over: Record<string, unknown> = {}) => ({
  id: "c1",
  receivedAt: AGORA,
  workspaceId: WS,
  name: "Ana",
  phone: null,
  position: "Programador",
  message: null,
  fileKey: "curriculos/ws/c1.pdf",
  fileName: "curriculo.pdf",
  fileSize: 10,
  chatSessionId: null,
  readAt: null,
  readById: null,
  interviewedAt: null,
  interviewedById: null,
  ...over,
});

const makeService = (over: Record<string, unknown> = {}) => {
  const dao = {
    create: mock(async (data: any) => linha(data)),
    findMany: mock(async () => [linha()]),
    count: mock(async () => 1),
    findOne: mock(async () => linha()),
    update: mock(async (_id: string, data: any) => linha(data)),
    remove: mock(async () => undefined),
    findPositions: mock(async () => ["Programador"]),
    findUsuarios: mock(async () => []),
    findConfig: mock(async () => null),
    saveConfig: mock(async (_ws: string, dias: number) => ({ workspaceId: WS, retentionDays: dias })),
    findRecebidosAntesDe: mock(async () => []),
    findConfigs: mock(async () => []),
    ...over,
  } as unknown as CurriculoDeps["dao"];
  const storage = { save: mock(async () => undefined), remove: mock(async () => undefined) };
  const service = createCurriculoService({ dao, storage, now: () => AGORA, newId: () => "c1" });
  return { service, dao, storage };
};

describe("CurriculoService.create", () => {
  it("stores the PDF in storage and records it", async () => {
    const { service, dao, storage } = makeService();
    const dto = await service.create(WS, { name: "Ana", position: "Programador" }, PDF, "meu cv.pdf");
    expect((storage.save as any).mock.calls[0][0]).toBe(`curriculos/${WS}/c1.pdf`);
    expect((dao.create as any).mock.calls[0][0]).toMatchObject({
      id: "c1",
      workspaceId: WS,
      fileKey: `curriculos/${WS}/c1.pdf`,
      fileName: "meu cv.pdf",
      fileSize: PDF.size,
    });
    expect(dto).toMatchObject({ id: "c1", name: "Ana", position: "Programador", is_read: false });
  });

  it("not a PDF: rejects without saving anything", async () => {
    const { service, dao, storage } = makeService();
    const erro = await service.create(WS, { name: "Ana", position: "X" }, new Blob(["x"]), "x.doc").catch((e) => e);
    expect(erro).toBeInstanceOf(FieldValidationError);
    expect(storage.save).not.toHaveBeenCalled();
    expect(dao.create).not.toHaveBeenCalled();
  });
});

describe("CurriculoService.remove", () => {
  it("permanent deletion: deletes the file and the record", async () => {
    const { service, dao, storage } = makeService();
    await service.remove(WS, "c1");
    expect((storage.remove as any).mock.calls[0][0]).toBe("curriculos/ws/c1.pdf");
    expect((dao.remove as any).mock.calls[0][0]).toBe("c1");
  });

  it("from another workspace: not found", async () => {
    const { service } = makeService({ findOne: mock(async () => null) });
    expect(service.remove(WS, "c1")).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe("CurriculoService.purgeExpired", () => {
  it("deletes only what is past the retention period of its own workspace", async () => {
    const OUTRO = "22222222-2222-4222-8222-222222222222";
    const antigo = linha({ id: "velho", receivedAt: new Date("2026-01-01T00:00:00.000Z") });
    const doOutro = linha({ id: "outro", workspaceId: OUTRO, receivedAt: new Date("2026-01-01T00:00:00.000Z") });
    const { service, dao, storage } = makeService({
      findConfigs: mock(async () => [{ workspaceId: WS, retentionDays: 30 }]),
      findRecebidosAntesDe: mock(async () => [antigo, doOutro]),
    });
    const apagados = await service.purgeExpired();
    // A workspace without configuration uses the default of 365 days: the January one stays.
    expect(apagados.map((c) => c.id)).toEqual(["velho"]);
    expect((dao.remove as any).mock.calls).toEqual([["velho"]]);
    expect(storage.remove).toHaveBeenCalledTimes(1);
  });
});
