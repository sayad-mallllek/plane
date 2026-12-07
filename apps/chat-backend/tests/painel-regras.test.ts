/**
 * Rules of the service TV panel: which tab each conversation falls into, the time
 * the tab shows, the contact and the attendant order. Pure — no database.
 */
import { describe, expect, it } from "bun:test";
import {
  ABAS_DO_PAINEL,
  classifyAbaDoPainel,
  filterAtendentesEmFila,
  readContato,
  readSituacaoDoAtendente,
  readTempoDaLinha,
  sortAtendentes,
  type SessaoDoPainel,
} from "@/painel/painel-regras";

const AGORA = new Date("2026-09-22T15:00:00.000Z");

const sessao = (over: Partial<SessaoDoPainel> = {}): SessaoDoPainel => ({
  status: "active",
  endKind: null,
  createdAt: new Date("2026-09-22T14:00:00.000Z"),
  closedAt: null,
  pausedAt: null,
  lastClientMessageAt: null,
  lastAttendantMessageAt: null,
  ...over,
});

describe("tabs", () => {
  it("they are the six from SAC, in this order", () => {
    expect(ABAS_DO_PAINEL.map((a) => a.rotulo)).toEqual([
      "In Service",
      "Paused",
      "Not Started",
      "Waiting",
      "Inactive",
      "Chat Closed",
    ]);
  });

  it("assigned without any word from the attendant is 'Not Started'", () => {
    expect(classifyAbaDoPainel(sessao())).toBe("nao_iniciado");
    expect(classifyAbaDoPainel(sessao({ lastAttendantMessageAt: AGORA }))).toBe("em_atendimento");
  });

  it("queue and bot stay in 'Waiting', and the paused one in 'Paused'", () => {
    expect(classifyAbaDoPainel(sessao({ status: "queued" }))).toBe("espera");
    expect(classifyAbaDoPainel(sessao({ status: "bot" }))).toBe("espera");
    expect(classifyAbaDoPainel(sessao({ status: "paused", pausedAt: AGORA }))).toBe("pausa");
  });

  it("closed by silence is 'Inactive'; the rest of the day is 'Chat Closed'", () => {
    const encerrada = { status: "closed", closedAt: AGORA };
    expect(classifyAbaDoPainel(sessao({ ...encerrada, endKind: "inatividade" }))).toBe("inativo");
    expect(classifyAbaDoPainel(sessao({ ...encerrada, endKind: "pausa_vencida" }))).toBe("inativo");
    expect(classifyAbaDoPainel(sessao({ ...encerrada, endKind: "abandono" }))).toBe("inativo");
    expect(classifyAbaDoPainel(sessao({ ...encerrada, endKind: "cliente_saiu" }))).toBe("fechou_chat");
    expect(classifyAbaDoPainel(sessao({ ...encerrada, endKind: "atendente" }))).toBe("fechou_chat");
  });
});

describe("row time", () => {
  it("waiting counts from opening", () => {
    expect(readTempoDaLinha("espera", sessao({ status: "queued" }), AGORA)).toBe(3600);
  });

  it("in service counts from the last message from either side", () => {
    const parada = sessao({ lastAttendantMessageAt: new Date("2026-09-22T14:50:00.000Z") });
    expect(readTempoDaLinha("em_atendimento", parada, AGORA)).toBe(600);
  });

  it("paused counts from the pause", () => {
    const pausada = sessao({ status: "paused", pausedAt: new Date("2026-09-22T14:30:00.000Z") });
    expect(readTempoDaLinha("pausa", pausada, AGORA)).toBe(1800);
  });

  it("closed shows how long it lasted, not how long ago", () => {
    const encerrada = sessao({ status: "closed", closedAt: new Date("2026-09-22T14:20:00.000Z") });
    expect(readTempoDaLinha("fechou_chat", encerrada, AGORA)).toBe(1200);
  });
});

const atendente = (name: string, conectado: boolean, em_atendimento: number) => ({
  id: name,
  name,
  conectado,
  invisivel: false,
  em_atendimento,
  aguardando: 0,
});

describe("contact and attendants", () => {
  it("shows phone, otherwise email, otherwise the name", () => {
    expect(readContato({ clientPhone: "5567999", clientEmail: "a@b.c", clientName: "Ana" })).toBe("5567999");
    expect(readContato({ clientPhone: null, clientEmail: "a@b.c", clientName: "Ana" })).toBe("a@b.c");
    expect(readContato({ clientPhone: null, clientEmail: null, clientName: "Ana" })).toBe("Ana");
    expect(readContato({ clientPhone: null, clientEmail: null, clientName: null })).toBe("—");
  });

  it("connected and visible is online; hidden by the administrator is invisible", () => {
    expect(readSituacaoDoAtendente({ conectado: true, invisivel: false })).toBe("online");
    expect(readSituacaoDoAtendente({ conectado: true, invisivel: true })).toBe("invisivel");
    expect(readSituacaoDoAtendente({ conectado: false, invisivel: true })).toBe("offline");
  });

  it("orders online first, then whoever has more conversations", () => {
    const ordem = sortAtendentes([
      atendente("Carlos", false, 5),
      atendente("Ana", true, 1),
      atendente("Bruno", true, 3),
    ]).map((a) => a.name);
    expect(ordem).toEqual(["Bruno", "Ana", "Carlos"]);
  });
});

describe("only those in a queue appear on the side", () => {
  const equipe = [atendente("Ana", true, 1), atendente("Bruno", false, 0), atendente("Carlos", true, 2)];

  it("leaves out whoever is not a member of any queue", () => {
    const naLateral = filterAtendentesEmFila(equipe, new Set(["Ana", "Bruno"])).map((a) => a.name);
    expect(naLateral).toEqual(["Ana", "Bruno"]);
  });

  it("online outside a queue also stays out", () => {
    const naLateral = filterAtendentesEmFila(equipe, new Set(["Bruno"])).map((a) => a.name);
    expect(naLateral).toEqual(["Bruno"]);
  });

  it("with no queue configured, the side stays empty", () => {
    expect(filterAtendentesEmFila(equipe, new Set())).toEqual([]);
  });

  it("a queue id that is no longer on the team does not invent a row", () => {
    const naLateral = filterAtendentesEmFila(equipe, new Set(["Ana", "Quem-Saiu"])).map((a) => a.name);
    expect(naLateral).toEqual(["Ana"]);
  });

  it("preserves the online-first ordering after the cut", () => {
    const ordem = sortAtendentes(filterAtendentesEmFila(equipe, new Set(["Ana", "Bruno", "Carlos"]))).map(
      (a) => a.name
    );
    expect(ordem).toEqual(["Carlos", "Ana", "Bruno"]);
  });
});
