/**
 * Screen rules for the agent tools: readable time, phrase inserted in the
 * draft, technical customer data, field error and paused alert notice.
 * Pure. Run with `bun test core/components/chat/atendente`.
 */
import { describe, expect, it } from "bun:test";
import {
  applyTransferenciaNaLista,
  formatSegundos,
  groupFrases,
  insertFrase,
  isConversaDeOutroAtendente,
  listClientInfo,
  readErroDoCampo,
  readSessaoDaUrl,
  rotuloDoAlertaPausado,
  withSistemaDaConversa,
} from "./atendente-helpers";

describe("formatSegundos", () => {
  it("vazio, segundos, minutos e horas", () => {
    expect(formatSegundos(null)).toBe("-");
    expect(formatSegundos(45)).toBe("45 s");
    expect(formatSegundos(180)).toBe("3 min");
    expect(formatSegundos(3900)).toBe("1 h 05 min");
  });
});

describe("isConversaDeOutroAtendente", () => {
  it("another person's conversation is read-only", () => {
    expect(isConversaDeOutroAtendente({ assigned_attendant_id: "marcio" }, "mateus")).toBe(true);
    expect(isConversaDeOutroAtendente({ assigned_attendant_id: "marcio" }, undefined)).toBe(true);
  });

  it("one's own and the one with no owner yet accept replies", () => {
    expect(isConversaDeOutroAtendente({ assigned_attendant_id: "mateus" }, "mateus")).toBe(false);
    expect(isConversaDeOutroAtendente({ assigned_attendant_id: null }, "mateus")).toBe(false);
    expect(isConversaDeOutroAtendente(null, "mateus")).toBe(false);
  });
});

describe("insertFrase", () => {
  it("empty draft becomes the phrase; with text, the phrase goes at the end", () => {
    expect(insertFrase("", "Aguarde.")).toBe("Aguarde.");
    expect(insertFrase("Olá!  ", "Aguarde.")).toBe("Olá! Aguarde.");
  });
});

describe("listClientInfo", () => {
  it("labels in screen order, only what came", () => {
    expect(listClientInfo({ so: "Windows 11", versao: "3.1", xpto: "?" })).toEqual([
      { rotulo: "System version", valor: "3.1" },
      { rotulo: "Operating system", valor: "Windows 11" },
    ]);
    expect(listClientInfo(undefined)).toEqual([]);
  });
});

describe("readErroDoCampo", () => {
  it("message of the field refused by the server", () => {
    const erro = { detail: "Confira os campos destacados.", errors: [{ path: "chave", message: "Informe a chave." }] };
    expect(readErroDoCampo(erro, "chave")).toBe("Informe a chave.");
    expect(readErroDoCampo(erro, "texto")).toBeUndefined();
    expect(readErroDoCampo(null, "chave")).toBeUndefined();
  });
});

describe("rotuloDoAlertaPausado", () => {
  it("shows until when, only if still valid", () => {
    const agora = new Date("2026-09-22T15:00:00Z");
    expect(rotuloDoAlertaPausado("2026-09-22T15:30:00Z", agora)).toMatch(/^Alert paused until \d{2}:\d{2} [AP]M$/);
    expect(rotuloDoAlertaPausado("2026-09-22T14:00:00Z", agora)).toBeNull();
    expect(rotuloDoAlertaPausado(null, agora)).toBeNull();
  });
});

describe("groupFrases", () => {
  it("separates the person's phrases from the workspace's, keeping the order", () => {
    const frases = [
      { id: "1", texto: "Do espaço A", ordem: 0, escopo: "espaco" as const },
      { id: "2", texto: "Minha", ordem: 0, escopo: "pessoal" as const },
      { id: "3", texto: "Do espaço B", ordem: 1, escopo: "espaco" as const },
    ];
    expect(groupFrases(frases)).toEqual({
      minhas: [frases[1]],
      doEspaco: [frases[0], frases[2]],
    });
    expect(groupFrases([])).toEqual({ minhas: [], doEspaco: [] });
  });
});

describe("withSistemaDaConversa", () => {
  const projetos = [{ value: "p1", label: "SIART" }];

  it("transferred conversation with a system outside the receiver's projects: the system joins the list", () => {
    const sessao = { project_id: "p9", project_name: "Notas de Falecimento", project_identifier: "NF" };
    expect(withSistemaDaConversa(projetos, sessao)).toEqual([
      { value: "p9", label: "Notas de Falecimento" },
      { value: "p1", label: "SIART" },
    ]);
  });

  it("without a name, uses the identifier", () => {
    const sessao = { project_id: "p9", project_name: null, project_identifier: "NF" };
    expect(withSistemaDaConversa(projetos, sessao)[0]).toEqual({ value: "p9", label: "NF" });
  });

  it("system already in the list or conversation without a system: same list", () => {
    expect(withSistemaDaConversa(projetos, { project_id: "p1", project_name: "SIART" })).toEqual(projetos);
    expect(withSistemaDaConversa(projetos, { project_id: null })).toEqual(projetos);
    expect(withSistemaDaConversa(projetos, null)).toEqual(projetos);
  });
});

describe("applyTransferenciaNaLista", () => {
  const sessoes = [
    { id: "s1", assigned_attendant_id: "eu" },
    { id: "s2", assigned_attendant_id: "eu" },
  ];
  const aviso = { session_id: "s1", to_user_id: "outro" };

  it("without chat.ver_todas: the transferred conversation leaves the list at once", () => {
    expect(applyTransferenciaNaLista(sessoes, aviso, false)).toEqual([{ id: "s2", assigned_attendant_id: "eu" }]);
  });

  it("with chat.ver_todas: the conversation stays, with the new owner", () => {
    expect(applyTransferenciaNaLista(sessoes, aviso, true)).toEqual([
      { id: "s1", assigned_attendant_id: "outro" },
      { id: "s2", assigned_attendant_id: "eu" },
    ]);
  });
});

describe("readSessaoDaUrl", () => {
  it("opens the conversation requested in the URL", () => {
    expect(readSessaoDaUrl("?sessao=abc")).toBe("abc");
    expect(readSessaoDaUrl("")).toBeNull();
  });
});
