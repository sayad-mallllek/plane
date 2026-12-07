/**
 * Trail of changes to the ticket body.
 *
 * Product rule (replaces the exclusive-authorship one, which froze the 16
 * thousand tickets with no recorded author and stopped Qualidade from cleaning
 * up client reports): ANYONE with permission rewrites the description, and what
 * it was before, what it became, by whom and when are recorded.
 *
 * The trail has two sides: a row in `issue_versions` with the PREVIOUS state
 * (it is what the "Última edição por…" selector reads and what restoring
 * returns) and an entry in the activity trail (`field: "description"`).
 *
 * What this file pins, beyond the 200:
 *  - the version keeps the OLD text and the author of the change;
 *  - resending the SAME content is not a change and generates no version;
 *  - consecutive autosaves by the same author are ONE editing session (the
 *    editor saves by itself every ~1.5 s — one version per autosave would fill
 *    the table);
 *  - a different author, or an expired window, opens a new version;
 *  - the automatic normalisation of legacy HTML (`skip_activity`) generates
 *    nothing;
 *  - the three write paths (ticket, triage and the /intake-work-items/ alias)
 *    behave the same.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { JANELA_DE_SESSAO_MS } from "@utils/versoes-da-descricao";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  buildPedidoDeSolicitacao,
  createApiToken,
  createIssue,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";
import { prismaReal } from "@tests/helpers/prisma-real";

const DESCRICAO_ORIGINAL = "<p>Relato de quem abriu o chamado.</p>";
const DESCRICAO_REESCRITA = "<p>Relato limpo pelo time de qualidade.</p>";

describe("Ticket description versions", () => {
  let wsSlug: string;
  let wsId: string;
  let projectId: string;
  let etiquetaId: string;
  let estadoUnstartedId: string;

  let autorId: string;
  let outroId: string;
  let admId: string;

  let doAutor: ReturnType<typeof apiClient>;
  let doOutro: ReturnType<typeof apiClient>;
  let doAdm: ReturnType<typeof apiClient>;

  beforeAll(async () => {
    await cleanDb();

    // Workspace administrator (level 20) — owner of the workspace and the project.
    const adm = await createUser({ email: "versoes-adm@plane.test" });
    admId = adm.id;
    const ws = await createWorkspace(adm.id);
    wsSlug = ws.slug;
    wsId = ws.id;
    const project = await createProject(ws.id, adm.id);
    projectId = project.id;
    doAdm = apiClient((await createApiToken(adm.id)).token);

    // Two members (level 15): both have issue.edit.all — the only thing that
    // separates them here is who opened the ticket.
    const autor = await createMemberWithToken(ws.id, 15, projectId, 15);
    autorId = autor.user.id;
    doAutor = apiClient(autor.token);

    const outro = await createMemberWithToken(ws.id, 15, projectId, 15);
    outroId = outro.user.id;
    doOutro = apiClient(outro.token);

    await seedWorkflowRoles(prisma, ws.id);

    const etiqueta = await prisma.label.create({
      data: { projectId, workspaceId: ws.id, name: "Correção", color: "#dc2626" },
    });
    etiquetaId = etiqueta.id;

    const todo = await prisma.state.findFirstOrThrow({ where: { projectId, group: "unstarted" } });
    estadoUnstartedId = todo.id;
  });

  afterAll(() => cleanDb());

  const issuesUrl = () => `/workspaces/${wsSlug}/projects/${projectId}/issues/`;
  const inboxUrl = () => `/workspaces/${wsSlug}/projects/${projectId}/inbox-issues/`;
  const intakeUrl = () => `/workspaces/${wsSlug}/projects/${projectId}/intake-work-items/`;
  const workItemsUrl = () => `/workspaces/${wsSlug}/projects/${projectId}/work-items/`;

  /** Ticket opened by the author, with the description filled in. */
  async function chamadoDoAutor(nome: string) {
    const res = await doAutor.post(issuesUrl(), { name: nome, description_html: DESCRICAO_ORIGINAL });
    expect(res.status).toBe(201);
    return (await res.json()) as any;
  }

  const descricaoGravada = async (issueId: string) =>
    (await prismaReal().issue.findFirstOrThrow({ where: { id: issueId } })).descriptionHtml;

  const versoes = async (issueId: string) =>
    prismaReal().issueVersion.findMany({ where: { issueId }, orderBy: { lastSavedAt: "asc" } });

  const atividadesDeDescricao = async (issueId: string) =>
    prismaReal().issueActivity.findMany({ where: { issueId, field: "description" } });

  /** Pushes the last version outside the grouping window. */
  const envelhecerUltimaVersao = async (issueId: string) => {
    const ultima = await prismaReal().issueVersion.findFirstOrThrow({
      where: { issueId },
      orderBy: { lastSavedAt: "desc" },
    });
    await prismaReal().issueVersion.update({
      where: { id: ultima.id },
      data: { lastSavedAt: new Date(Date.now() - JANELA_DE_SESSAO_MS - 1000) },
    });
  };

  // ── Freedom to edit ────────────────────────────────────────────────────────

  describe("anyone edits the description", () => {
    it("the author edits their own description (200)", async () => {
      const chamado = await chamadoDoAutor("Autor edita o próprio corpo");
      const res = await doAutor.patch(`${issuesUrl()}${chamado.id}/`, {
        description_html: "<p>Complementando o relato.</p>",
      });
      expect(res.status).toBe(200);
      expect(await descricaoGravada(chamado.id)).toBe("<p>Complementando o relato.</p>");
    });

    it("a third party rewrites someone else's description (200)", async () => {
      const chamado = await chamadoDoAutor("Qualidade limpa o relato do cliente");
      const res = await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });
      expect(res.status).toBe(200);
      expect(await descricaoGravada(chamado.id)).toBe(DESCRICAO_REESCRITA);
    });

    it("the workspace administrator also rewrites (200)", async () => {
      const chamado = await chamadoDoAutor("Administrador reescreve o corpo");
      const res = await doAdm.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });
      expect(res.status).toBe(200);
      expect(await descricaoGravada(chamado.id)).toBe(DESCRICAO_REESCRITA);
    });

    it("a ticket with no recorded author (legacy import) becomes editable again (200)", async () => {
      const orfao = await createIssue(projectId, wsId, { name: "Chamado migrado sem criador" });
      const res = await doAdm.patch(`${issuesUrl()}${orfao.id}/`, { description_html: DESCRICAO_REESCRITA });
      expect(res.status).toBe(200);
      expect(await descricaoGravada(orfao.id)).toBe(DESCRICAO_REESCRITA);
    });

    it("the Viewer (role 5) still does not edit (403)", async () => {
      const chamado = await chamadoDoAutor("Visualizador tenta reescrever");
      const visitante = await createMemberWithToken(wsId, 5, projectId, 5);
      const res = await apiClient(visitante.token).patch(`${issuesUrl()}${chamado.id}/`, {
        description_html: DESCRICAO_REESCRITA,
      });
      expect(res.status).toBe(403);
      expect(await descricaoGravada(chamado.id)).toBe(DESCRICAO_ORIGINAL);
    });
  });

  // ── The trail ──────────────────────────────────────────────────────────────

  describe("the previous version is recorded", () => {
    it("keeps the OLD text, the title and the author of the change", async () => {
      const chamado = await chamadoDoAutor("Chamado com rastro");
      const res = await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });
      expect(res.status).toBe(200);

      const gravadas = await versoes(chamado.id);
      expect(gravadas).toHaveLength(1);
      // The version is a PHOTO OF THE BEFORE: the new text is in the ticket, not here.
      expect(gravadas[0].descriptionHtml).toBe(DESCRICAO_ORIGINAL);
      expect(gravadas[0].name).toBe("Chamado com rastro");
      expect(gravadas[0].ownedById).toBe(outroId);
      expect(gravadas[0].lastSavedAt).toBeInstanceOf(Date);
      expect(gravadas[0].workspaceId).toBe(wsId);
      expect(gravadas[0].projectId).toBe(projectId);
    });

    it("the activity trail records that the description changed, with the author", async () => {
      const chamado = await chamadoDoAutor("Chamado da trilha");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });

      const trilha = await atividadesDeDescricao(chamado.id);
      expect(trilha).toHaveLength(1);
      expect(trilha[0].actorId).toBe(outroId);
      expect(trilha[0].verb).toBe("updated");
    });

    it("changing only the state touches neither the description nor a version", async () => {
      const chamado = await chamadoDoAutor("Só troca de estado");
      const res = await doOutro.patch(`${issuesUrl()}${chamado.id}/`, {
        state_id: estadoUnstartedId,
        assignee_ids: [outroId],
        label_ids: [etiquetaId],
      });
      expect(res.status).toBe(200);
      expect(await versoes(chamado.id)).toHaveLength(0);
    });
  });

  // ── Grouping (volume) ──────────────────────────────────────────────────────

  describe("grouping by editing session", () => {
    it("resending the SAME description generates no version", async () => {
      const chamado = await chamadoDoAutor("Reenvio idêntico do corpo");
      const res = await doOutro.patch(`${issuesUrl()}${chamado.id}/`, {
        state_id: estadoUnstartedId,
        description_html: DESCRICAO_ORIGINAL,
      });
      expect(res.status).toBe(200);
      expect(await versoes(chamado.id)).toHaveLength(0);
      expect(await atividadesDeDescricao(chamado.id)).toHaveLength(0);
    });

    it("two consecutive autosaves by the same author generate only ONE version", async () => {
      const chamado = await chamadoDoAutor("Autosave em rajada");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: "<p>Reescrevendo o rel</p>" });
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: "<p>Reescrevendo o relato.</p>" });
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: "<p>Reescrevendo o relato inteiro.</p>" });

      const gravadas = await versoes(chamado.id);
      expect(gravadas).toHaveLength(1);
      // The single version keeps the text from before the SESSION, not from the previous keystroke.
      expect(gravadas[0].descriptionHtml).toBe(DESCRICAO_ORIGINAL);
      expect(await atividadesDeDescricao(chamado.id)).toHaveLength(1);
      expect(await descricaoGravada(chamado.id)).toBe("<p>Reescrevendo o relato inteiro.</p>");
    });

    it("a different author opens a new version", async () => {
      const chamado = await chamadoDoAutor("Duas mãos no mesmo corpo");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });
      await doAdm.patch(`${issuesUrl()}${chamado.id}/`, { description_html: "<p>E o administrador revisou.</p>" });

      const gravadas = await versoes(chamado.id);
      expect(gravadas).toHaveLength(2);
      expect(gravadas.map((v) => v.ownedById)).toEqual([outroId, admId]);
      expect(gravadas.map((v) => v.descriptionHtml)).toEqual([DESCRICAO_ORIGINAL, DESCRICAO_REESCRITA]);
      expect(await atividadesDeDescricao(chamado.id)).toHaveLength(2);
    });

    it("the same author opens a new version after the grouping window", async () => {
      const chamado = await chamadoDoAutor("Volta no dia seguinte");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });
      await envelhecerUltimaVersao(chamado.id);
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: "<p>Complemento do dia seguinte.</p>" });

      const gravadas = await versoes(chamado.id);
      expect(gravadas).toHaveLength(2);
      expect(gravadas.map((v) => v.descriptionHtml)).toEqual([DESCRICAO_ORIGINAL, DESCRICAO_REESCRITA]);
    });

    it("the automatic normalisation of legacy HTML (skip_activity) generates no version and no trail", async () => {
      const chamado = await chamadoDoAutor("HTML legado normalizado ao abrir");
      const res = await doOutro.patch(`${issuesUrl()}${chamado.id}/`, {
        description_html: '<p data-id="1">Relato de quem abriu o chamado.</p>',
        skip_activity: "true",
      });
      expect(res.status).toBe(200);
      expect(await versoes(chamado.id)).toHaveLength(0);
      expect(await atividadesDeDescricao(chamado.id)).toHaveLength(0);
      // The normalisation IS recorded; what it does not do is become an editing trail.
      expect(await descricaoGravada(chamado.id)).toBe('<p data-id="1">Relato de quem abriu o chamado.</p>');
    });
  });

  // ── Reading and restoring ──────────────────────────────────────────────────

  describe("version history", () => {
    it("the listing returns an envelope with the versions, newest first", async () => {
      const chamado = await chamadoDoAutor("Chamado do histórico");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });
      await doAdm.patch(`${issuesUrl()}${chamado.id}/`, { description_html: "<p>Terceira redação.</p>" });

      const res = await doAutor.get(`${issuesUrl()}${chamado.id}/description-versions/`);
      expect(res.status).toBe(200);
      const corpo = (await res.json()) as any;
      expect(corpo.results).toBeInstanceOf(Array);
      expect(corpo.results).toHaveLength(2);
      expect(corpo.total_count).toBe(2);
      expect(corpo.results.map((v: any) => v.description_html)).toEqual([DESCRICAO_REESCRITA, DESCRICAO_ORIGINAL]);
      expect(corpo.results.map((v: any) => v.owned_by)).toEqual([admId, outroId]);
      expect(typeof corpo.results[0].last_saved_at).toBe("string");
    });

    it("the /work-items/ and /intake-work-items/ aliases return the same envelope", async () => {
      const chamado = await chamadoDoAutor("Chamado visto pelos apelidos");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });

      for (const url of [workItemsUrl(), intakeUrl()]) {
        const res = await doAutor.get(`${url}${chamado.id}/description-versions/`);
        expect(res.status).toBe(200);
        const corpo = (await res.json()) as any;
        expect(corpo.results).toHaveLength(1);
        expect(corpo.results[0].description_html).toBe(DESCRICAO_ORIGINAL);
      }
    });

    it("a single version brings the previous HTML", async () => {
      const chamado = await chamadoDoAutor("Chamado da versão avulsa");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });

      const lista = (await (await doAutor.get(`${issuesUrl()}${chamado.id}/description-versions/`)).json()) as any;
      const versionId = lista.results[0].id;

      const res = await doAutor.get(`${issuesUrl()}${chamado.id}/description-versions/${versionId}/`);
      expect(res.status).toBe(200);
      const versao = (await res.json()) as any;
      expect(versao.id).toBe(versionId);
      expect(versao.description_html).toBe(DESCRICAO_ORIGINAL);
      expect(versao.owned_by).toBe(outroId);
    });

    it("a nonexistent version returns 404", async () => {
      const chamado = await chamadoDoAutor("Chamado sem a versão pedida");
      const res = await doAutor.get(
        `${issuesUrl()}${chamado.id}/description-versions/00000000-0000-0000-0000-000000000000/`,
      );
      expect(res.status).toBe(404);
    });

    it("restoring a version returns the old text and leaves a trail of who restored it", async () => {
      const chamado = await chamadoDoAutor("Chamado restaurado");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { description_html: DESCRICAO_REESCRITA });

      const lista = (await (await doAutor.get(`${issuesUrl()}${chamado.id}/description-versions/`)).json()) as any;
      const versao = lista.results[0];

      // Restoring = writing the version's HTML back, which is what the screen does.
      const res = await doAdm.patch(`${issuesUrl()}${chamado.id}/`, { description_html: versao.description_html });
      expect(res.status).toBe(200);
      expect(await descricaoGravada(chamado.id)).toBe(DESCRICAO_ORIGINAL);

      // Restoring is also a change: the text it replaced stays stored.
      const gravadas = await versoes(chamado.id);
      expect(gravadas).toHaveLength(2);
      expect(gravadas[1].ownedById).toBe(admId);
      expect(gravadas[1].descriptionHtml).toBe(DESCRICAO_REESCRITA);
    });
  });

  // ── Title (stays editable, with a trail in the activity log) ───────────────

  describe("title", () => {
    it("a third party edits the title (200) and the authorship of the edit is recorded", async () => {
      const chamado = await chamadoDoAutor("Título antigo");
      const res = await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { name: "Título corrigido por terceiro" });
      expect(res.status).toBe(200);

      const corpo = (await res.json()) as any;
      expect(corpo.name).toBe("Título corrigido por terceiro");
      expect(corpo.updated_by).toBe(outroId);

      const gravado = await prismaReal().issue.findFirstOrThrow({ where: { id: chamado.id } });
      expect(gravado.updatedById).toBe(outroId);
      expect(gravado.createdById).toBe(autorId);
      expect(gravado.descriptionHtml).toBe(DESCRICAO_ORIGINAL);
    });

    it("a title edit enters the history with author, old and new value", async () => {
      const chamado = await chamadoDoAutor("Título para o histórico");
      await doOutro.patch(`${issuesUrl()}${chamado.id}/`, { name: "Título reescrito" });

      const atividades = await prismaReal().issueActivity.findMany({
        where: { issueId: chamado.id, field: "name" },
      });
      expect(atividades).toHaveLength(1);
      expect(atividades[0].actorId).toBe(outroId);
      expect(atividades[0].oldValue).toBe("Título para o histórico");
      expect(atividades[0].newValue).toBe("Título reescrito");
    });
  });

  // ── Triage (intake) ────────────────────────────────────────────────────────

  describe("triage", () => {
    /** Request opened by the author in the inbox. */
    async function solicitacaoDoAutor(nome: string) {
      const res = await doAutor.post(inboxUrl(), {
        issue: await buildPedidoDeSolicitacao(wsId, { name: nome, description_html: DESCRICAO_ORIGINAL }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as any;
    }

    it("a third party rewrites the description through triage (200) and the previous version is recorded", async () => {
      const solicitacao = await solicitacaoDoAutor("Solicitação limpa na triagem");
      const res = await doOutro.patch(`${inboxUrl()}${solicitacao.id}/`, {
        issue: { description_html: DESCRICAO_REESCRITA },
      });
      expect(res.status).toBe(200);
      expect(await descricaoGravada(solicitacao.id)).toBe(DESCRICAO_REESCRITA);

      const gravadas = await versoes(solicitacao.id);
      expect(gravadas).toHaveLength(1);
      expect(gravadas[0].descriptionHtml).toBe(DESCRICAO_ORIGINAL);
      expect(gravadas[0].ownedById).toBe(outroId);
      expect(await atividadesDeDescricao(solicitacao.id)).toHaveLength(1);
    });

    it("triage: resending the same body along with the decision generates no version", async () => {
      const solicitacao = await solicitacaoDoAutor("Solicitação aceita sem mexer no corpo");
      const res = await doOutro.patch(`${inboxUrl()}${solicitacao.id}/`, {
        status: 1,
        issue: { description_html: DESCRICAO_ORIGINAL },
      });
      expect(res.status).toBe(200);
      expect(await versoes(solicitacao.id)).toHaveLength(0);
    });

    it("triage: the automatic normalisation generates no version", async () => {
      const solicitacao = await solicitacaoDoAutor("Solicitação com HTML legado");
      const res = await doOutro.patch(`${inboxUrl()}${solicitacao.id}/`, {
        issue: { description_html: "<p>Relato normalizado.</p>", skip_activity: "true" },
      });
      expect(res.status).toBe(200);
      expect(await versoes(solicitacao.id)).toHaveLength(0);
    });

    it("/intake-work-items/ alias: a third party rewrites and the version is recorded (200)", async () => {
      const solicitacao = await solicitacaoDoAutor("Solicitação corrigida pelo apelido");
      const res = await doOutro.patch(`${intakeUrl()}${solicitacao.id}/`, {
        description_html: "<p>Corrigido pelo apelido da rota.</p>",
      });
      expect(res.status).toBe(200);
      expect(await descricaoGravada(solicitacao.id)).toBe("<p>Corrigido pelo apelido da rota.</p>");

      const gravadas = await versoes(solicitacao.id);
      expect(gravadas).toHaveLength(1);
      expect(gravadas[0].descriptionHtml).toBe(DESCRICAO_ORIGINAL);
      expect(gravadas[0].ownedById).toBe(outroId);
      expect(await atividadesDeDescricao(solicitacao.id)).toHaveLength(1);
    });

    it("/intake-work-items/ alias: the automatic normalisation generates no version", async () => {
      const solicitacao = await solicitacaoDoAutor("Solicitação normalizada pelo apelido");
      const res = await doOutro.patch(`${intakeUrl()}${solicitacao.id}/`, {
        description_html: "<p>Relato normalizado pelo apelido.</p>",
        skip_activity: "true",
      });
      expect(res.status).toBe(200);
      expect(await versoes(solicitacao.id)).toHaveLength(0);
    });

    it("a third party edits the title through triage (200) and the authorship is recorded", async () => {
      const solicitacao = await solicitacaoDoAutor("Título da solicitação");
      const res = await doOutro.patch(`${inboxUrl()}${solicitacao.id}/`, {
        issue: { name: "Título ajustado na triagem" },
      });
      expect(res.status).toBe(200);

      const gravado = await prismaReal().issue.findFirstOrThrow({ where: { id: solicitacao.id } });
      expect(gravado.name).toBe("Título ajustado na triagem");
      expect(gravado.updatedById).toBe(outroId);

      const atividades = await prismaReal().issueActivity.findMany({
        where: { issueId: solicitacao.id, field: "name" },
      });
      expect(atividades).toHaveLength(1);
      expect(atividades[0].actorId).toBe(outroId);
    });
  });

  // ── Comments (behaviour that already existed) ──────────────────────────────

  describe("comments", () => {
    let issueId: string;
    let comentarioDoAutorId: string;

    beforeAll(async () => {
      const chamado = await chamadoDoAutor("Chamado dos comentários");
      issueId = chamado.id;
      const res = await doAutor.post(`${issuesUrl()}${issueId}/comments/`, {
        comment_html: "<p>Comentário do autor.</p>",
      });
      expect(res.status).toBe(201);
      comentarioDoAutorId = ((await res.json()) as any).id;
    });

    it("the comment author edits their own comment (200)", async () => {
      const res = await doAutor.patch(`${issuesUrl()}${issueId}/comments/${comentarioDoAutorId}/`, {
        comment_html: "<p>Comentário do autor, corrigido.</p>",
      });
      expect(res.status).toBe(200);
      expect(((await res.json()) as any).comment_html).toBe("<p>Comentário do autor, corrigido.</p>");
    });

    it("a non-author does NOT edit someone else's comment (403)", async () => {
      const res = await doOutro.patch(`${issuesUrl()}${issueId}/comments/${comentarioDoAutorId}/`, {
        comment_html: "<p>Reescrito por outra pessoa.</p>",
      });
      expect(res.status).toBe(403);
      expect(((await res.json()) as any).detail).toBe("Only the author can edit the comment.");
    });

    it("the workspace administrator ALSO does NOT edit someone else's comment (403)", async () => {
      const res = await doAdm.patch(`${issuesUrl()}${issueId}/comments/${comentarioDoAutorId}/`, {
        comment_html: "<p>Reescrito pelo administrador.</p>",
      });
      expect(res.status).toBe(403);
    });
  });
});
