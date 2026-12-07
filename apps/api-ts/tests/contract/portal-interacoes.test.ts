/**
 * The customer interacts with the request through the portal: replies while it
 * is in progress, closes it once resolved, rates it on completion and reopens it
 * with a reason.
 *
 * What this file enforces:
 *
 *  1. The customer's reply becomes a ticket comment (mark `portal_cliente`),
 *     with the account name, and lights up the responsibles' bell.
 *  2. Closing takes the ticket to Concluído and fulfills the request, without
 *     demanding from the team a reply the customer waived.
 *  3. The rating is one per completion and appears to the team in the ticket.
 *  4. Reopening requires a reason, returns the ticket to Em Análise and makes
 *     the team reply again on the next completion.
 *  5. None of this applies to a request from another account.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cleanDb } from "@tests/helpers/setup";
import { prismaReal } from "@tests/helpers/prisma-real";
import {
  TEST_API_BASE_URL,
  apiClient,
  createApiToken,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

const SENHA = "portal-secreto-123";
const prisma = () => prismaReal();

// This file's own address: the portal login limit is per IP and lives in the
// server's memory, so the whole suite would share the same 10 attempts.
const IP_DO_TESTE = "10.10.0.2";

function portalClient(token = "") {
  const base = `${TEST_API_BASE_URL}/portal/api`;
  const cabecalhos = () => ({
    "Content-Type": "application/json",
    "X-Forwarded-For": IP_DO_TESTE,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });
  return {
    get: (caminho: string) => fetch(`${base}${caminho}`, { headers: cabecalhos() }),
    post: (caminho: string, body: unknown) =>
      fetch(`${base}${caminho}`, { method: "POST", headers: cabecalhos(), body: JSON.stringify(body) }),
  };
}

describe("Customer interactions in the portal", () => {
  let admin: ReturnType<typeof apiClient>;
  let wsSlug: string;
  let wsId: string;
  let projetoId: string;
  let responsavelId: string;
  let cliente: ReturnType<typeof portalClient>;
  let outroCliente: ReturnType<typeof portalClient>;
  let chamadoId: string;
  let concluidoId: string;

  const criarConta = async (email: string) => {
    const res = await admin.post(`/workspaces/${wsSlug}/portal-accounts/`, {
      name: email === "cliente@prefeitura.test" ? "Prefeitura de Teste" : "Câmara de Teste",
      email,
      password: SENHA,
      project_ids: [projetoId],
    });
    expect(res.status).toBe(201);
    const entrada = await portalClient().post("/entrar", { workspace: wsSlug, email, senha: SENHA });
    return portalClient(((await entrada.json()) as any).token);
  };

  const detalhe = async (id = chamadoId) => {
    const res = await cliente.get(`/solicitacoes/${id}`);
    expect(res.status).toBe(200);
    return (await res.json()) as any;
  };

  const estadoDoChamado = async (id = chamadoId) =>
    (await prisma().issue.findUniqueOrThrow({ where: { id }, include: { state: true } })).state?.name;

  beforeAll(async () => {
    await cleanDb();
    const user = await createUser();
    admin = apiClient((await createApiToken(user.id)).token);
    const ws = await createWorkspace(user.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    projetoId = (await createProject(ws.id, user.id, { name: "SIART", identifier: "SIART" })).id;
    // The factory creates the states in English; the customer's destination is by product names.
    const doProjeto = { projectId: projetoId, workspaceId: ws.id };
    await prisma().state.createMany({
      data: [
        { ...doProjeto, name: "Em Análise", group: "started", sequence: 20000, color: "#eab308", slug: "em-analise" },
        { ...doProjeto, name: "Concluído", group: "completed", sequence: 55000, color: "#16a34a", slug: "concluido" },
      ],
    });
    concluidoId = (await prisma().state.findFirstOrThrow({ where: { projectId: projetoId, name: "Concluído" } })).id;

    cliente = await criarConta("cliente@prefeitura.test");
    outroCliente = await criarConta("camara@teste.test");

    const aberta = await cliente.post("/solicitacoes", {
      sistema_id: projetoId,
      titulo: "Erro ao emitir guia",
      descricao_html: "<p>Dá erro.</p>",
    });
    chamadoId = ((await aberta.json()) as any).id;

    // Whoever works on the ticket: it is them the bell has to reach.
    const responsavel = await createMemberWithToken(ws.id, 15, projetoId);
    responsavelId = responsavel.user.id;
    await prisma().issueAssignee.create({
      data: { issueId: chamadoId, assigneeId: responsavelId, projectId: projetoId, workspaceId: ws.id },
    });
  });

  afterAll(() => cleanDb());

  describe("reply", () => {
    it("in progress, the request offers reply and close", async () => {
      const dados = await detalhe();
      expect(dados.acoes).toEqual({ responder: true, reabrir: false, encerrar: true, avaliar: false });
      expect(dados.interacoes).toEqual([]);
    });

    it("rejects an empty reply with the error in the field", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/interacoes`, { texto_html: "<p> </p>" });
      expect(res.status).toBe(400);
      const corpo = (await res.json()) as any;
      expect(corpo.errors).toEqual([{ path: "texto_html", message: expect.any(String) }]);
    });

    it("saves the reply as a ticket comment and notifies the assignee", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/interacoes`, {
        texto_html: "<p>Continua dando <b>erro</b>.</p>",
      });
      expect(res.status).toBe(201);
      const interacao = (await res.json()) as any;
      expect(interacao).toMatchObject({ autor: "cliente", nome: "Prefeitura de Teste" });

      const comentario = await prisma().issueComment.findUniqueOrThrow({ where: { id: interacao.id } });
      expect(comentario.externalSource).toBe("portal_cliente");
      expect(comentario.access).toBe("EXTERNAL");
      expect(comentario.actorId).toBeNull();
      expect(comentario.commentHtml).toBe("<p>Continua dando <strong>erro</strong>.</p>");

      const aviso = await prisma().notification.findFirst({
        where: { receiverId: responsavelId, issueId: chamadoId, triggered: "comment" },
      });
      expect(aviso?.title).toBe("The customer replied");
    });

    it("the team sees the comment with the portal account name", async () => {
      const res = await admin.get(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${chamadoId}/comments/`);
      const comentarios = ((await res.json()) as any).results;
      const doCliente = comentarios.find((c: any) => c.external_source === "portal_cliente");
      expect(doCliente.actor_detail.display_name).toBe("Prefeitura de Teste (customer)");
    });

    it("the conversation appears in the customer detail", async () => {
      const dados = await detalhe();
      expect(dados.interacoes).toHaveLength(1);
      expect(dados.interacoes[0]).toMatchObject({ autor: "cliente", tipo: "interacao" });
      expect(dados.interacoes[0].texto_html).toContain("Continua dando");
    });

    it("a reply attachment counts toward the reply limit, not the opening one", async () => {
      const interacaoId = (await detalhe()).interacoes[0].id;
      const corpo = new FormData();
      corpo.append("arquivo", new Blob(["log do erro"], { type: "text/plain" }), "erro.txt");
      corpo.append("interacao", interacaoId);
      const res = await fetch(`${TEST_API_BASE_URL}/portal/api/solicitacoes/${chamadoId}/anexos`, {
        method: "POST",
        headers: { Authorization: `Bearer ${await tokenDe("cliente@prefeitura.test")}` },
        body: corpo,
      });
      expect(res.status).toBe(201);
      const anexo = await prisma().issueAttachment.findFirstOrThrow({ where: { issueId: chamadoId } });
      expect((anexo.attributes as any).interacao).toBe(interacaoId);
    });

    it("another account neither replies to nor closes what is not its own", async () => {
      expect(
        (await outroCliente.post(`/solicitacoes/${chamadoId}/interacoes`, { texto_html: "<p>oi</p>" })).status
      ).toBe(404);
      expect((await outroCliente.post(`/solicitacoes/${chamadoId}/encerrar`, {})).status).toBe(404);
      expect((await outroCliente.post(`/solicitacoes/${chamadoId}/reabrir`, { motivo: "quero" })).status).toBe(404);
      expect(
        (await outroCliente.post(`/solicitacoes/${chamadoId}/avaliacao`, { nota_atendimento: 3, expectativa: 4 }))
          .status
      ).toBe(404);
    });

    it("reopening what is not completed is rejected", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/reabrir`, { motivo: "Ainda não" });
      expect(res.status).toBe(409);
    });
  });

  describe("close and rate", () => {
    it("closing takes the ticket to Concluído and fulfills the request", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/encerrar`, { motivo: "Resolvi aqui." });
      expect(res.status).toBe(200);
      expect(await estadoDoChamado()).toBe("Concluído");
      const solicitacao = await prisma().intakeIssue.findFirstOrThrow({ where: { issueId: chamadoId } });
      expect(solicitacao.status).toBe(3);

      const dados = (await res.json()) as any;
      expect(dados.acoes).toEqual({ responder: false, reabrir: true, encerrar: false, avaliar: true });
      expect(dados.interacoes.at(-1)).toMatchObject({ tipo: "encerramento", autor: "cliente" });
    });

    it("closed by the customer does not demand a reply from the team", async () => {
      const token = (await createApiToken(responsavelId)).token;
      const res = await apiClient(token).get(`/workspaces/${wsSlug}/portal-answers/pending/`);
      const ids = ((await res.json()) as any).results.map((r: any) => r.issue_id);
      expect(ids).not.toContain(chamadoId);
    });

    it("replying after completion is rejected", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/interacoes`, { texto_html: "<p>oi</p>" });
      expect(res.status).toBe(409);
    });

    it("an incomplete rating comes back in the field", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/avaliacao`, { nota_atendimento: 3 });
      expect(res.status).toBe(400);
      expect(((await res.json()) as any).errors.map((e: any) => e.path)).toEqual(["expectativa"]);
    });

    it("rates once; the second time is rejected", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/avaliacao`, {
        nota_atendimento: 1,
        expectativa: 2,
        comentario: "Demorou.",
      });
      expect(res.status).toBe(201);
      const dados = (await res.json()) as any;
      expect(dados.avaliacao).toMatchObject({
        nota_atendimento: 1,
        nota_atendimento_rotulo: "Poor",
        expectativa: 2,
        expectativa_rotulo: "No",
        comentario: "Demorou.",
      });
      expect(dados.acoes.avaliar).toBe(false);

      const segunda = await cliente.post(`/solicitacoes/${chamadoId}/avaliacao`, {
        nota_atendimento: 3,
        expectativa: 4,
      });
      expect(segunda.status).toBe(409);
    });

    it("the team reads the rating in the ticket", async () => {
      const res = await admin.get(`/workspaces/${wsSlug}/portal-requests/${chamadoId}/`);
      expect(res.status).toBe(200);
      const dados = (await res.json()) as any;
      expect(dados.account).toMatchObject({ name: "Prefeitura de Teste", email: "cliente@prefeitura.test" });
      expect(dados.evaluations).toHaveLength(1);
      expect(dados.evaluations[0]).toMatchObject({
        service_rating: 1,
        service_rating_label: "Poor",
        expectation: 2,
        expectation_label: "No",
        comment: "Demorou.",
        is_current: true,
      });
    });

    it("a ticket that did not come from the portal responds 404 on internal read", async () => {
      const interno = await prisma().issue.create({
        data: { projectId: projetoId, workspaceId: wsId, name: "Interno", sequenceId: 999 },
      });
      const res = await admin.get(`/workspaces/${wsSlug}/portal-requests/${interno.id}/`);
      expect(res.status).toBe(404);
    });

    it("whoever does not participate in the system cannot read the rating", async () => {
      const deFora = await createMemberWithToken(wsId, 15);
      const res = await apiClient(deFora.token).get(`/workspaces/${wsSlug}/portal-requests/${chamadoId}/`);
      expect([403, 404]).toContain(res.status);
    });
  });

  describe("reopen", () => {
    it("requires the reason, in the field", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/reabrir`, { motivo: "  " });
      expect(res.status).toBe(400);
      expect(((await res.json()) as any).errors).toEqual([{ path: "motivo", message: expect.any(String) }]);
    });

    it("returns the ticket to Em Análise, with the reason in the conversation and the assignee's bell", async () => {
      const res = await cliente.post(`/solicitacoes/${chamadoId}/reabrir`, { motivo: "Voltou a dar erro." });
      expect(res.status).toBe(200);
      expect(await estadoDoChamado()).toBe("Em Análise");
      const solicitacao = await prisma().intakeIssue.findFirstOrThrow({ where: { issueId: chamadoId } });
      expect(solicitacao.status).toBe(1);

      const dados = (await res.json()) as any;
      expect(dados.acoes).toEqual({ responder: true, reabrir: false, encerrar: true, avaliar: false });
      expect(dados.interacoes.at(-1)).toMatchObject({ tipo: "reabertura" });
      expect(dados.interacoes.at(-1).texto_html).toContain("Voltou a dar erro.");

      const aviso = await prisma().notification.findFirst({
        where: { receiverId: responsavelId, issueId: chamadoId, title: "The customer reopened the request" },
      });
      expect(aviso).not.toBeNull();
    });

    it("the previous rating stays in history, and the next completion asks for a reply and a rating again", async () => {
      const concluiu = await admin.patch(`/workspaces/${wsSlug}/projects/${projetoId}/issues/${chamadoId}`, {
        state_id: concluidoId,
        assignee_ids: [responsavelId],
      });
      expect(concluiu.status).toBe(200);

      const token = (await createApiToken(responsavelId)).token;
      const pendentes = await apiClient(token).get(`/workspaces/${wsSlug}/portal-answers/pending/`);
      const ids = ((await pendentes.json()) as any).results.map((r: any) => r.issue_id);
      expect(ids).toContain(chamadoId);

      expect((await detalhe()).acoes.avaliar).toBe(true);
      const interno = (await (await admin.get(`/workspaces/${wsSlug}/portal-requests/${chamadoId}/`)).json()) as any;
      expect(interno.evaluations).toHaveLength(1);
      expect(interno.evaluations[0].is_current).toBe(false);
    });
  });

  /** Token of a portal account, for whoever needs to assemble the multipart by hand. */
  async function tokenDe(email: string): Promise<string> {
    const entrada = await portalClient().post("/entrar", { workspace: wsSlug, email, senha: SENHA });
    return ((await entrada.json()) as any).token;
  }
});
