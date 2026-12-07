/**
 * Message board: pure rules (message validation, validity, history period,
 * and home order). No database; the routes are in tests/contract/mural.
 */
import { describe, expect, it } from "bun:test";
import {
  buildPeriodoDoMural,
  isRecadoVigente,
  selectRecadosDaHome,
  validateRecadoInput,
} from "@modules/mural/mural.rules";
import { fimDoDia, inicioDoDia } from "@utils/prazo";

const AGORA = new Date("2026-09-22T15:00:00.000Z");

const recado = (over: Partial<{ id: string; isPinned: boolean; isRead: boolean; publishedAt: Date }> = {}) => ({
  id: over.id ?? "r",
  isPinned: over.isPinned ?? false,
  isRead: over.isRead ?? false,
  publishedAt: over.publishedAt ?? AGORA,
});

describe("validateRecadoInput on create", () => {
  const valido = { title: "Feriado", description_html: "<p>Sem expediente na sexta.</p>" };

  it("accepts title and text and returns normalized data", () => {
    const r = validateRecadoInput(valido, { partial: false, now: AGORA });
    expect(r.errors).toEqual([]);
    expect(r.data).toMatchObject({
      title: "Feriado",
      descriptionHtml: "<p>Sem expediente na sexta.</p>",
      descriptionStripped: "Sem expediente na sexta.",
    });
  });

  it("requires a title, with the message on the field", () => {
    const r = validateRecadoInput({ ...valido, title: "   " }, { partial: false, now: AGORA });
    expect(r.errors).toEqual([{ path: "title", message: "Enter the message title." }]);
  });

  it("rejects a title over 200 characters", () => {
    const r = validateRecadoInput({ ...valido, title: "x".repeat(201) }, { partial: false, now: AGORA });
    expect(r.errors.map((e) => e.path)).toEqual(["title"]);
  });

  it("requires text; an empty editor paragraph does not count", () => {
    const r = validateRecadoInput({ ...valido, description_html: "<p></p>" }, { partial: false, now: AGORA });
    expect(r.errors).toEqual([{ path: "description_html", message: "Write the message." }]);
  });

  it("accepts a message with only an image", () => {
    const html = '<image-component src="abc"></image-component>';
    const r = validateRecadoInput({ ...valido, description_html: html }, { partial: false, now: AGORA });
    expect(r.errors).toEqual([]);
  });

  it("expiry as a plain date is valid until the end of the day", () => {
    const r = validateRecadoInput({ ...valido, expires_at: "2026-09-30" }, { partial: false, now: AGORA });
    expect(r.data.expiresAt).toEqual(fimDoDia(2026, 9, 30));
  });

  it("rejects an expiry that has passed and an unreadable expiry", () => {
    const passada = validateRecadoInput({ ...valido, expires_at: "2026-09-01" }, { partial: false, now: AGORA });
    expect(passada.errors).toEqual([{ path: "expires_at", message: "The expiry must be a future date." }]);
    const lixo = validateRecadoInput({ ...valido, expires_at: "amanhã" }, { partial: false, now: AGORA });
    expect(lixo.errors).toEqual([{ path: "expires_at", message: "Invalid expiry date." }]);
  });

  it("a null or empty expiry leaves no expiry", () => {
    const r = validateRecadoInput({ ...valido, expires_at: "" }, { partial: false, now: AGORA });
    expect(r.errors).toEqual([]);
    expect(r.data.expiresAt).toBeNull();
  });

  it("reads pinned, required, and attachment", () => {
    const anexo = "0198f7a4-1b2c-7d3e-8f40-123456789abc";
    const r = validateRecadoInput(
      { ...valido, is_pinned: true, is_required: true, attachment_id: anexo },
      { partial: false, now: AGORA }
    );
    expect(r.data).toMatchObject({ isPinned: true, isRequired: true, attachmentId: anexo });
  });

  it("rejects an attachment that is not an identifier", () => {
    const r = validateRecadoInput({ ...valido, attachment_id: "x" }, { partial: false, now: AGORA });
    expect(r.errors).toEqual([{ path: "attachment_id", message: "Invalid attachment." }]);
  });
});

describe("validateRecadoInput on edit", () => {
  it("only validates and returns what came in", () => {
    const r = validateRecadoInput({ is_active: false }, { partial: true, now: AGORA });
    expect(r.errors).toEqual([]);
    expect(r.data).toEqual({ isActive: false });
  });

  it("a submitted empty title is still forbidden", () => {
    const r = validateRecadoInput({ title: "" }, { partial: true, now: AGORA });
    expect(r.errors.map((e) => e.path)).toEqual(["title"]);
  });

  it("null clears expiry and attachment", () => {
    const r = validateRecadoInput({ expires_at: null, attachment_id: null }, { partial: true, now: AGORA });
    expect(r.data).toEqual({ expiresAt: null, attachmentId: null });
  });
});

describe("isRecadoVigente", () => {
  it("active and without expiry is valid", () => {
    expect(isRecadoVigente({ isActive: true, expiresAt: null }, AGORA)).toBe(true);
  });

  it("inactive or expired is not", () => {
    expect(isRecadoVigente({ isActive: false, expiresAt: null }, AGORA)).toBe(false);
    expect(isRecadoVigente({ isActive: true, expiresAt: new Date("2026-09-22T14:59:59Z") }, AGORA)).toBe(false);
  });
});

describe("buildPeriodoDoMural", () => {
  it("from and to as plain dates cover the whole days", () => {
    expect(buildPeriodoDoMural({ desde: "2026-09-01", ate: "2026-09-30" })).toEqual({
      gte: inicioDoDia(2026, 9, 1),
      lte: fimDoDia(2026, 9, 30),
    });
  });

  it("no period or garbage does not filter", () => {
    expect(buildPeriodoDoMural({})).toBeUndefined();
    expect(buildPeriodoDoMural({ desde: "ontem" })).toBeUndefined();
  });

  it("accepts only one of the ends", () => {
    expect(buildPeriodoDoMural({ ate: "2026-09-30" })).toEqual({ lte: fimDoDia(2026, 9, 30) });
  });
});

const hora = (h: number) => new Date(Date.UTC(2026, 8, 22, h));

describe("selectRecadosDaHome", () => {
  it("unread first, then pinned, then the newest", () => {
    const lista = [
      recado({ id: "lido-novo", isRead: true, publishedAt: hora(12) }),
      recado({ id: "fixado-lido", isRead: true, isPinned: true, publishedAt: hora(1) }),
      recado({ id: "nao-lido-velho", publishedAt: hora(2) }),
      recado({ id: "nao-lido-novo", publishedAt: hora(10) }),
    ];
    expect(selectRecadosDaHome(lista, 3).map((r) => r.id)).toEqual([
      "nao-lido-novo",
      "nao-lido-velho",
      "fixado-lido",
      "lido-novo",
    ]);
  });

  it("pinned and unread always appear; regular read ones respect the limit", () => {
    const lidos = Array.from({ length: 6 }, (_, i) => recado({ id: `lido-${i}`, isRead: true, publishedAt: hora(i) }));
    const fixados = Array.from({ length: 4 }, (_, i) =>
      recado({ id: `fixado-${i}`, isRead: true, isPinned: true, publishedAt: hora(i) })
    );
    const escolhidos = selectRecadosDaHome([...lidos, ...fixados], 2).map((r) => r.id);
    expect(escolhidos.filter((id) => id.startsWith("fixado"))).toHaveLength(4);
    expect(escolhidos.filter((id) => id.startsWith("lido"))).toEqual(["lido-5", "lido-4"]);
  });
});
