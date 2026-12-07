/**
 * Who gets into a conversation through the routes that do not carry the space in the URL: history
 * (`GET /sessions/:id/messages/`), transcript by protocol
 * (`GET /sessions/by-protocol/:protocol/`), attachment (`POST /sessions/:id/upload/`)
 * and rating (`POST /sessions/:id/rate/`).
 *
 * The customer enters with the token of their own conversation. The team must serve in the
 * conversation space (`chat.atender`) and see it through the list rule
 * (`isSessaoVisivel`): their own always, other people's with `chat.ver_todas`,
 * queue and bot with `chat.ver_fila`. The transcript by protocol is an exception: it opens
 * for anyone who serves in the conversation space, without the list rule, because it arrives
 * through the ticket link. Rating is for the customer only.
 *
 * Against the running server (CHAT_URL); the same person swaps actions between
 * cases (`setAcoesDaFuncao`).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { signClientToken } from "@/auth";
import { CHAT_ACTION } from "@/permissoes";
import {
  CHAT_URL,
  cleanWorkspace,
  createPessoaComAcoes,
  criarWorkspacePlane,
  limparWorkspacePlane,
  setAcoesDaFuncao,
  uniqueWorkspace,
  type PessoaDeTeste,
} from "@tests/helpers/harness";

const slug = uniqueWorkspace("wssessao");
const outroSlug = uniqueWorkspace("wsoutro");
const { ATENDER, VER_TODAS, VER_FILA } = CHAT_ACTION;
const TODAS = Object.values(CHAT_ACTION);

let pessoa: PessoaDeTeste;
let colega: PessoaDeTeste;
let deOutroEspaco: PessoaDeTeste;
const sessao: Record<string, { id: string; protocol: string; token: string }> = {};

const createSessao = async (status: string, assignedAttendantId: string | null) => {
  const criada = await prisma.chatSession.create({
    data: {
      workspaceId: slug,
      protocol: `AS-${crypto.randomUUID().slice(0, 12)}`,
      channel: "native",
      status,
      botState: "done",
      assignedAttendantId,
      clientBrowserId: crypto.randomUUID(),
    },
  });
  return { id: criada.id, protocol: criada.protocol, token: await signClientToken(criada.id, criada.clientBrowserId!) };
};

type Resposta = { status: number; body: any };

const send = async (caminho: string, init: RequestInit = {}, bearer?: string): Promise<Resposta> => {
  const res = await fetch(`${CHAT_URL}${caminho}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string>), ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

const readHistorico = (sessionId: string, bearer?: string, token?: string) =>
  send(`/sessions/${sessionId}/messages/${token ? `?token=${encodeURIComponent(token)}` : ""}`, {}, bearer);

const readTranscricao = (protocol: string, bearer?: string) => send(`/sessions/by-protocol/${protocol}/`, {}, bearer);

const sendAvaliacao = (sessionId: string, score: number, opcoes: { bearer?: string; token?: string } = {}) =>
  send(
    `/sessions/${sessionId}/rate/${opcoes.token ? `?token=${encodeURIComponent(opcoes.token)}` : ""}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ score, comment: "teste" }),
    },
    opcoes.bearer
  );

const uploadAnexo = (sessionId: string, opcoes: { bearer?: string; token?: string } = {}) => {
  const form = new FormData();
  form.append("file", new File(["conteudo"], "anexo.txt", { type: "text/plain" }));
  return send(
    `/sessions/${sessionId}/upload/${opcoes.token ? `?token=${encodeURIComponent(opcoes.token)}` : ""}`,
    { method: "POST", body: form },
    opcoes.bearer
  );
};

const readNota = async (sessionId: string) =>
  (await prisma.chatSession.findUniqueOrThrow({ where: { id: sessionId } })).ratingScore;

beforeAll(async () => {
  await criarWorkspacePlane(slug);
  await criarWorkspacePlane(outroSlug);
  pessoa = await createPessoaComAcoes(slug, [ATENDER]);
  colega = await createPessoaComAcoes(slug, [ATENDER]);
  // Has all actions, but in their own space: not a member of the conversations space.
  deOutroEspaco = await createPessoaComAcoes(outroSlug, TODAS);
  sessao.minha = await createSessao("active", pessoa.id);
  sessao.encerradaMinha = await createSessao("closed", pessoa.id);
  sessao.doColega = await createSessao("active", colega.id);
  sessao.naFila = await createSessao("queued", null);
}, 30000);

afterAll(async () => {
  await cleanWorkspace(slug);
  await limparWorkspacePlane(slug);
  await limparWorkspacePlane(outroSlug);
  await prisma.$executeRaw`DELETE FROM users WHERE email LIKE ${`%-${slug}@teste.local`}`;
  await prisma.$executeRaw`DELETE FROM users WHERE email LIKE ${`%-${outroSlug}@teste.local`}`;
});

describe("rating: only the customer rates", () => {
  it("the customer, with the conversation token, saves the rating", async () => {
    const res = await sendAvaliacao(sessao.encerradaMinha!.id, 4, { token: sessao.encerradaMinha!.token });
    expect(res.status).toBe(200);
    expect(res.body.rating_score).toBe(4);
    expect(await readNota(sessao.encerradaMinha!.id)).toBe(4);
  });

  it("the conversation agent gets 403 and the customer rating stays as it was", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, TODAS);
    const res = await sendAvaliacao(sessao.encerradaMinha!.id, 1, { bearer: pessoa.token });
    expect(res.status).toBe(403);
    expect(res.body.detail).toBe("Only the customer rates the conversation.");
    expect(await readNota(sessao.encerradaMinha!.id)).toBe(4);
  });

  it("the customer token from another conversation does not rate this one", async () => {
    const res = await sendAvaliacao(sessao.encerradaMinha!.id, 1, { token: sessao.doColega!.token });
    expect(res.status).toBe(403);
    expect(await readNota(sessao.encerradaMinha!.id)).toBe(4);
  });
});

describe("conversation history", () => {
  it("the customer reads with the token of their own conversation", async () => {
    const res = await readHistorico(sessao.minha!.id, undefined, sessao.minha!.token);
    expect(res.status).toBe(200);
    expect(res.body.session.id).toBe(sessao.minha!.id);
  });

  it("without login or token: 401", async () => {
    expect((await readHistorico(sessao.minha!.id)).status).toBe(401);
  });

  it("the conversation agent reads", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    const res = await readHistorico(sessao.minha!.id, pessoa.token);
    expect(res.status).toBe(200);
    expect(res.body.session.id).toBe(sessao.minha!.id);
  });

  it("without chat.atender in the space: 403", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [VER_TODAS, VER_FILA]);
    const res = await readHistorico(sessao.minha!.id, pessoa.token);
    expect(res.status).toBe(403);
    expect(res.body.detail).toMatch(/permission/);
  });

  it("another agent's conversation, without chat.ver_todas: 404", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    const res = await readHistorico(sessao.doColega!.id, pessoa.token);
    expect(res.status).toBe(404);
    expect(res.body.detail).toBe("Conversation not found.");
  });

  it("another agent's conversation, with chat.ver_todas: reads", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_TODAS]);
    expect((await readHistorico(sessao.doColega!.id, pessoa.token)).status).toBe(200);
  });

  it("the queue only with chat.ver_fila", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_TODAS]);
    expect((await readHistorico(sessao.naFila!.id, pessoa.token)).status).toBe(404);
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_FILA]);
    expect((await readHistorico(sessao.naFila!.id, pessoa.token)).status).toBe(200);
  });

  it("someone from another space cannot read, even with all actions in their own", async () => {
    const res = await readHistorico(sessao.minha!.id, deOutroEspaco.token);
    expect([403, 404]).toContain(res.status);
  });
});

describe("transcript by protocol", () => {
  it("the conversation agent opens it", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    const res = await readTranscricao(sessao.minha!.protocol, pessoa.token);
    expect(res.status).toBe(200);
    expect(res.body.session.id).toBe(sessao.minha!.id);
  });

  it("without login: 401", async () => {
    expect((await readTranscricao(sessao.minha!.protocol)).status).toBe(401);
  });

  it("the customer token does not open the team transcript", async () => {
    const res = await send(
      `/sessions/by-protocol/${sessao.minha!.protocol}/?token=${encodeURIComponent(sessao.minha!.token)}`
    );
    expect(res.status).toBe(401);
  });

  // The protocol arrives through the ticket "View conversation" link: whoever handles the ticket
  // (IT, Quality) opens another person's conversation without needing chat.ver_todas.
  it("another agent's conversation, without chat.ver_todas: opens", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    const res = await readTranscricao(sessao.doColega!.protocol, pessoa.token);
    expect(res.status).toBe(200);
    expect(res.body.session.id).toBe(sessao.doColega!.id);
  });

  it("a conversation in the queue, without chat.ver_fila: opens", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    expect((await readTranscricao(sessao.naFila!.protocol, pessoa.token)).status).toBe(200);
  });

  it("without chat.atender in the space: 403", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [VER_TODAS, VER_FILA]);
    const res = await readTranscricao(sessao.minha!.protocol, pessoa.token);
    expect(res.status).toBe(403);
    expect(res.body.detail).toMatch(/permission/);
  });

  it("someone from another space: 403, even with all actions in their own", async () => {
    expect((await readTranscricao(sessao.minha!.protocol, deOutroEspaco.token)).status).toBe(403);
  });

  it("protocol that does not exist: 404", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    expect((await readTranscricao("NAO-EXISTE-0000", pessoa.token)).status).toBe(404);
  });
});

describe("conversation attachment", () => {
  it("the customer attaches with the conversation token", async () => {
    const res = await uploadAnexo(sessao.minha!.id, { token: sessao.minha!.token });
    expect(res.status).toBe(200);
    expect(res.body.media_key).toStartWith(`${sessao.minha!.id}/`);
  });

  it("the conversation agent attaches", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    expect((await uploadAnexo(sessao.minha!.id, { bearer: pessoa.token })).status).toBe(200);
  });

  it("without login or token: 401", async () => {
    expect((await uploadAnexo(sessao.minha!.id)).status).toBe(401);
  });

  it("in another agent's conversation, without chat.ver_todas: 404", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    expect((await uploadAnexo(sessao.doColega!.id, { bearer: pessoa.token })).status).toBe(404);
  });

  it("someone from another space cannot attach", async () => {
    const res = await uploadAnexo(sessao.minha!.id, { bearer: deOutroEspaco.token });
    expect([403, 404]).toContain(res.status);
  });
});

describe("start a WhatsApp conversation", () => {
  const startWhatsapp = async (bearer: string) => {
    const contato = await prisma.contact.create({
      data: { workspaceId: slug, name: "Contato", phone: `5567${Math.floor(100000000 + Math.random() * 899999999)}` },
    });
    return send(
      `/workspaces/${slug}/sessions/whatsapp/`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact_id: contato.id }),
      },
      bearer
    );
  };

  it("without chat.atender in the space: 403", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [VER_TODAS]);
    const res = await startWhatsapp(pessoa.token);
    expect(res.status).toBe(403);
    expect(res.body.detail).toMatch(/permission/);
  });

  it("someone from another space: 403", async () => {
    expect((await startWhatsapp(deOutroEspaco.token)).status).toBe(403);
  });

  it("with chat.atender: opens the conversation assigned to whoever started it", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    const res = await startWhatsapp(pessoa.token);
    expect(res.status).toBe(200);
    expect(res.body.assigned_attendant_id).toBe(pessoa.id);
  });
});
