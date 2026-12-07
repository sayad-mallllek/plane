/**
 * Pure rules of W05 (agent and chat management tools): canned
 * phrases, access key, sending without a name, pause of the unanswered-customer alert,
 * customer technical data, holidays, contact photo, manager filters and
 * pagination, and monitor times. No database and no server.
 */
import { describe, expect, it } from "bun:test";
import { PAUSA_DO_ALERTA_MS, readAlertaPausadoAte, shouldAlertSla } from "@/atendente/alerta";
import { parseChave } from "@/atendente/chave";
import { mergeClientInfo, parseClientInfo } from "@/atendente/client-info";
import { parseCadastro } from "@/atendente/cadastro-regras";
import { isConversaDeOutroAtendente } from "@/atendente/escrita-regras";
import { isFeriado, parseFeriados } from "@/atendente/feriados";
import { readDataLocal, readInicioDoDia } from "@/atendente/fuso";
import { buildUrlDaFoto, isFotoVencida } from "@/atendente/foto";
import {
  ESCOPO_DA_FRASE,
  FRASES_PADRAO,
  buildDonoDaFrase,
  buildFiltroDasFrasesVisiveis,
  parseFrase,
  readEscopoDaFrase,
} from "@/atendente/frases";
import { buildFiltroDoGerenciador, readPaginacao } from "@/atendente/gerenciador-regras";
import { computeTempos, summarize } from "@/atendente/monitor-regras";
import { formatTextoDoWhatsapp } from "@/atendente/whatsapp-texto";
import { serializeMessage } from "@/messages";
import { ZapiProvider } from "@/providers/zapi";

const MIN = 60_000;
const agora = new Date("2026-09-22T15:00:00.000Z");
const antes = (ms: number) => new Date(agora.getTime() - ms);

describe("who writes in the conversation", () => {
  it("another agent's conversation is read-only, even for whoever sees all", () => {
    expect(isConversaDeOutroAtendente({ assignedAttendantId: "marcio" }, "mateus")).toBe(true);
  });

  it("your own conversation and one with no owner yet accept replies", () => {
    expect(isConversaDeOutroAtendente({ assignedAttendantId: "mateus" }, "mateus")).toBe(false);
    expect(isConversaDeOutroAtendente({ assignedAttendantId: null }, "mateus")).toBe(false);
  });
});

describe("canned phrases", () => {
  it("accepts the trimmed text and the order", () => {
    expect(parseFrase({ texto: "  Please wait a moment. ", ordem: 3 })).toEqual({
      ok: true,
      data: { texto: "Please wait a moment.", ordem: 3 },
    });
  });

  it("empty text comes back on the field", () => {
    expect(parseFrase({ texto: "  " })).toEqual({
      ok: false,
      errors: [{ path: "texto", message: "Enter the phrase text." }],
    });
  });

  it("text that is too long is rejected", () => {
    const r = parseFrase({ texto: "a".repeat(1001) });
    expect(r.ok).toBe(false);
  });

  it("default phrases come from the service desk, without the old survey questions", () => {
    expect(FRASES_PADRAO).toContain("Please wait a moment.");
    expect(FRASES_PADRAO.some((f) => f.includes("R: 1 - Regular"))).toBe(false);
  });
});

describe("phrase owner", () => {
  it("a space phrase has no owner; a personal one belongs to whoever created it", () => {
    expect(buildDonoDaFrase(ESCOPO_DA_FRASE.ESPACO, "u1")).toBeNull();
    expect(buildDonoDaFrase(ESCOPO_DA_FRASE.PESSOAL, "u1")).toBe("u1");
  });

  it("the scope comes from the stored owner", () => {
    expect(readEscopoDaFrase({ ownerUserId: null })).toBe(ESCOPO_DA_FRASE.ESPACO);
    expect(readEscopoDaFrase({ ownerUserId: "u1" })).toBe(ESCOPO_DA_FRASE.PESSOAL);
  });

  it("whoever serves sees the space ones and their own, never another agent's", () => {
    expect(buildFiltroDasFrasesVisiveis("ws", "u1")).toEqual({
      workspaceId: "ws",
      OR: [{ ownerUserId: null }, { ownerUserId: "u1" }],
    });
  });
});

describe("remote access key", () => {
  it("apara e aceita", () => {
    expect(parseChave({ chave: " 123 456 789 " })).toEqual({ ok: true, data: "123 456 789" });
  });

  it("without a key, error on the field", () => {
    expect(parseChave({})).toEqual({ ok: false, errors: [{ path: "chave", message: "Enter the access key." }] });
  });
});

describe("text sent to WhatsApp", () => {
  it("the agent message carries the name in bold", () => {
    expect(formatTextoDoWhatsapp({ type: "text", text: "Oi", nome: "Ana" })).toBe("*Ana*:\nOi");
  });

  it("without the name, only the text goes", () => {
    expect(formatTextoDoWhatsapp({ type: "text", text: "Oi", nome: null })).toBe("Oi");
  });

  it("the key goes in bold, with the label", () => {
    expect(formatTextoDoWhatsapp({ type: "chave", text: "123 456", nome: null })).toBe(
      "Remote access key: *123 456*"
    );
    expect(formatTextoDoWhatsapp({ type: "chave", text: "123", nome: "Ana" })).toBe(
      "*Ana*:\nRemote access key: *123*"
    );
  });

  it("without text, nothing", () => {
    expect(formatTextoDoWhatsapp({ type: "text", text: null, nome: "Ana" })).toBeNull();
  });
});

describe("message without the agent name", () => {
  const base = {
    id: "m1",
    sessionId: "s1",
    sender: "attendant",
    senderName: "Ana",
    type: "text",
    text: "Oi",
    status: "sent",
    createdAt: agora,
  };

  it("the customer does not get the name; the team still sees who sent it", () => {
    const m = { ...base, withoutSenderName: true };
    expect(serializeMessage(m).sender_name).toBeNull();
    expect(serializeMessage(m, { full: true }).sender_name).toBe("Ana");
    expect(serializeMessage(m, { full: true }).without_sender_name).toBe(true);
  });

  it("default: the name goes", () => {
    expect(serializeMessage(base).sender_name).toBe("Ana");
  });
});

describe("unanswered customer alert", () => {
  const esperando = { lastClientMessageAt: antes(15 * MIN), lastAttendantMessageAt: antes(20 * MIN) };

  it("customer waiting more than 10 minutes: alert", () => {
    expect(shouldAlertSla({ ...esperando, slaAlertPausedAt: null }, agora)).toBe(true);
  });

  it("agent replied last: no alert", () => {
    expect(
      shouldAlertSla(
        { lastClientMessageAt: antes(15 * MIN), lastAttendantMessageAt: antes(14 * MIN), slaAlertPausedAt: null },
        agora
      )
    ).toBe(false);
  });

  it("less than 10 minutes: no alert", () => {
    expect(
      shouldAlertSla(
        { lastClientMessageAt: antes(5 * MIN), lastAttendantMessageAt: null, slaAlertPausedAt: null },
        agora
      )
    ).toBe(false);
  });

  it("paused recently: no alert", () => {
    expect(shouldAlertSla({ ...esperando, slaAlertPausedAt: antes(5 * MIN) }, agora)).toBe(false);
  });

  it("the pause expires by itself after 40 minutes", () => {
    expect(PAUSA_DO_ALERTA_MS).toBe(40 * MIN);
    expect(shouldAlertSla({ ...esperando, slaAlertPausedAt: antes(41 * MIN) }, agora)).toBe(true);
  });

  it("until when it is paused", () => {
    expect(readAlertaPausadoAte(antes(10 * MIN), agora)?.toISOString()).toBe(
      new Date(agora.getTime() + 30 * MIN).toISOString()
    );
    expect(readAlertaPausadoAte(antes(50 * MIN), agora)).toBeNull();
    expect(readAlertaPausadoAte(null, agora)).toBeNull();
  });
});

describe("customer technical data", () => {
  it("accepts the names in Portuguese and English and discards the rest", () => {
    expect(
      parseClientInfo({
        versao: "3.2.1",
        computer: "PC-FINANCEIRO",
        browser: "Firefox 130",
        os: "Windows 11",
        resolucao: "1920x1080",
        reason: "Erro ao emitir guia",
        senha: "nunca",
      })
    ).toEqual({
      versao: "3.2.1",
      computador: "PC-FINANCEIRO",
      navegador: "Firefox 130",
      so: "Windows 11",
      resolucao: "1920x1080",
      motivo: "Erro ao emitir guia",
    });
  });

  it("accepts JSON as text (query string)", () => {
    expect(parseClientInfo('{"versao":"1.0","so":"Linux"}')).toEqual({ versao: "1.0", so: "Linux" });
  });

  it("garbage becomes an empty object; a long value is truncated", () => {
    expect(parseClientInfo("not json")).toEqual({});
    expect(parseClientInfo(null)).toEqual({});
    expect(parseClientInfo([1, 2])).toEqual({});
    expect(parseClientInfo({ motivo: "x".repeat(900) }).motivo).toHaveLength(500);
  });

  it("empty values are not included", () => {
    expect(parseClientInfo({ versao: "  ", so: 11 })).toEqual({ so: "11" });
  });

  it("in a resumed conversation, the new data completes what was there", () => {
    expect(mergeClientInfo({ versao: "1", so: "Linux" }, { versao: "2" })).toEqual({ versao: "2", so: "Linux" });
    expect(mergeClientInfo(null, {})).toEqual({});
  });
});

describe("registration during the conversation", () => {
  const ENT = "11111111-1111-4111-8111-111111111111";
  it("only what came changes; empty clears", () => {
    expect(parseCadastro({ entity_id: ENT })).toEqual({ ok: true, data: { entityId: ENT } });
    expect(parseCadastro({ project_id: "", entity_contact_id: null })).toEqual({
      ok: true,
      data: { projectId: null, entityContactId: null },
    });
  });

  it("invalid id comes back on the field", () => {
    expect(parseCadastro({ entity_id: "abc" })).toEqual({
      ok: false,
      errors: [{ path: "entity_id", message: "Invalid entity." }],
    });
  });
});

describe("feriados", () => {
  it("validates date and description and sorts", () => {
    expect(
      parseFeriados({
        feriados: [
          { date: "2026-12-25", label: "Natal", recorrente: true },
          { date: "2026-11-20", label: " Consciência Negra " },
        ],
      })
    ).toEqual({
      ok: true,
      data: [
        { date: "2026-11-20", label: "Consciência Negra", recorrente: false },
        { date: "2026-12-25", label: "Natal", recorrente: true },
      ],
    });
  });

  it("invalid date and empty description come back on the row field", () => {
    expect(parseFeriados({ feriados: [{ date: "2026-02-30", label: "" }] })).toEqual({
      ok: false,
      errors: [
        { path: "feriados[0].date", message: "Enter a valid date." },
        { path: "feriados[0].label", message: "Enter the holiday description." },
      ],
    });
  });

  it("a repeated date is rejected", () => {
    const r = parseFeriados({
      feriados: [
        { date: "2026-04-21", label: "Tiradentes" },
        { date: "2026-04-21", label: "De novo" },
      ],
    });
    expect(r).toEqual({ ok: false, errors: [{ path: "feriados[1].date", message: "This date is already in the list." }] });
  });

  it("a holiday for the day, recurring (same day and month in any year)", () => {
    const lista = [
      { date: "2026-11-20", label: "Consciência Negra", recorrente: false },
      { date: "2020-12-25", label: "Natal", recorrente: true },
    ];
    expect(isFeriado(lista, "2026-11-20")).toBe(true);
    expect(isFeriado(lista, "2027-11-20")).toBe(false);
    expect(isFeriado(lista, "2031-12-25")).toBe(true);
    expect(isFeriado(lista, "2026-12-24")).toBe(false);
  });

  it("the day is the company time zone one, not the server one", () => {
    // 01:30 UTC on the 21st is still the 20th in Campo Grande (UTC-4).
    expect(readDataLocal(new Date("2026-11-21T01:30:00Z"), "America/Campo_Grande")).toBe("2026-11-20");
    expect(readInicioDoDia("2026-11-20", "America/Campo_Grande").toISOString()).toBe("2026-11-20T04:00:00.000Z");
    expect(readInicioDoDia("2026-11-20", "UTC").toISOString()).toBe("2026-11-20T00:00:00.000Z");
  });
});

describe("contact photo", () => {
  it("no photo or a photo from outside the chat: fetch", () => {
    expect(isFotoVencida(null, agora)).toBe(true);
    expect(isFotoVencida("2023/05/foto_12.jpg", agora)).toBe(true);
  });

  it("chat photo under 30 days old: keep; older: refresh", () => {
    const recente = buildUrlDaFoto("https://chat.exemplo", "abc", antes(2 * 24 * 60 * MIN));
    const velha = buildUrlDaFoto("https://chat.exemplo", "abc", antes(31 * 24 * 60 * MIN));
    expect(recente.startsWith("https://chat.exemplo/media/responsaveis/abc.jpg?")).toBe(true);
    expect(isFotoVencida(recente, agora)).toBe(false);
    expect(isFotoVencida(velha, agora)).toBe(true);
  });

  it("Z-API sends the profile photo in the message", () => {
    const provider = new ZapiProvider({});
    const inbound = provider.parseWebhook({
      phone: "5567999990000",
      messageId: "X1",
      text: { message: "oi" },
      photo: "https://pps.whatsapp.net/v/foto.jpg",
    });
    expect(inbound?.photoUrl).toBe("https://pps.whatsapp.net/v/foto.jpg");
  });
});

describe("conversation manager", () => {
  it("pagination with default and cap", () => {
    expect(readPaginacao({})).toEqual({ page: 1, perPage: 50, skip: 0 });
    expect(readPaginacao({ page: "3", per_page: "20" })).toEqual({ page: 3, perPage: 20, skip: 40 });
    expect(readPaginacao({ page: "-1", per_page: "9999" })).toEqual({ page: 1, perPage: 500, skip: 0 });
  });

  it("no filter: the whole history of the space", () => {
    expect(buildFiltroDoGerenciador("quality", {}, "UTC")).toEqual({ AND: [{ workspaceId: "quality" }] });
  });

  it("each filter becomes a piece of the where", () => {
    const ENT = "11111111-1111-4111-8111-111111111111";
    const PRJ = "22222222-2222-4222-8222-222222222222";
    const filtro = buildFiltroDoGerenciador(
      "quality",
      {
        attendant_id: "u-1",
        entity_id: ENT,
        project_id: PRJ,
        from: "2026-09-01",
        to: "2026-09-10",
        channel: "whatsapp",
        status: "closed",
        q: "20260901",
      },
      "UTC"
    );
    expect(filtro.AND).toContainEqual({ assignedAttendantId: "u-1" });
    expect(filtro.AND).toContainEqual({ entityId: ENT });
    expect(filtro.AND).toContainEqual({ projectId: PRJ });
    expect(filtro.AND).toContainEqual({ channel: { in: ["whatsapp"] } });
    expect(filtro.AND).toContainEqual({ status: { in: ["closed"] } });
    expect(filtro.AND).toContainEqual({
      createdAt: { gte: new Date("2026-09-01T00:00:00Z"), lt: new Date("2026-09-11T00:00:00Z") },
    });
    expect(filtro.AND).toContainEqual({
      OR: [
        { protocol: { contains: "20260901", mode: "insensitive" } },
        { clientName: { contains: "20260901", mode: "insensitive" } },
        { clientPhone: { contains: "20260901" } },
      ],
    });
  });

  it("the period is the day in the company time zone", () => {
    const filtro = buildFiltroDoGerenciador(
      "quality",
      { from: "2026-09-01", to: "2026-09-01" },
      "America/Campo_Grande"
    );
    expect(filtro.AND).toContainEqual({
      createdAt: { gte: new Date("2026-09-01T04:00:00Z"), lt: new Date("2026-09-02T04:00:00Z") },
    });
  });

  it("invalid filter is ignored", () => {
    expect(buildFiltroDoGerenciador("quality", { entity_id: "x", channel: "fax", from: "ontem" }, "UTC")).toEqual({
      AND: [{ workspaceId: "quality" }],
    });
  });
});

describe("monitor: queue, service and response times", () => {
  const t = (min: number) => new Date(agora.getTime() + min * MIN);

  it("summary of a list in seconds", () => {
    expect(summarize([60, 120, 180])).toEqual({ min: 60, media: 120, max: 180, amostras: 3 });
    expect(summarize([])).toEqual({ min: null, media: null, max: null, amostras: 0 });
  });

  it("queue until the first reply, service until the end, and each reply", () => {
    const sessoes = [
      { id: "a", createdAt: t(0), closedAt: t(30), abandonada: false },
      { id: "b", createdAt: t(0), closedAt: t(5), abandonada: true },
    ];
    const mensagens = [
      { sessionId: "a", sender: "client", createdAt: t(0) },
      { sessionId: "a", sender: "attendant", createdAt: t(2) },
      { sessionId: "a", sender: "client", createdAt: t(10) },
      { sessionId: "a", sender: "client", createdAt: t(11) },
      { sessionId: "a", sender: "attendant", createdAt: t(14) },
      { sessionId: "b", sender: "client", createdAt: t(0) },
    ];
    expect(computeTempos(sessoes, mensagens)).toEqual({
      fila: { min: 120, media: 120, max: 120, amostras: 1 },
      atendimento: { min: 1680, media: 1680, max: 1680, amostras: 1 },
      resposta: { min: 240, media: 240, max: 240, amostras: 1 },
    });
  });
});
