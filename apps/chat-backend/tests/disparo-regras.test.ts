/**
 * Mass send: pure rules (phone, recipients without repetition, pace,
 * reading what arrives in the routes and run summary). No database.
 */
import { describe, expect, it } from "bun:test";
import {
  DISPARO_ITEM_STATUS,
  buildDestinatarios,
  getIntervaloMs,
  getTipoDoArquivo,
  isHoraDoProximoEnvio,
  normalizeTelefoneDisparo,
  readArquivo,
  readFiltros,
  readMensagem,
  readRitmo,
  summarizeItens,
} from "@/disparo/regras";

describe("normalizeTelefoneDisparo", () => {
  it("adds country code 55 and the ninth digit to the old mobile number", () => {
    expect(normalizeTelefoneDisparo("(67) 9999-0000")).toBe("5567999990000");
    expect(normalizeTelefoneDisparo("556799990000")).toBe("5567999990000");
  });

  it("keeps the mobile number that already has the ninth digit", () => {
    expect(normalizeTelefoneDisparo("67 99999-0000")).toBe("5567999990000");
    expect(normalizeTelefoneDisparo("+55 67 99999-0000")).toBe("5567999990000");
  });

  it("does not invent a ninth digit for a landline", () => {
    expect(normalizeTelefoneDisparo("(67) 3321-0000")).toBe("556733210000");
  });

  it("rejects what is not a Brazilian phone", () => {
    expect(normalizeTelefoneDisparo("123")).toBeNull();
    expect(normalizeTelefoneDisparo(null)).toBeNull();
    expect(normalizeTelefoneDisparo("sem telefone")).toBeNull();
    expect(normalizeTelefoneDisparo("1 800 555 0000 99")).toBeNull();
  });
});

const contato = (contactId: string, phone: string | null) => ({
  contactId,
  name: `Pessoa ${contactId}`,
  entityName: "Prefeitura",
  phone,
});

describe("buildDestinatarios", () => {
  it("one item per phone: the same number with and without the ninth digit counts once", () => {
    const r = buildDestinatarios([
      contato("a", "67 9999-0000"),
      contato("b", "5567999990000"),
      contato("c", "67 3321-0000"),
    ]);
    expect(r.destinatarios.map((d) => d.telefone)).toEqual(["5567999990000", "556733210000"]);
    expect(r.destinatarios[0]!.contactId).toBe("a");
    expect(r.repetidos).toBe(1);
    expect(r.withoutTelefone).toBe(0);
  });

  it("counts those left out for not having a valid phone", () => {
    const r = buildDestinatarios([contato("a", null), contato("b", "12"), contato("c", "67999990000")]);
    expect(r.destinatarios).toHaveLength(1);
    expect(r.withoutTelefone).toBe(2);
  });
});

describe("pace", () => {
  it("20 per minute is one send every 3 seconds", () => {
    expect(getIntervaloMs(20)).toBe(3000);
    expect(getIntervaloMs(60)).toBe(1000);
  });

  it("sends the first immediately and waits the interval for the next", () => {
    const agora = new Date("2026-09-22T12:00:10Z");
    expect(isHoraDoProximoEnvio(null, agora, 20)).toBe(true);
    expect(isHoraDoProximoEnvio(new Date("2026-09-22T12:00:08Z"), agora, 20)).toBe(false);
    expect(isHoraDoProximoEnvio(new Date("2026-09-22T12:00:07Z"), agora, 20)).toBe(true);
  });

  it("accepts 1 to 60 messages per minute", () => {
    expect(readRitmo({ mensagens_por_minuto: 30 })).toEqual({ ok: true, data: 30 });
    expect(readRitmo({ mensagens_por_minuto: "12" })).toEqual({ ok: true, data: 12 });
    for (const invalido of [0, 61, 2.5, "abc", null]) {
      const r = readRitmo({ mensagens_por_minuto: invalido });
      expect(r.ok).toBe(false);
      expect(r.ok ? [] : r.errors.map((e) => e.path)).toEqual(["mensagens_por_minuto"]);
    }
  });
});

describe("readFiltros", () => {
  const uuid = "0194f0c2-0000-7000-8000-000000000001";

  it("all filters are optional", () => {
    expect(readFiltros({})).toEqual({
      ok: true,
      data: { entityType: null, entityId: null, projectId: null, contactTypeIds: [] },
    });
  });

  it("reads entity type, entity and system", () => {
    expect(readFiltros({ entity_type: "3", entity_id: uuid, project_id: uuid })).toEqual({
      ok: true,
      data: { entityType: 3, entityId: uuid, projectId: uuid, contactTypeIds: [] },
    });
  });

  it("reads more than one contact type, without repeating", () => {
    const outro = "0194f0c2-0000-7000-8000-000000000002";
    const r = readFiltros({ contact_type_ids: [uuid, outro, uuid] });
    expect(r.ok && r.data.contactTypeIds).toEqual([uuid, outro]);
  });

  it("invalid contact type returns in the field", () => {
    const r = readFiltros({ contact_type_ids: [uuid, "x"] });
    expect(r.ok ? [] : r.errors).toEqual([{ path: "contact_type_ids", message: "Invalid contact type." }]);
    expect(readFiltros({ contact_type_ids: "x" }).ok).toBe(false);
  });

  it("rejects each invalid field on its own path", () => {
    const r = readFiltros({ entity_type: -1, entity_id: "x", project_id: 5 });
    expect(r.ok ? [] : r.errors.map((e) => e.path)).toEqual(["entity_type", "entity_id", "project_id"]);
  });
});

describe("readMensagem", () => {
  it("requires a title and text or a file", () => {
    const r = readMensagem({ titulo: " ", texto: "" }, false);
    expect(r.ok ? [] : r.errors).toEqual([
      { path: "titulo", message: "Enter the title." },
      { path: "texto", message: "Write the text or attach a file." },
    ]);
  });

  it("with a file, the text becomes the caption and may be empty", () => {
    expect(readMensagem({ titulo: "Aviso", texto: "" }, true)).toEqual({
      ok: true,
      data: { titulo: "Aviso", texto: null },
    });
  });

  it("trims the title and keeps the text line breaks", () => {
    expect(readMensagem({ titulo: "  Aviso ", texto: "Linha 1\nLinha 2" }, false)).toEqual({
      ok: true,
      data: { titulo: "Aviso", texto: "Linha 1\nLinha 2" },
    });
  });
});

describe("file", () => {
  it("accepts image and PDF", () => {
    expect(getTipoDoArquivo("image/png")).toBe("image");
    expect(getTipoDoArquivo("image/jpeg")).toBe("image");
    expect(getTipoDoArquivo("application/pdf")).toBe("document");
    expect(getTipoDoArquivo("application/zip")).toBeNull();
  });

  it("rejects another format and a file that is too large", () => {
    expect(readArquivo({ type: "application/zip", size: 10 }).ok).toBe(false);
    expect(readArquivo({ type: "image/png", size: 11 * 1024 * 1024 }).ok).toBe(false);
    expect(readArquivo({ type: "application/pdf", size: 1024 })).toEqual({ ok: true, data: "document" });
  });
});

describe("summarizeItens", () => {
  it("sums by status and tells whether anything is still left to send", () => {
    const r = summarizeItens([
      { status: DISPARO_ITEM_STATUS.ENVIADO, total: 3 },
      { status: DISPARO_ITEM_STATUS.FALHOU, total: 1 },
      { status: DISPARO_ITEM_STATUS.PENDENTE, total: 2 },
    ]);
    expect(r).toEqual({ total: 6, pendente: 2, processando: 0, enviado: 3, falhou: 1, cancelado: 0, emAberto: 2 });
  });
});
