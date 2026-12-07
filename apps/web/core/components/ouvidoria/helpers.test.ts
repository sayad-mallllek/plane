/**
 * Ombudsman, anonymous report, résumés and email list: pure screen rules
 * (queries, list to copy, "action" step of the robot flow).
 * Run with `bun test core/components/ouvidoria`.
 */
import { describe, expect, it } from "bun:test";
import {
  ACOES,
  buildContatoEmailQuery,
  buildCurriculoQuery,
  buildOuvidoriaQuery,
  buildLinkDeInscricao,
  buildPaginaCursor,
  formatDia,
  formatEmailsParaCopiar,
  isOuvidoriaEvent,
  rotuloDaOrigem,
  updatePassoDeAcao,
} from "./helpers";

describe("matrix actions", () => {
  it("the keys are those of the api-ts catalog", () => {
    expect(ACOES).toEqual({
      OUVIDORIA_READ: "ouvidoria.read",
      OUVIDORIA_CRIAR_SOLICITACAO: "ouvidoria.criar_solicitacao",
      DENUNCIA_READ: "denuncia.read",
      CURRICULO_READ: "curriculo.read",
      CONTATO_EXPORT: "contato.export",
    });
  });
});

describe("queries", () => {
  it("ombudsman: type and read only when chosen", () => {
    expect(buildOuvidoriaQuery({ kind: "", read: "", cursor: undefined })).toBe("");
    expect(buildOuvidoriaQuery({ kind: "sugestao", read: "false", cursor: "20:1:0" })).toBe(
      "?kind=sugestao&read=false&cursor=20%3A1%3A0"
    );
  });

  it("résumés: vacancy, read and interviewed", () => {
    expect(buildCurriculoQuery({ position: " prog ", read: "true", interviewed: "", cursor: undefined })).toBe(
      "?position=prog&read=true"
    );
  });

  it("email list: systems separated by comma and internal ones only when checked", () => {
    expect(
      buildContatoEmailQuery({ entityId: "e1", entityType: "", projectIds: ["p1", "p2"], isWithMembers: true })
    ).toBe("?entity_id=e1&project_ids=p1%2Cp2&include_members=true");
    expect(buildContatoEmailQuery({ entityId: "", entityType: "0", projectIds: [], isWithMembers: false })).toBe(
      "?entity_type=0"
    );
  });

  it("page cursor in the API format", () => {
    expect(buildPaginaCursor(20, 0)).toBeUndefined();
    expect(buildPaginaCursor(20, 2)).toBe("20:2:0");
  });
});

describe("formatEmailsParaCopiar", () => {
  it("separates by semicolon, which is what Outlook and Gmail accept in BCC", () => {
    expect(formatEmailsParaCopiar(["a@b.com", "c@d.com"])).toBe("a@b.com; c@d.com");
    expect(formatEmailsParaCopiar([])).toBe("");
  });
});

describe("formatDia", () => {
  it("shows the day of the report without converting time zone (it cannot go back a day)", () => {
    expect(formatDia("2026-09-22")).toBe("22/09/2026");
  });
});

describe("isOuvidoriaEvent", () => {
  it("only the ombudsman events update the counter", () => {
    expect(isOuvidoriaEvent({ entity: "ouvidoria" })).toBe(true);
    expect(isOuvidoriaEvent({ entity: "mural" })).toBe(false);
  });
});

describe("updatePassoDeAcao", () => {
  const passo = { type: "action", destino: "ouvidoria", params: { tipo: "sugestao" }, prompts: { cnpj: "CNPJ?" } };

  it("changing the destination clears parameters and questions of the previous destination", () => {
    expect(updatePassoDeAcao(passo, { destino: "curriculo" })).toEqual({
      type: "action",
      destino: "curriculo",
      params: {},
      prompts: {},
    });
  });

  it("parameter and question enter without erasing the others; empty question goes back to the default", () => {
    expect(updatePassoDeAcao(passo, { param: ["tipo", "reclamacao"] }).params).toEqual({ tipo: "reclamacao" });
    expect(updatePassoDeAcao(passo, { prompt: ["mensagem", "Conte"] }).prompts).toEqual({
      cnpj: "CNPJ?",
      mensagem: "Conte",
    });
    expect(updatePassoDeAcao(passo, { prompt: ["cnpj", ""] }).prompts).toEqual({});
  });
});

describe("résumé application via the site", () => {
  it("the public link takes the workspace in the query", () => {
    expect(buildLinkDeInscricao("https://quality.exemplo.br", "quality")).toBe(
      "https://quality.exemplo.br/trabalhe-conosco?workspace=quality"
    );
  });

  it("address with a trailing slash does not become a double slash", () => {
    expect(buildLinkDeInscricao("https://quality.exemplo.br/", "quality")).toBe(
      "https://quality.exemplo.br/trabalhe-conosco?workspace=quality"
    );
  });

  it("origin of the résumé in people's words", () => {
    expect(rotuloDaOrigem("site")).toBe("Site");
    expect(rotuloDaOrigem("chat")).toBe("WhatsApp");
    expect(rotuloDaOrigem("qualquer-outra")).toBe("WhatsApp");
  });
});
