/**
 * Message board: pure screen rules (history query, form
 * payload, field errors and the mandatory notice message).
 * Run with `bun test core/components/mural`.
 */
import { describe, expect, it } from "bun:test";
import {
  buildMuralQuery,
  buildRecadoPayload,
  countRecadosNovos,
  editorInicial,
  getAvisoAtual,
  getFieldErrors,
  isMuralEvent,
  MURAL_FORM_VAZIO,
  toRecadoForm,
} from "./helpers";

describe("buildMuralQuery", () => {
  it("carries only what was filled in", () => {
    expect(buildMuralQuery({ desde: "2026-09-01", ate: "", perPage: 20 })).toBe("?desde=2026-09-01&per_page=20");
  });

  it("inactive and cursor are included when requested", () => {
    expect(buildMuralQuery({ inactive: true, cursor: "20:1:0" })).toBe("?inactive=true&cursor=20%3A1%3A0");
  });

  it("without a filter it generates no question mark", () => {
    expect(buildMuralQuery({})).toBe("");
  });
});

describe("buildRecadoPayload", () => {
  it("trims the title spaces and sends empty validity and attachment as null", () => {
    const payload = buildRecadoPayload({ ...MURAL_FORM_VAZIO, title: "  Aviso  ", description_html: "<p>x</p>" });
    expect(payload).toEqual({
      title: "Aviso",
      description_html: "<p>x</p>",
      is_pinned: false,
      is_required: false,
      expires_at: null,
      attachment_id: null,
    });
  });
});

describe("toRecadoForm", () => {
  it("opens the existing message in the form format", () => {
    const form = toRecadoForm({
      title: "T",
      description_html: "<p>x</p>",
      is_pinned: true,
      is_required: false,
      expires_at: "2026-09-30T23:59:59.999Z",
      attachment: { id: "a1", name: "cartaz.pdf", size: 1, mime_type: null, url: "/x" },
    });
    expect(form).toMatchObject({ title: "T", is_pinned: true, attachment_id: "a1", attachment_name: "cartaz.pdf" });
    expect(form.expires_at).toMatch(/^2026-09-30$|^2026-10-01$/);
  });

  it("without a message returns the empty form", () => {
    expect(toRecadoForm(null)).toEqual(MURAL_FORM_VAZIO);
  });
});

describe("editorInicial", () => {
  const recado = {
    title: "T",
    description_html: '<p class="editor-paragraph-block">Reunião na sexta.</p>',
    is_pinned: false,
    is_required: false,
    expires_at: null,
    attachment: null,
  };

  it("the editor opens with the text of the message being edited", () => {
    expect(editorInicial(toRecadoForm(recado))).toBe(recado.description_html);
  });

  it("new message opens with a blank paragraph", () => {
    expect(editorInicial(MURAL_FORM_VAZIO)).toBe("<p></p>");
  });

  // The regression this covers: the editor mounted with the text of an earlier
  // opening while the form state was already empty, and the API refused
  // "Escreva o recado." with the text in view.
  it("what the editor shows is what goes to the API", () => {
    const form = toRecadoForm(recado);
    expect(buildRecadoPayload(form).description_html).toBe(editorInicial(form));
  });
});

describe("getFieldErrors", () => {
  it("turns the API list into a map by field", () => {
    const erro = { detail: "Revise", errors: [{ path: "title", message: "Informe o título do recado." }] };
    expect(getFieldErrors(erro)).toEqual({ title: "Informe o título do recado." });
  });

  it("error without a list becomes an empty map", () => {
    expect(getFieldErrors(undefined)).toEqual({});
  });
});

describe("getAvisoAtual", () => {
  it("is the first pending one not yet confirmed in this session", () => {
    const pendentes = [{ id: "a" }, { id: "b" }];
    expect(getAvisoAtual(pendentes, new Set(["a"]))?.id).toBe("b");
    expect(getAvisoAtual(pendentes, new Set(["a", "b"]))).toBeUndefined();
    expect(getAvisoAtual(undefined, new Set())).toBeUndefined();
  });
});

describe("countRecadosNovos", () => {
  it("counts only the ones the person has not read yet", () => {
    expect(countRecadosNovos([{ is_read: false }, { is_read: true }, { is_read: false }])).toBe(2);
  });

  it("without a list, or with everything read, there is no new message and the home card stays compact", () => {
    expect(countRecadosNovos(undefined)).toBe(0);
    expect(countRecadosNovos([{ is_read: true }])).toBe(0);
  });
});

describe("isMuralEvent", () => {
  it("reacts only to a message board event", () => {
    expect(isMuralEvent({ entity: "mural", action: "create" })).toBe(true);
    expect(isMuralEvent({ entity: "issue", action: "create" })).toBe(false);
  });
});
