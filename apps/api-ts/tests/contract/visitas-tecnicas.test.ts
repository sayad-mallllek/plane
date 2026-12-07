/**
 * Technical visits (W08) through the real API: technicians, N-YYYY number,
 * entity city, visit created from a ticket, linked tickets, lock on closing,
 * features (modules), report attachment, list with overdue ones and who can
 * touch what through the matrix. Requires the API running against the test
 * database (API_BASE_URL).
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import prisma from "@db";
import { seedWorkflowRoles } from "@utils/permissions";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";
import { getAnoDaVisita } from "@modules/technical-visit/visit-number";
import { cleanDb } from "@tests/helpers/setup";
import {
  TEST_API_BASE_URL,
  apiClient,
  createApiToken,
  createEntity,
  createIssue,
  createMemberWithToken,
  createModule,
  createProject,
  createUser,
  createWorkspace,
  projectStates,
} from "@tests/helpers/factory";

const ANO = getAnoDaVisita(new Date());

const RELATORIO = {
  started_at: "2026-05-04T12:00:00Z",
  finished_at: "2026-05-04T18:00:00Z",
  summary: "<p>Folha não fechava</p>",
  conclusion: "<p>Folha fechada</p>",
  mot_bug_fix: true,
};

const json = async (res: Response) => (await res.json()) as any;

describe("technical visits", () => {
  let slug: string;
  let wsId: string;
  let projectId: string;
  let identifier: string;
  let entityId: string;
  let admin: ReturnType<typeof apiClient>;
  let gestor: ReturnType<typeof apiClient>;
  let tecnico: ReturnType<typeof apiClient>;
  let tecnicoToken: string;
  let tecnicoId: string;
  let colega: ReturnType<typeof apiClient>;
  let colegaId: string;
  let adminId: string;

  const visitas = (sufixo = "") => `/workspaces/${slug}/technical-visits/${sufixo}`;

  /** Technician's visit, created by whoever manages. */
  const createVisitaDoTecnico = async (extra: Record<string, unknown> = {}) =>
    json(await gestor.post(visitas(), { technician_id: tecnicoId, scheduled_date: "2026-05-04T12:00:00Z", ...extra }));

  const closeIssue = async (issueId: string) => {
    const concluido = (await projectStates(projectId)).byGroup("completed")[0]!;
    await prisma.issue.update({ where: { id: issueId }, data: { stateId: concluido.id } });
  };

  const upload = (token: string, visitId: string, nome = "relatorio-assinado.pdf") => {
    const form = new FormData();
    form.append("file", new File(["%PDF-1.4 assinado"], nome, { type: "application/pdf" }));
    return fetch(`${TEST_API_BASE_URL}/api/v1${visitas(`${visitId}/attachments/`)}`, {
      method: "POST",
      headers: { "X-Api-Key": token },
      body: form,
    });
  };

  beforeAll(async () => {
    await cleanDb();
    const owner = await createUser();
    adminId = owner.id;
    const ws = await createWorkspace(owner.id);
    slug = ws.slug;
    wsId = ws.id;
    const project = await createProject(ws.id, owner.id);
    projectId = project.id;
    identifier = project.identifier;
    admin = apiClient((await createApiToken(owner.id)).token);
    const g = await createMemberWithToken(ws.id, 18, projectId, 18);
    gestor = apiClient(g.token);
    const t = await createMemberWithToken(ws.id, 6, projectId, 6);
    tecnico = apiClient(t.token);
    tecnicoToken = t.token;
    tecnicoId = t.user.id;
    const c = await createMemberWithToken(ws.id, 6, projectId, 6);
    colega = apiClient(c.token);
    colegaId = c.user.id;
    await seedWorkflowRoles(prisma, ws.id);
    entityId = (await createEntity(ws.id, { name: "Prefeitura de Bonito", city: "Bonito", state: "MS" })).id;
  });

  afterAll(() => cleanDb());

  describe("creation", () => {
    it("saves the chosen technician and 2nd technician, not whoever created it", async () => {
      const res = await gestor.post(visitas(), { technician_id: tecnicoId, technician2_id: colegaId });
      expect(res.status).toBe(201);
      const visita = await json(res);
      expect(visita.technician_id).toBe(tecnicoId);
      expect(visita.technician2_id).toBe(colegaId);
      expect(visita.technician.id).toBe(tecnicoId);
      expect(typeof visita.technician.display_name).toBe("string");
    });

    it("with no technician informed, the technician is whoever created it", async () => {
      const visita = await json(await tecnico.post(visitas(), {}));
      expect(visita.technician_id).toBe(tecnicoId);
    });

    it("a technician outside the workspace comes back in the field", async () => {
      const estranho = await createUser();
      const res = await gestor.post(visitas(), { technician_id: estranho.id });
      expect(res.status).toBe(400);
      expect((await json(res)).errors).toEqual([{ path: "technician_id", message: expect.any(String) }]);
    });

    it("a 2nd technician equal to the first is rejected", async () => {
      const res = await gestor.post(visitas(), { technician_id: tecnicoId, technician2_id: tecnicoId });
      expect(res.status).toBe(400);
      expect((await json(res)).errors[0].path).toBe("technician2_id");
    });

    it("the city comes from the entity and what was typed wins", async () => {
      expect((await json(await gestor.post(visitas(), { entity_id: entityId }))).city).toBe("Bonito");
      expect((await json(await gestor.post(visitas(), { entity_id: entityId, city: "Jardim" }))).city).toBe("Jardim");
    });

    it("a visitor does not record a visit", async () => {
      const v = await createMemberWithToken(wsId, 5, projectId, 5);
      expect((await apiClient(v.token).post(visitas(), {})).status).toBe(403);
    });
  });

  describe("N-YYYY number", () => {
    it("is generated on the server, in sequence within the year, ignoring what the client sends", async () => {
      const outro = await createWorkspace(adminId);
      const cliente = admin;
      const url = `/workspaces/${outro.slug}/technical-visits/`;
      const a = await json(await cliente.post(url, { visit_number: "999-1999" }));
      const b = await json(await cliente.post(url, {}));
      expect(a.visit_number).toBe(`1-${ANO}`);
      expect(b.visit_number).toBe(`2-${ANO}`);
    });

    it("continues after the highest number of the year that came from the SAC", async () => {
      const outro = await createWorkspace(adminId);
      await prisma.technicalVisit.create({ data: { workspaceId: outro.id, visitNumber: `41-${ANO}` } });
      await prisma.technicalVisit.create({ data: { workspaceId: outro.id, visitNumber: `99-${ANO - 1}` } });
      const nova = await json(await admin.post(`/workspaces/${outro.slug}/technical-visits/`, {}));
      expect(nova.visit_number).toBe(`42-${ANO}`);
    });

    it("simultaneous creations do not repeat a number", async () => {
      const outro = await createWorkspace(adminId);
      const url = `/workspaces/${outro.slug}/technical-visits/`;
      const criadas = await Promise.all(Array.from({ length: 8 }, () => admin.post(url, {}).then(json)));
      const numeros = criadas.map((v) => v.visit_number);
      expect(new Set(numeros).size).toBe(8);
      expect(numeros).toContain(`8-${ANO}`);
    });
  });

  describe("from a ticket", () => {
    it("is born linked to the ticket, with its entity and system", async () => {
      const chamado = await createIssue(projectId, wsId, { name: "Folha não fecha", entityId, sequenceId: 7 });
      const res = await tecnico.post(visitas(), { issue_ids: [chamado.id] });
      expect(res.status).toBe(201);
      const visita = await json(res);
      expect(visita.entity_id).toBe(entityId);
      expect(visita.city).toBe("Bonito");
      expect(visita.project_ids).toEqual([projectId]);
      expect(visita.issues).toEqual([
        expect.objectContaining({ id: chamado.id, name: "Folha não fecha", code: `${identifier}-7`, is_open: true }),
      ]);
    });

    it("a ticket from another workspace is rejected", async () => {
      const outro = await createWorkspace(adminId);
      const p = await createProject(outro.id, adminId);
      const alheio = await createIssue(p.id, outro.id);
      const res = await tecnico.post(visitas(), { issue_ids: [alheio.id] });
      expect(res.status).toBe(400);
      expect((await json(res)).errors[0].path).toBe("issue_ids");
    });
  });

  describe("linked tickets", () => {
    it("linking and unlinking appears in the visit response", async () => {
      const visita = await createVisitaDoTecnico();
      const chamado = await createIssue(projectId, wsId, { name: "Vincular", sequenceId: 20 });
      const vinculo = await tecnico.post(visitas(`${visita.id}/issues/`), { issue_id: chamado.id });
      expect(vinculo.status).toBe(201);
      expect((await json(vinculo)).issues.map((i: any) => i.id)).toEqual([chamado.id]);
      expect((await json(await tecnico.get(visitas(`${visita.id}/`)))).issues[0].code).toBe(`${identifier}-20`);

      expect((await tecnico.post(visitas(`${visita.id}/issues/`), { issue_id: chamado.id })).status).toBe(409);
      expect((await tecnico.delete(visitas(`${visita.id}/issues/${chamado.id}/`))).status).toBe(204);
      expect((await json(await tecnico.get(visitas(`${visita.id}/`)))).issues).toEqual([]);
    });

    it("a ticket from another workspace is not linked", async () => {
      const visita = await createVisitaDoTecnico();
      const outro = await createWorkspace(adminId);
      const p = await createProject(outro.id, adminId);
      const alheio = await createIssue(p.id, outro.id);
      expect((await tecnico.post(visitas(`${visita.id}/issues/`), { issue_id: alheio.id })).status).toBe(404);
    });

    it("whoever is not the visit's technician cannot link", async () => {
      const visita = await createVisitaDoTecnico();
      const chamado = await createIssue(projectId, wsId);
      expect((await colega.post(visitas(`${visita.id}/issues/`), { issue_id: chamado.id })).status).toBe(403);
    });
  });

  describe("closing", () => {
    it("without the filled report it returns each missing field", async () => {
      const visita = await createVisitaDoTecnico();
      const res = await tecnico.patch(visitas(`${visita.id}/`), { status: VISIT_STATUS.CONCLUIDA });
      expect(res.status).toBe(422);
      const corpo = await json(res);
      expect(corpo.errors.map((e: any) => e.path)).toEqual([
        "started_at",
        "finished_at",
        "summary",
        "conclusion",
        "motivos",
      ]);
      expect((await json(await tecnico.get(visitas(`${visita.id}/`)))).status).toBe(VISIT_STATUS.AGENDADA);
    });

    it("an open linked ticket blocks; once the ticket is completed, it closes", async () => {
      const chamado = await createIssue(projectId, wsId, { sequenceId: 30 });
      const visita = await createVisitaDoTecnico({ issue_ids: [chamado.id] });
      const res = await tecnico.patch(visitas(`${visita.id}/`), { ...RELATORIO, status: VISIT_STATUS.CONCLUIDA });
      expect(res.status).toBe(422);
      const erro = (await json(res)).errors[0];
      expect(erro.path).toBe("issues");
      expect(erro.message).toContain(`${identifier}-30`);

      // The rejection saves nothing from the PATCH: the report goes again.
      expect((await json(await tecnico.get(visitas(`${visita.id}/`)))).summary).toBeNull();
      await closeIssue(chamado.id);
      const ok = await tecnico.patch(visitas(`${visita.id}/`), { ...RELATORIO, status: VISIT_STATUS.CONCLUIDA });
      expect(ok.status).toBe(200);
      expect((await json(ok)).status).toBe(VISIT_STATUS.CONCLUIDA);
    });

    it("the end is not invented on completion", async () => {
      const visita = await createVisitaDoTecnico();
      const { finished_at: _fim, ...semFim } = RELATORIO;
      const res = await tecnico.patch(visitas(`${visita.id}/`), { ...semFim, status: VISIT_STATUS.CONCLUIDA });
      expect(res.status).toBe(422);
      expect((await json(res)).errors.map((e: any) => e.path)).toEqual(["finished_at"]);
    });
  });

  describe("who touches what", () => {
    it("the owning technician fills the report; the colleague does not", async () => {
      const visita = await createVisitaDoTecnico();
      expect((await tecnico.patch(visitas(`${visita.id}/`), { summary: "<p>ok</p>" })).status).toBe(200);
      expect((await colega.patch(visitas(`${visita.id}/`), { summary: "<p>meu</p>" })).status).toBe(403);
    });

    it("the owner cannot change date or technician or cancel; whoever manages does", async () => {
      const visita = await createVisitaDoTecnico();
      const url = visitas(`${visita.id}/`);
      expect((await tecnico.patch(url, { scheduled_date: "2026-06-01T12:00:00Z" })).status).toBe(403);
      expect((await tecnico.patch(url, { technician_id: colegaId })).status).toBe(403);
      expect((await tecnico.patch(url, { status: VISIT_STATUS.CANCELADA })).status).toBe(403);

      const trocada = await json(
        await gestor.patch(url, { technician_id: colegaId, scheduled_date: "2026-06-01T12:00:00Z" })
      );
      expect(trocada.technician_id).toBe(colegaId);
      expect((await gestor.patch(url, { status: VISIT_STATUS.CANCELADA })).status).toBe(200);
      expect((await colega.patch(url, { summary: "<p>depois</p>" })).status).toBe(409);
    });

    it("deleting is for whoever manages", async () => {
      const visita = await createVisitaDoTecnico();
      expect((await tecnico.delete(visitas(`${visita.id}/`))).status).toBe(403);
      expect((await gestor.delete(visitas(`${visita.id}/`))).status).toBe(204);
    });

    it("a per-person grant unlocks what the role does not give", async () => {
      const visita = await createVisitaDoTecnico();
      await prisma.workspaceMember.updateMany({
        where: { workspaceId: wsId, memberId: tecnicoId },
        data: { grantedActions: ["visit.manage.all"] },
      });
      const res = await tecnico.patch(visitas(`${visita.id}/`), { scheduled_date: "2026-07-01T12:00:00Z" });
      await prisma.workspaceMember.updateMany({
        where: { workspaceId: wsId, memberId: tecnicoId },
        data: { grantedActions: [] },
      });
      expect(res.status).toBe(200);
    });
  });

  describe("features (modules)", () => {
    it("accepts a module from the visit's systems and rejects one from another system", async () => {
      const modulo = await createModule(projectId, wsId, { name: "Folha" });
      const outroSistema = await createProject(wsId, adminId);
      const alheio = await createModule(outroSistema.id, wsId);
      const visita = await createVisitaDoTecnico({ project_ids: [projectId] });
      const url = visitas(`${visita.id}/`);

      const recusa = await tecnico.patch(url, { module_ids: [alheio.id] });
      expect(recusa.status).toBe(400);
      expect((await json(recusa)).errors[0].path).toBe("module_ids");

      const ok = await json(await tecnico.patch(url, { module_ids: [modulo.id] }));
      expect(ok.module_ids).toEqual([modulo.id]);
      expect(ok.modules).toEqual([{ id: modulo.id, name: "Folha", project_id: projectId }]);
      expect(ok.projects[0]).toMatchObject({ id: projectId, identifier });
    });
  });

  describe("report attachment", () => {
    it("uploads, lists and downloads", async () => {
      const visita = await createVisitaDoTecnico();
      const res = await upload(tecnicoToken, visita.id);
      expect(res.status).toBe(201);
      const corpo = await json(res);
      expect(corpo.attachments).toEqual([
        expect.objectContaining({ name: "relatorio-assinado.pdf", size: 17, mime_type: "application/pdf" }),
      ]);
      const baixado = await tecnico.get(visitas(`${visita.id}/attachments/${corpo.attachments[0].id}/`));
      expect(baixado.status).toBe(200);
      expect(await baixado.text()).toBe("%PDF-1.4 assinado");
      expect(baixado.headers.get("content-disposition")).toContain("relatorio-assinado.pdf");
    });

    it("in Aguardando Assinatura, attaching the signed report completes the visit", async () => {
      const visita = await createVisitaDoTecnico(RELATORIO);
      const aguardando = await tecnico.patch(visitas(`${visita.id}/`), { status: VISIT_STATUS.AGUARDANDO_ASSINATURA });
      expect(aguardando.status).toBe(200);
      const corpo = await json(await upload(tecnicoToken, visita.id));
      expect(corpo.status).toBe(VISIT_STATUS.CONCLUIDA);
    });

    it("if the visit cannot close, the attachment is not saved", async () => {
      const visita = await createVisitaDoTecnico(RELATORIO);
      await tecnico.patch(visitas(`${visita.id}/`), { status: VISIT_STATUS.AGUARDANDO_ASSINATURA });
      const chamado = await createIssue(projectId, wsId, { sequenceId: 40 });
      await tecnico.post(visitas(`${visita.id}/issues/`), { issue_id: chamado.id });
      const res = await upload(tecnicoToken, visita.id);
      expect(res.status).toBe(422);
      const detalhe = await json(await tecnico.get(visitas(`${visita.id}/`)));
      expect(detalhe.attachments).toEqual([]);
      expect(detalhe.status).toBe(VISIT_STATUS.AGUARDANDO_ASSINATURA);
    });

    it("the colleague cannot attach to another's visit", async () => {
      const visita = await createVisitaDoTecnico();
      const c = await prisma.apiToken.findFirstOrThrow({ where: { userId: colegaId } });
      expect((await upload(c.token, visita.id)).status).toBe(403);
    });
  });

  describe("list", () => {
    let slugLista: string;
    let tecnicoLista: string;
    let entidadeLista: string;
    let vencida: string;

    beforeAll(async () => {
      const ws = await createWorkspace(adminId);
      slugLista = ws.slug;
      tecnicoLista = (await createMemberWithToken(ws.id, 6)).user.id;
      entidadeLista = (await createEntity(ws.id, { name: "Câmara" })).id;
      const criar = (data: Record<string, unknown>) =>
        prisma.technicalVisit.create({ data: { workspaceId: ws.id, ...data } as any });
      vencida = (
        await criar({ technicianId: tecnicoLista, scheduledDate: new Date("2026-01-10T12:00:00Z"), status: 0 })
      ).id;
      await criar({ entityId: entidadeLista, scheduledDate: new Date("2026-02-10T12:00:00Z"), status: 4 });
      await criar({ scheduledDate: new Date("2099-01-10T12:00:00Z"), status: 0 });
    });

    const listar = async (q = "") => json(await admin.get(`/workspaces/${slugLista}/technical-visits/${q}`));

    it("marks the overdue one", async () => {
      const pagina = await listar();
      const porId = new Map(pagina.results.map((v: any) => [v.id, v.is_overdue]));
      expect(porId.get(vencida)).toBe(true);
      expect([...porId.values()].filter(Boolean)).toHaveLength(1);
    });

    it("filters overdue, technician, entity and period", async () => {
      expect((await listar("?overdue=true")).results.map((v: any) => v.id)).toEqual([vencida]);
      expect((await listar(`?technician_id=${tecnicoLista}`)).results.map((v: any) => v.id)).toEqual([vencida]);
      expect((await listar(`?entity_id=${entidadeLista}`)).total_count).toBe(1);
      expect((await listar("?date_from=2026-01-01&date_to=2026-02-28")).total_count).toBe(2);
    });

    it("paginates", async () => {
      const primeira = await listar("?cursor=2:0:0");
      expect(primeira.results).toHaveLength(2);
      expect(primeira.total_count).toBe(3);
      expect(primeira.next_page_results).toBe(true);
      expect((await listar(`?cursor=${primeira.next_cursor}`)).results).toHaveLength(1);
    });
  });
});
