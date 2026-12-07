/**
 * Reply to the customer when the ticket they opened in the portal is completed.
 *
 * What this file enforces:
 *
 *  1. Only a ticket of PORTAL ORIGIN enters the reply queue — the rest of the
 *     board completes as it always did, with nothing new.
 *  2. The pending item is DERIVED from the state (portal origin + `completed`
 *     group + no reply + no waiver), so any completion path produces it.
 *  3. The reply is OPTIONAL: you can complete without replying, but that is an
 *     explicit act and is recorded — it is not the silence from before.
 *  4. The customer reads the reply in their query, with author and date.
 *  5. All of this leaves an LGPD trail: it is content leaving the application.
 */
import { describe, it, expect, beforeAll, afterAll } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createProject,
  createUser,
  createWorkspace,
  TEST_API_BASE_URL,
} from "@tests/helpers/factory";
import { prismaReal } from "@tests/helpers/prisma-real";

const SENHA = "portal-secreto-123";

function portalClient(token = "") {
  const base = `${TEST_API_BASE_URL}/portal/api`;
  const cabecalhos = () => ({
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });
  return {
    get: (caminho: string) => fetch(`${base}${caminho}`, { headers: cabecalhos() }),
    post: (caminho: string, body: unknown) =>
      fetch(`${base}${caminho}`, { method: "POST", headers: cabecalhos(), body: JSON.stringify(body) }),
  };
}

/** The trail is written without `await` on the request path — worth insisting a little. */
async function esperarTrilha(buscar: () => Promise<any[]>, tentativas = 20): Promise<any[]> {
  for (let i = 0; i < tentativas; i++) {
    const linhas = await buscar();
    if (linhas.length) return linhas;
    await new Promise((r) => setTimeout(r, 100));
  }
  return [];
}

describe("Portal reply to the customer", () => {
  let admin: ReturnType<typeof apiClient>;
  let colega: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projetoId: string;
  let concluidoId: string;
  let cliente: string;

  /** Opens a request through the portal and returns the id of the generated ticket. */
  async function abrirPeloPortal(titulo: string): Promise<string> {
    const res = await portalClient(cliente).post("/solicitacoes", { sistema_id: projetoId, titulo });
    expect(res.status).toBe(201);
    return ((await res.json()) as any).id;
  }

  /** Completes the ticket through the product's normal path: PATCH of the state. */
  async function concluir(issueId: string, client = admin) {
    const res = await client.patch(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${issueId}`, {
      state_id: concluidoId,
    });
    expect(res.status).toBe(200);
  }

  async function pendentes(client = admin): Promise<any[]> {
    const res = await client.get(`/workspaces/${wsSlug}/portal-answers/pending/`);
    expect(res.status).toBe(200);
    return ((await res.json()) as any).results;
  }

  async function responder(issueId: string, corpo: unknown, client = admin) {
    return client.post(`/workspaces/${wsSlug}/portal-answers/${issueId}/`, corpo);
  }

  async function solicitacaoDoCliente(issueId: string) {
    const res = await portalClient(cliente).get(`/solicitacoes/${issueId}`);
    expect(res.status).toBe(200);
    return (await res.json()) as any;
  }

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    admin = apiClient((await createApiToken(user.id)).token);
    const ws = await createWorkspace(user.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    const projeto = await createProject(ws.id, user.id, { name: "SIART", identifier: "SIART" });
    projetoId = projeto.id;
    concluidoId = (await prismaReal().state.findFirstOrThrow({ where: { projectId: projetoId, group: "completed" } }))
      .id;

    // A second project member, who does NOT work on the test tickets.
    const outro = await createUser();
    await prismaReal().projectMember.create({
      data: { projectId: projetoId, workspaceId: ws.id, memberId: outro.id, role: 20, isActive: true },
    });
    colega = apiClient((await createApiToken(outro.id)).token);

    await admin.post(`/workspaces/${wsSlug}/portal-accounts/`, {
      name: "Prefeitura de Teste",
      email: "cliente@prefeitura.test",
      password: SENHA,
      project_ids: [projetoId],
    });
    const entrada = await portalClient().post("/entrar", {
      workspace: wsSlug,
      email: "cliente@prefeitura.test",
      senha: SENHA,
    });
    cliente = ((await entrada.json()) as any).token;
  });

  afterAll(() => cleanDb());

  it("a freshly opened request does not ask for a reply: nobody completed anything", async () => {
    const chamado = await abrirPeloPortal("Não consigo emitir a segunda via");
    expect((await pendentes()).map((p) => p.issue_id)).not.toContain(chamado);
  });

  it("rejects replying while the ticket is not completed", async () => {
    const chamado = await abrirPeloPortal("Ainda em andamento");
    const res = await responder(chamado, { resposta: "Já resolvemos." });
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).detail).toContain("completed");
  });

  it("completing a portal ticket puts the reply in the queue of whoever completed it", async () => {
    const chamado = await abrirPeloPortal("Boleto com valor errado");
    await concluir(chamado);

    const fila = await pendentes();
    const pendencia = fila.find((p) => p.issue_id === chamado);
    expect(pendencia).toBeTruthy();
    expect(pendencia.codigo).toStartWith("SIART-");
    expect(pendencia.codigo).not.toBe("SIART-0");
    expect(pendencia.titulo).toBe("Boleto com valor errado");
    expect(pendencia.cliente).toBe("Prefeitura de Teste");
    expect(pendencia.project_id).toBe(projetoId);

    // Whoever does not work on the ticket is not charged for it.
    expect((await pendentes(colega)).map((p: any) => p.issue_id)).not.toContain(chamado);
  });

  it("whoever chooses to reply must write something", async () => {
    const chamado = await abrirPeloPortal("Sem texto");
    await concluir(chamado);
    const res = await responder(chamado, { resposta: "   " });
    expect(res.status).toBe(400);
    // And it remains pending: rejecting the empty is not the same as waiving.
    expect((await pendentes()).map((p) => p.issue_id)).toContain(chamado);
  });

  it("the saved reply appears to the customer, with who replied and when", async () => {
    const chamado = await abrirPeloPortal("Certidão não sai");
    await concluir(chamado);

    const texto = "Corrigimos o cadastro do imóvel.\n\nA certidão já pode ser emitida.";
    const res = await responder(chamado, { resposta: texto });
    expect(res.status).toBe(201);

    const solicitacao = await solicitacaoDoCliente(chamado);
    expect(solicitacao.resposta).toBeTruthy();
    expect(solicitacao.resposta.texto).toBe(texto);
    expect(solicitacao.resposta.respondida_por).toBeTruthy();
    expect(solicitacao.resposta.respondida_em).toBeTruthy();

    // Leaves the queue and does not accept a second reply through the same path.
    expect((await pendentes()).map((p) => p.issue_id)).not.toContain(chamado);
    expect((await responder(chamado, { resposta: "de novo" })).status).toBe(409);
  });

  it("the reply stays in the ticket history, as an external comment", async () => {
    const chamado = await abrirPeloPortal("Fica no histórico");
    await concluir(chamado);
    expect((await responder(chamado, { resposta: "Resolvido no servidor." })).status).toBe(201);

    const res = await admin.get(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${chamado}/comments/`);
    const comentarios = ((await res.json()) as any).results;
    expect(comentarios.length).toBe(1);
    expect(comentarios[0].access).toBe("EXTERNAL");
    expect(comentarios[0].comment_html).toContain("Resolvido no servidor.");
  });

  it("rich text reply: formatting stays and what is not text is removed", async () => {
    const chamado = await abrirPeloPortal("Resposta rica");
    await concluir(chamado);
    const html =
      '<p><strong>Corrigimos</strong> o cadastro.</p><ul><li>Emita de novo</li></ul><script>alert(1)</script><img src="x" onerror="y">';
    expect((await responder(chamado, { resposta_html: html })).status).toBe(201);

    const res = await admin.get(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${chamado}/comments/`);
    const [comentario] = ((await res.json()) as any).results;
    expect(comentario.comment_html).toContain("<strong>Corrigimos</strong>");
    expect(comentario.comment_html).toContain("<li>Emita de novo</li>");
    expect(comentario.comment_html).not.toContain("script");
    expect(comentario.comment_html).not.toContain("onerror");
    expect((await solicitacaoDoCliente(chamado)).resposta.texto).toBe("Corrigimos o cadastro. Emita de novo");
  });

  it("a rich reply without text (only an empty paragraph) is rejected", async () => {
    const chamado = await abrirPeloPortal("Rica vazia");
    await concluir(chamado);
    expect((await responder(chamado, { resposta_html: "<p></p><p> </p>" })).status).toBe(400);
  });

  it("the reply is optional: you can complete without replying, and that is recorded", async () => {
    const chamado = await abrirPeloPortal("Duplicado do outro");
    await concluir(chamado);

    const res = await responder(chamado, { pular: true, motivo: "Já respondido por telefone." });
    expect(res.status).toBe(201);
    expect(((await res.json()) as any).dispensada).toBe(true);

    // Leaves the queue (it does not become a permanent alarm) and the customer remains without a reply.
    expect((await pendentes()).map((p) => p.issue_id)).not.toContain(chamado);
    expect((await solicitacaoDoCliente(chamado)).resposta).toBeNull();

    const marca = await prismaReal().issueActivity.findFirst({
      where: { issueId: chamado, field: "portal_resposta" },
    });
    expect(marca?.newValue).toBe("dispensada");
    expect(marca?.oldValue).toBe("Já respondido por telefone.");
    expect(marca?.actorId).toBeTruthy();
  });

  it("a ticket that did NOT come from the portal changes nothing when completed", async () => {
    const criado = await admin.post(`/workspaces/${wsSlug}/projects/${projetoId}/issues/`, {
      name: "Tarefa interna da equipe",
    });
    expect(criado.status).toBe(201);
    const chamado = ((await criado.json()) as any).id;
    await concluir(chamado);

    expect((await pendentes()).map((p) => p.issue_id)).not.toContain(chamado);
    const res = await responder(chamado, { resposta: "não deveria passar" });
    expect(res.status).toBe(404);
    expect(await prismaReal().issueComment.count({ where: { issueId: chamado } })).toBe(0);
  });

  it("the reply and the waiver enter the audit trail (LGPD)", async () => {
    const respondido = await abrirPeloPortal("Auditar a resposta");
    await concluir(respondido);
    expect((await responder(respondido, { resposta: "Ajustamos a alíquota." })).status).toBe(201);

    const dispensado = await abrirPeloPortal("Auditar a dispensa");
    await concluir(dispensado);
    expect((await responder(dispensado, { pular: true })).status).toBe(201);

    const trilhaDaResposta = await esperarTrilha(() =>
      prismaReal().auditLog.findMany({
        where: { workspaceId: wsId, entityId: respondido, action: "comment" },
      })
    );
    expect(trilhaDaResposta.length).toBe(1);
    const meta = trilhaDaResposta[0].metadata as any;
    expect(meta.origem).toBe("portal");
    expect(meta.resposta_ao_cliente).toBe("enviada");
    expect(meta.conta_id).toBeTruthy();
    // The trail stores the length, never the text that went to the customer.
    expect(meta.caracteres).toBe("Ajustamos a alíquota.".length);
    expect(JSON.stringify(meta)).not.toContain("alíquota");
    expect(trilhaDaResposta[0].actorId).toBeTruthy();

    const trilhaDaDispensa = await esperarTrilha(() =>
      prismaReal().auditLog.findMany({
        where: { workspaceId: wsId, entityId: dispensado, action: "update" },
      })
    );
    expect(trilhaDaDispensa.some((l: any) => l.metadata?.resposta_ao_cliente === "dispensada")).toBe(true);
  });

  it("whoever cannot comment on the project cannot reply to the customer", async () => {
    const chamado = await abrirPeloPortal("De fora do projeto");
    await concluir(chamado);
    const estranho = apiClient((await createApiToken((await createUser()).id)).token);
    const res = await responder(chamado, { resposta: "oi" }, estranho);
    expect([401, 403, 404]).toContain(res.status);
  });
});
