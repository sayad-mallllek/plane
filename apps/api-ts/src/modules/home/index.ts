/**
 * Home page summary.
 *
 * The home needs a dozen counts (mine, the department's, due dates, triage
 * queue). Fetching each from a different endpoint would make the screen open with ten
 * requests and flicker number by number — here they come out in a single query.
 *
 * Everything is counted within the projects the user takes part in: the home is the
 * personal view of the day, not a dashboard of the whole workspace.
 */
import { Elysia } from "elysia";
import prisma from "@db";
import { authPlugin } from "@middleware/auth";
import { getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";
import { inicioDeHoje } from "@utils/prazo";
import { vencimento } from "@utils/serialize";
import { painelDao, type EscopoDaPessoa } from "@modules/home/painel.dao";
import { readPeriodoDaSerie } from "@modules/home/painel.rules";
import { createPainelService } from "@modules/home/painel.service";
import { widgetsDao } from "@modules/home/widgets.dao";
import { createWidgetsService } from "@modules/home/widgets.service";

const painel = createPainelService({ dao: painelDao, now: () => new Date() });
const widgets = createWidgetsService({ dao: widgetsDao });

/** The dashboard is always the logged-in person's, within a workspace they are a member of. */
async function readEscopo(slug: string, userId: string): Promise<EscopoDaPessoa> {
  const ws = await getWorkspaceOrFail(slug);
  await requireWorkspaceMember(ws.id, userId);
  return { workspaceId: ws.id, userId };
}

/** Groups that represent work that is still open. */
const GRUPOS_ABERTOS = ["backlog", "unstarted", "started", "triage"];

export const homeModule = new Elysia({ prefix: "/workspaces/:slug" })
  .use(authPlugin)

  .get("/home-summary/", async ({ params: { slug }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);

    const meusProjetos = await prisma.projectMember.findMany({
      where: { workspaceId: ws.id, memberId: user.id, isActive: true, deletedAt: null },
      select: { projectId: true },
    });
    const projectIds = meusProjetos.map((p) => p.projectId);

    // Without a project there is nothing to count — returning zeros keeps the screen from showing
    // "loading" forever on a freshly created account.
    if (projectIds.length === 0) {
      return {
        meus_abertos: 0,
        meus_atrasados: 0,
        meus_vencem_hoje: 0,
        abertos_por_mim: 0,
        em_triagem: 0,
        solicitacoes_pendentes: 0,
        concluidos_7d: 0,
        criados_7d: 0,
        por_prioridade: [],
        por_etapa: [],
        projetos: 0,
      };
    }

    // `agora` is the overdue cutoff: with an hourly due date, a ticket that was due
    // at 2pm is already overdue at 3pm, even if the day has not turned over.
    const agora = new Date();
    const amanha = inicioDeHoje(1);
    const seteDiasAtras = inicioDeHoje(-7);

    const base = { workspaceId: ws.id, projectId: { in: projectIds }, deletedAt: null, isDraft: false } as const;
    const meus = { ...base, assignees: { some: { assigneeId: user.id, deletedAt: null } } };
    const abertos = { state: { group: { in: GRUPOS_ABERTOS } } };

    const [
      meus_abertos,
      meus_atrasados,
      meus_vencem_hoje,
      abertos_por_mim,
      em_triagem,
      solicitacoes_pendentes,
      concluidos_7d,
      criados_7d,
      prioridades,
      etapas,
    ] = await Promise.all([
      prisma.issue.count({ where: { ...meus, ...abertos } }),
      prisma.issue.count({ where: { ...meus, ...abertos, targetDate: { lt: agora } } }),
      // "Due today" is what is STILL going to fall due today. What has already passed the hour
      // counts as overdue — the two numbers cannot sum the same ticket.
      prisma.issue.count({ where: { ...meus, ...abertos, targetDate: { gte: agora, lt: amanha } } }),
      prisma.issue.count({ where: { ...base, ...abertos, createdById: user.id } }),
      prisma.issue.count({ where: { ...base, state: { group: "triage" } } }),
      // Intake convention: -2 pending, -1 rejected, 0 deferred, 1 accepted, 2 duplicate.
      prisma.intakeIssue.count({
        where: { workspaceId: ws.id, projectId: { in: projectIds }, deletedAt: null, status: { in: [-2, 0] } },
      }),
      prisma.issue.count({ where: { ...base, state: { group: "completed" }, completedAt: { gte: seteDiasAtras } } }),
      prisma.issue.count({ where: { ...base, createdAt: { gte: seteDiasAtras } } }),
      prisma.issue.groupBy({ by: ["priority"], where: { ...meus, ...abertos }, _count: { id: true } }),
      prisma.issue.groupBy({ by: ["stateId"], where: { ...meus, ...abertos }, _count: { id: true } }),
    ]);

    // States repeat per project; the home shows by NAME, summing.
    const estados = await prisma.state.findMany({
      where: { id: { in: etapas.map((e) => e.stateId!).filter(Boolean) } },
      select: { id: true, name: true, color: true, group: true },
    });
    const porNome = new Map<string, { name: string; color: string; group: string; count: number }>();
    for (const linha of etapas) {
      const estado = estados.find((e) => e.id === linha.stateId);
      if (!estado) continue;
      const atual = porNome.get(estado.name) ?? {
        name: estado.name,
        color: estado.color,
        group: estado.group,
        count: 0,
      };
      atual.count += linha._count.id;
      porNome.set(estado.name, atual);
    }

    return {
      meus_abertos,
      meus_atrasados,
      meus_vencem_hoje,
      abertos_por_mim,
      em_triagem,
      solicitacoes_pendentes,
      concluidos_7d,
      criados_7d,
      por_prioridade: prioridades
        .map((p) => ({ priority: p.priority, count: p._count.id }))
        .toSorted((a, b) => b.count - a.count),
      por_etapa: [...porNome.values()].toSorted((a, b) => b.count - a.count),
      projetos: projectIds.length,
    };
  })

  // ── Home dashboard (W30): everything for the logged-in user, responsible or creator ──────
  .get("/home/serie-de-chamados/", async ({ params: { slug }, user, query }) =>
    painel.findSerie(await readEscopo(slug, user.id), readPeriodoDaSerie(query.periodo))
  )

  .get("/home/tarefas/", async ({ params: { slug }, user }) => painel.findTarefas(await readEscopo(slug, user.id)))

  .get("/home/metricas-do-mes/", async ({ params: { slug }, user }) =>
    painel.findMetricasDoMes(await readEscopo(slug, user.id))
  )

  .get("/home/chamados-por-sistema/", async ({ params: { slug }, user, query }) =>
    painel.findChamadosPorSistema(await readEscopo(slug, user.id), readPeriodoDaSerie(query.periodo))
  )

  .get("/home/perfil/", async ({ params: { slug }, user }) => painel.findPerfil(await readEscopo(slug, user.id)))

  // ── Home widget grid: order, size and on/off per person and workspace ──
  .get("/home-preferences/", async ({ params: { slug }, user }) => widgets.read(await readEscopo(slug, user.id)))

  .put("/home-preferences/", async ({ params: { slug }, user, body }) =>
    widgets.save(await readEscopo(slug, user.id), body)
  )

  .get("/home/atividade/", async ({ params: { slug }, user, query }) =>
    painel.findAtividade(await readEscopo(slug, user.id), query.limit)
  )

  /** My tickets that are already past due — the list the home highlights. */
  .get("/home-overdue/", async ({ params: { slug }, user, query }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);

    const limite = Math.min(Number(query.limit ?? 6) || 6, 20);
    const chamados = await prisma.issue.findMany({
      where: {
        workspaceId: ws.id,
        deletedAt: null,
        isDraft: false,
        assignees: { some: { assigneeId: user.id, deletedAt: null } },
        state: { group: { in: GRUPOS_ABERTOS } },
        targetDate: { lt: new Date() },
      },
      orderBy: { targetDate: "asc" },
      take: limite,
      select: {
        id: true,
        name: true,
        priority: true,
        targetDate: true,
        sequenceId: true,
        project: { select: { id: true, identifier: true, name: true } },
        state: { select: { name: true, color: true, group: true } },
      },
    });

    return chamados.map((c) => ({
      id: c.id,
      name: c.name,
      priority: c.priority,
      target_date: vencimento(c.targetDate),
      sequence_id: c.sequenceId,
      project_id: c.project.id,
      project_identifier: c.project.identifier,
      project_name: c.project.name,
      state_name: c.state?.name ?? null,
      state_color: c.state?.color ?? null,
      state_group: c.state?.group ?? null,
    }));
  });
