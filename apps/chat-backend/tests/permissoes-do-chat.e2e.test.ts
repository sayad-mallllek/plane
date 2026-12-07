/**
 * The routes of `src/index.ts` through the action matrix, against the running server
 * (CHAT_URL): transfer (`chat.transferir`), the service list
 * (`chat.ver_todas`, `chat.ver_fila`), the client rating on every output
 * (`chat.ver_avaliacao`: list, history, transcript and transfer
 * response) and close via the socket (`chat.encerrar`). The same person switches
 * actions between cases (`setAcoesDaFuncao`).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { CHAT_ACTION } from "@/permissoes";
import {
  CHAT_URL,
  cleanWorkspace,
  connectAttendant,
  createPessoaComAcoes,
  ensureAtendenteNoEspaco,
  limparWorkspacePlane,
  resolveTestAttendant,
  setAcoesDaFuncao,
  signPlaneToken,
  uniqueWorkspace,
  type PessoaDeTeste,
} from "@tests/helpers/harness";

const slug = uniqueWorkspace("wsacoese2e");
const { ATENDER, ENCERRAR, TRANSFERIR, VER_TODAS, VER_FILA, CONFIGURAR, VER_AVALIACAO } = CHAT_ACTION;
let pessoa: PessoaDeTeste;
let colega: string;
let tokenDoAdmin: string;
const sessao: Record<string, string> = {};

const createSessao = async (status: string, assignedAttendantId: string | null, dados: Record<string, unknown> = {}) =>
  (
    await prisma.chatSession.create({
      data: {
        workspaceId: slug,
        protocol: `AC-${crypto.randomUUID().slice(0, 12)}`,
        channel: "native",
        status,
        botState: "done",
        assignedAttendantId,
        ...dados,
      },
    })
  ).id;

const request = async (metodo: string, caminho: string, corpo?: unknown) => {
  const res = await fetch(`${CHAT_URL}/workspaces/${slug}${caminho}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${pessoa.token}` },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

/** Routes outside the workspace prefix (history, transcript), with the requester's token. */
const requestNaRaiz = async (caminho: string, token = pessoa.token) => {
  const res = await fetch(`${CHAT_URL}${caminho}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};

const readAvaliacaoDaLista = async (sessionId: string) => {
  const res = await request("GET", "/sessions/?status=active,closed");
  expect(res.status).toBe(200);
  const s = res.body.results.find((r: any) => r.id === sessionId);
  return { score: s.rating_score ?? null, comment: s.rating_comment ?? null };
};

const listIds = async (status?: string) => {
  const res = await request("GET", `/sessions/${status ? `?status=${status}` : ""}`);
  expect(res.status).toBe(200);
  return (res.body.results as Array<{ id: string }>).map((s) => s.id).sort();
};

beforeAll(async () => {
  const quemAtende = await resolveTestAttendant();
  colega = quemAtende.id;
  tokenDoAdmin = await signPlaneToken(colega, quemAtende.email);
  await ensureAtendenteNoEspaco(slug, colega);
  pessoa = await createPessoaComAcoes(slug, [ATENDER]);
  sessao.minha = await createSessao("active", pessoa.id, { ratingScore: 5, ratingComment: "Muito atencioso" });
  sessao.avaliadaDoColega = await createSessao("closed", colega, { ratingScore: 2, ratingComment: "Demorou" });
  sessao.doColega = await createSessao("active", colega);
  sessao.naFila = await createSessao("queued", null);
  sessao.noRobo = await createSessao("bot", null);
}, 30000);

afterAll(async () => {
  await cleanWorkspace(slug);
  await limparWorkspacePlane(slug);
  await prisma.$executeRaw`DELETE FROM users WHERE email LIKE ${`%-${slug}@teste.local`}`;
});

describe("service list", () => {
  it("only chat.atender: only one's own", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    expect(await listIds()).toEqual([sessao.minha!]);
    expect(await listIds("queued,bot")).toEqual([]);
  });

  it("with chat.ver_todas: other people's too, without the queue", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_TODAS]);
    expect(await listIds()).toEqual([sessao.minha!, sessao.doColega!].sort());
  });

  it("with chat.ver_fila: one's own, the queue and the bot", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_FILA]);
    expect(await listIds()).toEqual([sessao.minha!, sessao.naFila!, sessao.noRobo!].sort());
  });
});

describe("client rating (chat.ver_avaliacao)", () => {
  const SEM_NOTA = { score: null, comment: null };
  const COM_NOTA = { score: 5, comment: "Muito atencioso" };

  it("in the list: without the action the attendant does not see the score received, even configuring the chat", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, CONFIGURAR]);
    expect(await readAvaliacaoDaLista(sessao.minha!)).toEqual(SEM_NOTA);
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_AVALIACAO]);
    expect(await readAvaliacaoDaLista(sessao.minha!)).toEqual(COM_NOTA);
  });

  it("in the conversation history", async () => {
    const readHistorico = async () => (await requestNaRaiz(`/sessions/${sessao.minha}/messages/`)).body.session;
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    expect(await readHistorico()).toMatchObject({ rating_score: null, rating_comment: null });
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_AVALIACAO]);
    expect(await readHistorico()).toMatchObject({ rating_score: 5, rating_comment: "Muito atencioso" });
  });

  it("in the transcript by protocol", async () => {
    const { protocol } = await prisma.chatSession.findUniqueOrThrow({ where: { id: sessao.minha! } });
    const readTranscricao = async () => (await requestNaRaiz(`/sessions/by-protocol/${protocol}/`)).body.session;
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    expect(await readTranscricao()).toMatchObject({ rating_score: null, rating_comment: null });
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, VER_AVALIACAO]);
    expect(await readTranscricao()).toMatchObject({ rating_score: 5, rating_comment: "Muito atencioso" });
  });

  it("in the transfer response", async () => {
    const transfer = () => request("POST", `/sessions/${sessao.avaliadaDoColega}/transfer/`, { to_user_id: colega });
    await setAcoesDaFuncao(pessoa.funcaoId, [TRANSFERIR]);
    expect((await transfer()).body).toMatchObject({ rating_score: null, rating_comment: null });
    await setAcoesDaFuncao(pessoa.funcaoId, [TRANSFERIR, VER_AVALIACAO]);
    expect((await transfer()).body).toMatchObject({ rating_score: 2, rating_comment: "Demorou" });
  });

  it("the admin keeps seeing it", async () => {
    const historico = await requestNaRaiz(`/sessions/${sessao.minha}/messages/`, tokenDoAdmin);
    expect(historico.body.session).toMatchObject({ rating_score: 5, rating_comment: "Muito atencioso" });
  });
});

describe("transfer", () => {
  it("without chat.transferir: 403 in Portuguese", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    const res = await request("POST", `/sessions/${sessao.doColega}/transfer/`, { to_user_id: pessoa.id });
    expect(res.status).toBe(403);
    expect(res.body.detail).toMatch(/permissão/);
  });

  it("with chat.transferir: transfers", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [TRANSFERIR]);
    const res = await request("POST", `/sessions/${sessao.doColega}/transfer/`, { to_user_id: colega });
    expect(res.status).toBe(200);
    expect(res.body.assigned_attendant_id ?? res.body.assignedAttendantId).toBe(colega);
  });
});

describe("close via the socket", () => {
  it("without chat.encerrar the socket refuses; with it, it proceeds to closure", async () => {
    await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER]);
    const socket = await connectAttendant(slug, pessoa.token);
    try {
      socket.send({ type: "agent.close", session_id: sessao.minha });
      const recusa = await socket.waitFor((e) => e.type === "error" && e.action === "session.close");
      expect(recusa.detail).toMatch(/permissão/);

      await setAcoesDaFuncao(pessoa.funcaoId, [ATENDER, ENCERRAR]);
      socket.events.length = 0;
      socket.send({ type: "agent.close", session_id: sessao.minha });
      // Without an entity the conversation does not close, but the refusal is now from the closure.
      const seguinte = await socket.waitFor((e) => e.type === "error" && e.action === "session.close");
      expect(seguinte.detail).not.toMatch(/permissão/);
    } finally {
      socket.close();
    }
  });
});
