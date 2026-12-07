/**
 * Workspace wiki: pages WITHOUT a linked project, served by the tree
 * `/workspaces/:slug/pages/` and by the `/wiki/` routes.
 *
 * What this file pins down:
 *  - the workspace tree only sees wiki pages (a project page stays out);
 *  - hierarchy: create child, move, reorder, refuse a cycle and a parent from outside;
 *  - archiving and restoring take the subtree; deleting releases the children;
 *  - a private page of another person does not appear;
 *  - permissions through the matrix (`wiki.view`, `wiki.edit`), with per-person exception;
 *  - content versions stored per editing session;
 *  - wiki search and inclusion of the pages in the palette search.
 * Requires an API running against the test database (API_BASE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { cleanDb } from "@tests/helpers/setup";
import {
  apiClient,
  createApiToken,
  createMemberWithToken,
  createProject,
  createUser,
  createWorkspace,
} from "@tests/helpers/factory";

type Cliente = ReturnType<typeof apiClient>;

describe("workspace wiki", () => {
  let slug: string;
  let wsId: string;
  let projectId: string;
  let admin: Cliente;
  let adminId: string;
  let qualidade: Cliente;
  let qualidadeId: string;
  let visualizador: Cliente;
  let atendimento: Cliente;
  let atendimentoId: string;

  beforeAll(async () => {
    await cleanDb();
    const dono = await createUser({ email: "wiki-admin@plane.test", displayName: "Admin da Wiki" });
    adminId = dono.id;
    const ws = await createWorkspace(dono.id);
    slug = ws.slug;
    wsId = ws.id;
    projectId = (await createProject(ws.id, dono.id, { identifier: "WIKIP" })).id;
    await seedWorkflowRoles(prisma, ws.id);
    admin = apiClient((await createApiToken(dono.id)).token);
    const q = await createMemberWithToken(ws.id, 8, projectId, 8);
    qualidade = apiClient(q.token);
    qualidadeId = q.user.id;
    visualizador = apiClient((await createMemberWithToken(ws.id, 5, projectId, 5)).token);
    const a = await createMemberWithToken(ws.id, 6, projectId, 6);
    atendimento = apiClient(a.token);
    atendimentoId = a.user.id;
  });

  afterAll(() => cleanDb());

  const paginas = () => `/workspaces/${slug}/pages/`;
  const arvore = () => `/workspaces/${slug}/wiki/pages/`;
  const buscaDaWiki = (termo: string) => `/workspaces/${slug}/wiki/search/?search=${encodeURIComponent(termo)}`;

  async function criar(cliente: Cliente, corpo: Record<string, unknown>) {
    const res = await cliente.post(paginas(), corpo);
    expect(res.status).toBe(201);
    return (await res.json()) as any;
  }

  async function json(res: Response) {
    expect(res.status).toBe(200);
    return (await res.json()) as any;
  }

  async function idsDaArvore(cliente: Cliente = admin): Promise<string[]> {
    return (await json(await cliente.get(arvore()))).map((p: any) => p.id);
  }

  // ── tree ──────────────────────────────────────────────────────────────────

  it("the tree returns a flat list with parent_id and sort_order, only wiki pages", async () => {
    const wiki = await criar(admin, { name: "Manual" });
    const res = await admin.post(`/workspaces/${slug}/projects/${projectId}/pages/`, { name: "Do Sistema" });
    const doSistema = (await res.json()) as any;

    const lista = await json(await admin.get(arvore()));
    expect(lista).toBeInstanceOf(Array);
    const ids = lista.map((p: any) => p.id);
    expect(ids).toContain(wiki.id);
    expect(ids).not.toContain(doSistema.id);
    const manual = lista.find((p: any) => p.id === wiki.id);
    expect(manual.parent_id).toBeNull();
    expect(typeof manual.sort_order).toBe("number");
    expect(manual.project_ids).toEqual([]);
  });

  it("a project page is not reachable from the workspace tree", async () => {
    const res = await admin.post(`/workspaces/${slug}/projects/${projectId}/pages/`, { name: "Só no Sistema" });
    const doSistema = (await res.json()) as any;
    expect((await admin.get(`${paginas()}${doSistema.id}/`)).status).toBe(404);
    expect((await admin.patch(`${paginas()}${doSistema.id}/`, { name: "x" })).status).toBe(404);
  });

  it("creating ignores project_ids from the body: a wiki page is never born linked to a project", async () => {
    const pagina = await criar(admin, { name: "Sem Vínculo", project_ids: [projectId] });
    expect(pagina.project_ids).toEqual([]);
  });

  it("creating a child stores the parent and it comes after its siblings", async () => {
    const pai = await criar(admin, { name: "Processos" });
    const primeira = await criar(admin, { name: "Primeira", parent_id: pai.id });
    const segunda = await criar(admin, { name: "Segunda", parent: pai.id });
    expect(primeira.parent_id).toBe(pai.id);
    expect(segunda.parent_id).toBe(pai.id);
    expect(segunda.sort_order).toBeGreaterThan(primeira.sort_order);
  });

  it("a parent from another workspace or from a project is refused with 400", async () => {
    const res = await admin.post(`/workspaces/${slug}/projects/${projectId}/pages/`, { name: "Pai de Sistema" });
    const paiDeSistema = (await res.json()) as any;
    expect((await admin.post(paginas(), { name: "Filha", parent_id: paiDeSistema.id })).status).toBe(400);
  });

  it("moving to another parent and reordering through PATCH", async () => {
    const a = await criar(admin, { name: "A" });
    const b = await criar(admin, { name: "B" });
    const filha = await criar(admin, { name: "Filha de A", parent_id: a.id });

    const movida = await json(await admin.patch(`${paginas()}${filha.id}/`, { parent_id: b.id, sort_order: 10 }));
    expect(movida.parent_id).toBe(b.id);
    expect(movida.sort_order).toBe(10);

    const raiz = await json(await admin.patch(`${paginas()}${filha.id}/`, { parent_id: null }));
    expect(raiz.parent_id).toBeNull();
  });

  it("the tree comes out ordered by sort_order", async () => {
    const pai = await criar(admin, { name: "Ordenado" });
    const x = await criar(admin, { name: "X", parent_id: pai.id });
    const y = await criar(admin, { name: "Y", parent_id: pai.id });
    await admin.patch(`${paginas()}${y.id}/`, { sort_order: 1 });

    const irmas = (await json(await admin.get(arvore()))).filter((p: any) => p.parent_id === pai.id);
    expect(irmas.map((p: any) => p.id)).toEqual([y.id, x.id]);
  });

  it("moving the page inside itself or into one of its descendants is refused", async () => {
    const avo = await criar(admin, { name: "Avó" });
    const mae = await criar(admin, { name: "Mãe", parent_id: avo.id });
    const neta = await criar(admin, { name: "Neta", parent_id: mae.id });

    expect((await admin.patch(`${paginas()}${avo.id}/`, { parent_id: avo.id })).status).toBe(400);
    expect((await admin.patch(`${paginas()}${avo.id}/`, { parent_id: neta.id })).status).toBe(400);
  });

  it("archiving takes the subtree and restoring brings it back", async () => {
    const pai = await criar(admin, { name: "Arquivo Pai" });
    const filha = await criar(admin, { name: "Arquivo Filha", parent_id: pai.id });

    expect((await admin.post(`${paginas()}${pai.id}/archive/`, {})).status).toBe(200);
    const ativas = await idsDaArvore();
    expect(ativas).not.toContain(pai.id);
    expect(ativas).not.toContain(filha.id);
    const arquivadas = (await json(await admin.get(`/workspaces/${slug}/archived-pages/`))).map((p: any) => p.id);
    expect(arquivadas).toContain(filha.id);

    expect((await admin.delete(`${paginas()}${pai.id}/archive/`)).status).toBe(200);
    const devolta = await idsDaArvore();
    expect(devolta).toContain(pai.id);
    expect(devolta).toContain(filha.id);
  });

  it("restoring the child of a still-archived parent releases it from the parent", async () => {
    const pai = await criar(admin, { name: "Pai Guardado" });
    const filha = await criar(admin, { name: "Filha Solta", parent_id: pai.id });
    await admin.post(`${paginas()}${pai.id}/archive/`, {});

    const restaurada = await json(await admin.delete(`${paginas()}${filha.id}/archive/`));
    expect(restaurada.parent_id).toBeNull();
    expect(await idsDaArvore()).toContain(filha.id);
  });

  it("deleting the page releases the children instead of making them disappear", async () => {
    const pai = await criar(admin, { name: "Vai Sumir" });
    const filha = await criar(admin, { name: "Fica", parent_id: pai.id });

    expect((await admin.delete(`${paginas()}${pai.id}/`)).status).toBe(204);
    const lista = await json(await admin.get(arvore()));
    expect(lista.find((p: any) => p.id === filha.id).parent_id).toBeNull();
  });

  it("a private page of another person does not appear in the tree and does not open", async () => {
    const privada = await criar(qualidade, { name: "Rascunho Pessoal", access: 1 });
    expect(await idsDaArvore(qualidade)).toContain(privada.id);
    expect(await idsDaArvore(admin)).not.toContain(privada.id);
    expect((await admin.get(`${paginas()}${privada.id}/`)).status).toBe(404);
  });

  // ── permissions ───────────────────────────────────────────────────────────

  it("Visualizador reads the wiki but does not write", async () => {
    const pagina = await criar(admin, { name: "Leitura" });
    expect((await visualizador.get(arvore())).status).toBe(200);
    expect((await visualizador.get(`${paginas()}${pagina.id}/`)).status).toBe(200);
    expect((await visualizador.post(paginas(), { name: "Não pode" })).status).toBe(403);
    expect((await visualizador.patch(`${paginas()}${pagina.id}/`, { name: "Não pode" })).status).toBe(403);
    expect(
      (await visualizador.patch(`${paginas()}${pagina.id}/description/`, { description_html: "<p>x</p>" })).status
    ).toBe(403);
  });

  it("Qualidade writes to the wiki; Support does not", async () => {
    expect((await qualidade.post(paginas(), { name: "Da Qualidade" })).status).toBe(201);
    expect((await atendimento.post(paginas(), { name: "Do Atendimento" })).status).toBe(403);
  });

  it("a per-person grant unlocks writing", async () => {
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: atendimentoId },
      data: { grantedActions: ["wiki.edit"] },
    });
    expect((await atendimento.post(paginas(), { name: "Concedida" })).status).toBe(201);
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: atendimentoId },
      data: { grantedActions: [] },
    });
  });

  it("a per-person denial of wiki.view blocks reading", async () => {
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: qualidadeId },
      data: { revokedActions: ["wiki.view"] },
    });
    expect((await qualidade.get(arvore())).status).toBe(403);
    expect((await qualidade.get(buscaDaWiki("manual"))).status).toBe(403);
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: qualidadeId },
      data: { revokedActions: [] },
    });
  });

  // ── versions ──────────────────────────────────────────────────────────────

  it("saving the content stores the previous version, one per editing session", async () => {
    const pagina = await criar(admin, { name: "Versionada", description_html: "<p>um</p>" });
    const conteudo = `${paginas()}${pagina.id}/description/`;
    const versoes = `${paginas()}${pagina.id}/versions/`;

    expect((await admin.patch(conteudo, { description_html: "<p>dois</p>" })).status).toBe(204);
    expect((await admin.patch(conteudo, { description_html: "<p>três</p>" })).status).toBe(204);
    const umaSessao = await json(await admin.get(versoes));
    expect(umaSessao).toHaveLength(1);
    expect(umaSessao[0].description_html).toBe("<p>um</p>");
    expect(umaSessao[0].owned_by).toBe(adminId);

    expect((await qualidade.patch(conteudo, { description_html: "<p>quatro</p>" })).status).toBe(204);
    const duasSessoes = await json(await admin.get(versoes));
    expect(duasSessoes).toHaveLength(2);
    expect(duasSessoes[0].description_html).toBe("<p>três</p>");
    expect(duasSessoes[0].owned_by).toBe(qualidadeId);

    const detalhe = await json(await admin.get(`${versoes}${duasSessoes[1].id}/`));
    expect(detalhe.description_html).toBe("<p>um</p>");
  });

  it("resending the same content does not open a version", async () => {
    const pagina = await criar(admin, { name: "Sem Mudança", description_html: "<p>igual</p>" });
    await admin.patch(`${paginas()}${pagina.id}/description/`, { description_html: "<p>igual</p>" });
    expect(await json(await admin.get(`${paginas()}${pagina.id}/versions/`))).toHaveLength(0);
  });

  // ── search ────────────────────────────────────────────────────────────────

  it("the wiki search finds by content, without accents and with stemming", async () => {
    const pagina = await criar(admin, {
      name: "Procedimento de Implantação",
      description_html: "<p>Configurar a emissão de certidões negativas</p>",
    });
    const achados = await json(await admin.get(buscaDaWiki("emissao negativa")));
    expect(achados.map((p: any) => p.id)).toContain(pagina.id);
    expect(achados[0]).toHaveProperty("name");
    expect(achados[0]).toHaveProperty("parent_id");

    const peloTitulo = await json(await admin.get(buscaDaWiki("implantacao")));
    expect(peloTitulo.map((p: any) => p.id)).toContain(pagina.id);
  });

  it("the wiki search returns neither project pages nor archived ones", async () => {
    await admin.post(`/workspaces/${slug}/projects/${projectId}/pages/`, { name: "Zebra de Sistema" });
    const arquivada = await criar(admin, { name: "Zebra Arquivada" });
    await admin.post(`${paginas()}${arquivada.id}/archive/`, {});
    const achados = await json(await admin.get(buscaDaWiki("zebra")));
    expect(achados).toEqual([]);
  });

  it("the palette (/search/) includes wiki pages and the project pages of the projects the person belongs to", async () => {
    const wiki = await criar(admin, { name: "Girafa da Wiki" });
    const res = await admin.post(`/workspaces/${slug}/projects/${projectId}/pages/`, { name: "Girafa do Sistema" });
    const doSistema = (await res.json()) as any;

    const corpo = await json(await admin.get(`/workspaces/${slug}/search/?search=girafa`));
    const achadas = corpo.results.page;
    const daWiki = achadas.find((p: any) => p.id === wiki.id);
    expect(daWiki).toMatchObject({ project_ids: [], project__identifiers: [], workspace__slug: slug });
    const deSistema = achadas.find((p: any) => p.id === doSistema.id);
    expect(deSistema.project_ids).toEqual([projectId]);
    expect(deSistema.project__identifiers).toEqual(["WIKIP"]);
  });

  it("without wiki.view the palette does not show wiki pages", async () => {
    await criar(admin, { name: "Ornitorrinco" });
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: qualidadeId },
      data: { revokedActions: ["wiki.view"] },
    });
    const corpo = await json(await qualidade.get(`/workspaces/${slug}/search/?search=ornitorrinco`));
    expect(corpo.results.page).toEqual([]);
    await prisma.workspaceMember.updateMany({
      where: { workspaceId: wsId, memberId: qualidadeId },
      data: { revokedActions: [] },
    });
  });
});
