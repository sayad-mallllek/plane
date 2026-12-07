/**
 * Home page dashboard: open vs. closed series by period, tasks with a due date
 * (and whether the person can complete them), month metrics decided by the role,
 * issues by project and the person's details. All for the logged-in user
 * (assignee or creator), seen by an Administrator and by a Viewer.
 * Real API + test database.
 */
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  addAssignee,
  addMember,
  apiClient,
  createApiToken,
  createEntity,
  createIssue,
  createProject,
  createUser,
  createWorkspace,
  projectStates,
  TEST_API_BASE_URL,
} from "@tests/helpers/factory";
import { prismaReal } from "@tests/helpers/prisma-real";
import { cleanDb } from "@tests/helpers/setup";

const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;

const soma = (dias: any[], campo: "abertos" | "encerrados") => dias.reduce((t, d) => t + d[campo], 0);

describe("home dashboard: series, tasks, metrics, projects and profile", () => {
  let ana: ReturnType<typeof apiClient>;
  let vera: ReturnType<typeof apiClient>;
  let tarefaDaVera: string;
  let slug: string;
  let anaId: string;
  let tributos: string;
  let concluidoTributos: string;
  let tarefaDeAmanha: string;
  let tarefaAtrasada: string;
  const ultimoLogin = new Date("2026-09-20T12:30:00.000Z");

  beforeAll(async () => {
    await cleanDb();
    const db = prismaReal();
    const agora = Date.now();

    const dona = await createUser({ firstName: "Ana", lastName: "Atendente", email: "ana@painel.test" });
    anaId = dona.id;
    ana = apiClient((await createApiToken(dona.id)).token);
    const ws = await createWorkspace(dona.id);
    slug = ws.slug;
    await db.workspaceMember.updateMany({
      where: { workspaceId: ws.id, memberId: anaId },
      data: { companyRole: "Suporte" },
    });

    const p1 = await createProject(ws.id, anaId, { name: "Tributos", identifier: "TRIB" });
    const p2 = await createProject(ws.id, anaId, { name: "Folha", identifier: "FOLHA" });
    tributos = p1.id;
    const estados1 = await projectStates(p1.id);
    const estados2 = await projectStates(p2.id);
    const todo1 = (estados1.byName.get("Todo") as { id: string }).id;
    const done1 = (estados1.byName.get("Done") as { id: string }).id;
    const todo2 = (estados2.byName.get("Todo") as { id: string }).id;
    const done2 = (estados2.byName.get("Done") as { id: string }).id;
    concluidoTributos = done1;

    const bia = await createUser({ firstName: "Bia" });
    const caio = await createUser({ firstName: "Caio" });
    await addMember(ws.id, bia.id, 15, p1.id, 15);
    await addMember(ws.id, caio.id, 15, p1.id, 15);
    // Vera is a Viewer (5) in the workspace and in Tributos.
    const visualizadora = await createUser({ firstName: "Vera", lastName: "Viewera" });
    vera = apiClient((await createApiToken(visualizadora.id)).token);
    await addMember(ws.id, visualizadora.id, 5, p1.id, 5);
    // Repeated membership with the same project (the database uniqueness includes
    // `deleted_at`, which is null in both): the profile must list Tributos only once.
    await db.projectMember.create({
      data: { projectId: p1.id, workspaceId: ws.id, memberId: anaId, role: 20, isActive: true },
    });

    const prefeitura = await createEntity(ws.id, { name: "Prefeitura de Dourados" });

    const criar = async (
      projectId: string,
      stateId: string,
      dono: string,
      opcoes: { criadoHa?: number; encerradoHa?: number; prazoEm?: number; nome?: string; prioridade?: string } = {}
    ) => {
      const issue = await createIssue(projectId, ws.id, {
        name: opcoes.nome ?? "Chamado",
        stateId,
        priority: opcoes.prioridade ?? "medium",
        entityId: prefeitura.id,
        ...(opcoes.prazoEm !== undefined ? { targetDate: new Date(agora + opcoes.prazoEm) } : {}),
      });
      await db.issue.update({
        where: { id: issue.id },
        data: {
          createdAt: new Date(agora - (opcoes.criadoHa ?? 0)),
          ...(opcoes.encerradoHa !== undefined ? { completedAt: new Date(agora - opcoes.encerradoHa) } : {}),
        },
      });
      await addAssignee(issue.id, dono, projectId, ws.id);
      return issue.id;
    };

    // From Ana: 2 open today (one due tomorrow, another with no due date), 1 opened
    // 2 days ago and closed now, 1 overdue opened 3 days ago, 1 old closed
    // 40 days ago and 1 in Folha opened yesterday.
    tarefaDeAmanha = await criar(tributos, todo1, anaId, { prazoEm: DIA_MS, nome: "Guia do ISS", prioridade: "high" });
    await criar(tributos, todo1, anaId, { nome: "Sem prazo" });
    await criar(tributos, done1, anaId, { criadoHa: 2 * DIA_MS, encerradoHa: 60_000, nome: "Encerrado agora" });
    tarefaAtrasada = await criar(tributos, todo1, anaId, {
      criadoHa: 3 * DIA_MS,
      prazoEm: -2 * DIA_MS,
      nome: "Atrasado",
    });
    await criar(tributos, done1, anaId, { criadoHa: 45 * DIA_MS, encerradoHa: 40 * DIA_MS, nome: "Antigo" });
    await criar(p2.id, todo2, anaId, { criadoHa: DIA_MS, prazoEm: 5 * DIA_MS, nome: "Folha de setembro" });
    // Created by Ana, unassigned: counts in the series (as creator), not in the tasks.
    const criadoPelaAna = await createIssue(p2.id, ws.id, {
      name: "Aberto pela Ana",
      stateId: done2,
      createdById: anaId,
    });
    await db.issue.update({ where: { id: criadoPelaAna.id }, data: { completedAt: new Date(agora - 30_000) } });

    // From the others: Bia closed 3 this month, Caio 1. They do not enter Ana's series.
    await Promise.all([1, 2, 3].map(() => criar(tributos, done1, bia.id, { encerradoHa: HORA_MS })));
    await criar(tributos, done1, caio.id, { encerradoHa: HORA_MS });

    // Month movements: Vera changed the stage of one issue and commented on two
    // (one of them the same), so she moved 2 issues with 2 comments. Bia
    // changed the stage of 3. Caio commented on an issue in ANOTHER workspace: it does not count.
    tarefaDaVera = await criar(tributos, todo1, visualizadora.id, { prazoEm: 2 * DIA_MS, nome: "Tarefa da Vera" });
    const trilha = (issueId: string, actorId: string) =>
      db.issueActivity.create({
        data: {
          issueId,
          workspaceId: ws.id,
          projectId: tributos,
          actorId,
          verb: "updated",
          field: "state",
          newValue: "Todo",
        },
      });
    const comentario = (issueId: string, actorId: string, workspaceId = ws.id, projectId = tributos) =>
      db.issueComment.create({
        data: { issueId, workspaceId, projectId, actorId, commentHtml: "<p>ok</p>", commentStripped: "ok" },
      });
    await trilha(tarefaDaVera, visualizadora.id);
    await comentario(tarefaDaVera, visualizadora.id);
    await comentario(tarefaAtrasada, visualizadora.id);
    await Promise.all([tarefaDeAmanha, tarefaAtrasada, tarefaDaVera].map((id) => trilha(id, bia.id)));
    const outroEspaco = await createWorkspace(caio.id);
    const outroSistema = await createProject(outroEspaco.id, caio.id, { name: "Outro", identifier: "OUT" });
    const deFora = await createIssue(outroSistema.id, outroEspaco.id, { name: "De fora" });
    await comentario(deFora.id, caio.id, outroEspaco.id, outroSistema.id);

    await db.auditLog.create({
      data: {
        workspaceId: ws.id,
        actorId: anaId,
        entity: "user",
        entityId: anaId,
        action: "login",
        createdAt: ultimoLogin,
      },
    });
  });

  afterAll(() => cleanDb());

  const getJson = async (path: string, quem: "ana" | "vera" = "ana") => {
    const res = await (quem === "vera" ? vera : ana).get(`/workspaces/${slug}/home/${path}`);
    return { status: res.status, body: (await res.json()) as any };
  };

  it("without a session the dashboard routes respond 401", async () => {
    const rotas = [
      "serie-de-chamados/",
      "tarefas/",
      "metricas-do-mes/",
      "chamados-por-sistema/",
      "perfil/",
      "atividade/",
    ];
    const respostas = await Promise.all(
      rotas.map((r) => fetch(`${TEST_API_BASE_URL}/api/v1/workspaces/${slug}/home/${r}`))
    );
    expect(respostas.map((r) => r.status)).toEqual(rotas.map(() => 401));
  });

  it("the week series has 7 days, the person's open and closed ones, without the others'", async () => {
    const { status, body } = await getJson("serie-de-chamados/?periodo=semana");
    expect(status).toBe(200);
    expect(body.periodo).toBe("semana");
    expect(body.dias).toHaveLength(7);
    expect(Object.keys(body.dias[0]).toSorted()).toEqual(["abertos", "data", "encerrados"]);
    // Opened in the week: 2 today, 1 two days ago, 1 three days ago, 1 yesterday, 1 created by her today.
    expect(soma(body.dias, "abertos")).toBe(6);
    // Closed in the week: the current one and the one she created.
    expect(soma(body.dias, "encerrados")).toBe(2);
    expect(body.total_abertos).toBe(6);
    expect(body.total_encerrados).toBe(2);
  });

  it("the quarter reaches the old issue and an invalid period falls back to the week", async () => {
    const trimestre = await getJson("serie-de-chamados/?periodo=trimestre");
    expect(trimestre.body.dias).toHaveLength(90);
    expect(soma(trimestre.body.dias, "abertos")).toBe(7);
    expect(soma(trimestre.body.dias, "encerrados")).toBe(3);

    const mes = await getJson("serie-de-chamados/?periodo=mes");
    expect(mes.body.dias).toHaveLength(30);

    const invalido = await getJson("serie-de-chamados/?periodo=decada");
    expect(invalido.body.periodo).toBe("semana");
  });

  it("tasks: only open ones with a due date, nearest due date first, with project, entity and completion stage", async () => {
    const { status, body } = await getJson("tarefas/");
    expect(status).toBe(200);
    expect(body.map((t: any) => t.name)).toEqual(["Atrasado", "Guia do ISS", "Folha de setembro"]);
    const amanha = body.find((t: any) => t.id === tarefaDeAmanha);
    expect(amanha).toMatchObject({
      project_id: tributos,
      project_name: "Tributos",
      project_identifier: "TRIB",
      entity_name: "Prefeitura de Dourados",
      priority: "high",
      completed_state_id: concluidoTributos,
      pode_concluir: true,
    });
    expect(amanha.numero).toMatch(/^\d+-\d{4}$/);
    expect(typeof amanha.target_date).toBe("string");
    expect(body.find((t: any) => t.id === tarefaAtrasada)).toBeDefined();
    // Administrator moves to any stage: completes all of them.
    expect(body.every((t: any) => t.pode_concluir === true)).toBe(true);
  });

  it("Viewer tasks: theirs shows up, but without the ability to complete", async () => {
    const { status, body } = await getJson("tarefas/", "vera");
    expect(status).toBe(200);
    expect(body.map((t: any) => t.id)).toEqual([tarefaDaVera]);
    expect(body[0]).toMatchObject({ completed_state_id: concluidoTributos, pode_concluir: false });
  });

  it("Administrator metrics: closed, open, average time and closed ranking", async () => {
    const { status, body } = await getJson("metricas-do-mes/");
    expect(status).toBe(200);
    // Bia 3, Ana 1, Caio 1: Ana shares 2nd place with Caio. The closed one of the
    // month was opened 2 days ago and closed 1 minute ago: 48 h, rounded.
    expect(body).toEqual([
      { rotulo: "Closed", valor: "1", complemento: "this month" },
      { rotulo: "Em aberto", valor: "4", complemento: "with you" },
      { rotulo: "Avg. time", valor: "48 h", complemento: "to close" },
      { rotulo: "Ranking", valor: "#2", complemento: "of 3 people" },
    ]);
  });

  it("Viewer metrics: moved, comments, open and movement ranking", async () => {
    const { status, body } = await getJson("metricas-do-mes/", "vera");
    expect(status).toBe(200);
    expect(body.map((m: any) => m.rotulo)).not.toContain("Closed");
    // Bia moved 3 issues, Vera 2. Caio's comment is from another workspace.
    expect(body).toEqual([
      { rotulo: "Moved", valor: "2", complemento: "this month" },
      { rotulo: "Comments", valor: "2", complemento: "this month" },
      { rotulo: "Em aberto", valor: "1", complemento: "with you" },
      { rotulo: "Ranking", valor: "#2", complemento: "of 2 people" },
    ]);
  });

  it("issues by project: opened in the period, from the project with the most issues to the fewest", async () => {
    const { status, body } = await getJson("chamados-por-sistema/?periodo=semana");
    expect(status).toBe(200);
    expect(body.periodo).toBe("semana");
    expect(body.sistemas).toEqual([
      expect.objectContaining({ project_name: "Tributos", project_identifier: "TRIB", total: 4 }),
      expect.objectContaining({ project_name: "Folha", project_identifier: "FOLHA", total: 2 }),
    ]);
  });

  it("profile: name, role, team, workspace join date, projects, email and last access", async () => {
    const { status, body } = await getJson("perfil/");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      id: anaId,
      nome: "Ana Atendente",
      email: "ana@painel.test",
      equipe: "Suporte",
      ultimo_acesso: ultimoLogin.toISOString(),
      gestor: null,
    });
    expect(typeof body.papel).toBe("string");
    expect(body.papel.length).toBeGreaterThan(0);
    expect(typeof body.entrou_em).toBe("string");
    expect(body.sistemas.map((s: any) => s.name).toSorted()).toEqual(["Folha", "Tributos"]);
    // Ana works in both active projects of the workspace: the summary is the total, without a list.
    expect(body.sistemas_resumo).toEqual({ texto: "All systems (2)", etiquetas: [], restantes: 0 });
  });

  it("Viewer profile: only the project they work in, as a tag", async () => {
    const { status, body } = await getJson("perfil/", "vera");
    expect(status).toBe(200);
    expect(body.papel).toBe("Viewer");
    expect(body.sistemas_resumo).toEqual({
      texto: null,
      etiquetas: [{ id: tributos, name: "Tributos", identifier: "TRIB" }],
      restantes: 0,
    });
  });
});
