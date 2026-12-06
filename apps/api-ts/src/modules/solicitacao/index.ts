/**
 * `GET /workspaces/:slug/sistemas-para-solicitacao/`
 *
 * The systems for which whoever has `intake.create` can open a request:
 * ALL of the workspace's, with no filter by link. Service opens requests for
 * any system (triage belongs to whoever receives the request), and most
 * Service people do not take part in any system, so the listing from
 * `GET /projects/` (which filters by link) would leave the modal empty.
 *
 * Returns only id, name and identifier: it is a selector list.
 *
 * `POST /workspaces/:slug/projects/:project_id/inbox-issues/:issue_id/nao-atendido/`
 *
 * Service says the customer was NOT served after Quality
 * completed: requires the reason (`motivo_html` from the editor, or plain-text `motivo`)
 * and sends the ticket back to triage. Rules in ./atendimento-da-solicitacao.rules,
 * effects in ./retorno-a-triagem.service.
 *
 * `POST /workspaces/:slug/projects/:project_id/inbox-issues/:issue_id/reabrir/`
 *
 * A REFUSED request goes back to triage because the customer did not accept the
 * refusal: same cut of who can, and same mandatory reason as Not served.
 * Rules in ./reabertura-da-solicitacao.rules.
 *
 * `POST .../inbox-issues/:issue_id/encaminhar/` e `.../encerrar-no-atendimento/`
 *
 * A request in service (status -3, portal and ombudsman): forwarding
 * takes it to Quality triage; closing requires `resposta_html`, which goes
 * to whoever asked. Rules in ./no-atendimento.rules.
 *
 * `GET /workspaces/:slug/atendentes/`
 *
 * Who can receive a request (action `intake.create`, Service): it is the
 * list for the ombudsman's agent selector, by the same rule the server
 * checks on create.
 *
 * `GET /workspaces/:slug/global-intake-issues/resumo/` and
 * `POST /workspaces/:slug/global-intake-issues/:issue_id/visto/`
 *
 * The number next to the Request/Triage menu item (resolved ones that whoever
 * opened has not seen yet) and the seen mark of whoever opened, which returns the new number so
 * the menu updates right away. Rules in ./visto-da-solicitacao.service.
 */

import { Elysia } from "elysia";
import prisma from "@db";
import { authPlugin } from "@middleware/auth";
import { markVistoPeloSolicitante, readResumoDaTriagem } from "@modules/solicitacao/visto-da-solicitacao.service";
import { getProjectOrFail, getWorkspaceOrFail, requireWorkspaceMember } from "@utils/workspace";
import { EProjectAction, requireWorkspaceAction, resolveMemberRole, roleCan } from "@utils/permission-checks";
import {
  MENSAGEM_NAO_CONCLUIDO,
  MENSAGEM_SEM_PERMISSAO,
  isAguardandoConfirmacao,
  isQuemConfirmaAtendimento,
  readMotivoDoNaoAtendido,
} from "@modules/solicitacao/atendimento-da-solicitacao.rules";
import { saveRetornoATriagem } from "@modules/solicitacao/retorno-a-triagem.service";
import {
  MENSAGEM_NAO_RECUSADA,
  MENSAGEM_SEM_PERMISSAO as SEM_PERMISSAO_PARA_REABRIR,
  isRecusada,
  readMotivoDaReabertura,
} from "@modules/solicitacao/reabertura-da-solicitacao.rules";
import {
  MENSAGEM_FORA_DO_ATENDIMENTO,
  MENSAGEM_SEM_PERMISSAO as SEM_PERMISSAO_NO_ATENDIMENTO,
  STATUS_NO_ATENDIMENTO,
  isQuemDecideNoAtendimento,
  readRespostaDoEncerramento,
} from "@modules/solicitacao/no-atendimento.rules";
import { closeNoAtendimento, sendParaATriagem } from "@modules/solicitacao/no-atendimento.service";

type DecisaoNoAtendimento =
  | { erro: { status: number; detail: string } }
  | { decisao: { workspaceId: string; projectId: string; issueId: string; autor: { id: string } } };

/** The request that is in service, already checking who decides; `erro` says what the route responds. */
const findDecisaoNoAtendimento = async (
  { slug, project_id, issue_id }: { slug: string; project_id: string; issue_id: string },
  user: { id: string }
): Promise<DecisaoNoAtendimento> => {
  const ws = await getWorkspaceOrFail(slug);
  const { member } = await getProjectOrFail(ws.id, project_id, user.id);
  const solicitacao = await prisma.intakeIssue.findFirst({
    where: { issueId: issue_id, projectId: project_id, deletedAt: null },
    select: { status: true },
  });
  if (!solicitacao) return { erro: { status: 404, detail: "Request not found." } };
  if (!isQuemDecideNoAtendimento(await resolveMemberRole(ws.id, member as any)))
    return { erro: { status: 403, detail: SEM_PERMISSAO_NO_ATENDIMENTO } };
  if (solicitacao.status !== STATUS_NO_ATENDIMENTO)
    return { erro: { status: 400, detail: MENSAGEM_FORA_DO_ATENDIMENTO } };
  return { decisao: { workspaceId: ws.id, projectId: project_id, issueId: issue_id, autor: user } };
};

type SolicitacaoDeQuemConfirma =
  | { erro: { status: number; detail: string } }
  | {
      solicitacao: { status: number; grupoDaEtapa: string | null };
      retorno: { workspaceId: string; projectId: string; issueId: string };
    };

/**
 * The request, already checking who says whether it was served (whoever opened it,
 * Service or whoever triages): the same cut as Not served and Reopen.
 */
const findSolicitacaoDeQuemConfirma = async (
  { slug, project_id, issue_id }: { slug: string; project_id: string; issue_id: string },
  user: { id: string },
  semPermissao: string
): Promise<SolicitacaoDeQuemConfirma> => {
  const ws = await getWorkspaceOrFail(slug);
  const { member } = await getProjectOrFail(ws.id, project_id, user.id);
  const solicitacao = await prisma.intakeIssue.findFirst({
    where: { issueId: issue_id, projectId: project_id, deletedAt: null },
    select: {
      status: true,
      createdById: true,
      issue: { select: { createdById: true, state: { select: { group: true } } } },
    },
  });
  if (!solicitacao) return { erro: { status: 404, detail: "Request not found." } };
  const quemAbriu = solicitacao.createdById ?? solicitacao.issue?.createdById ?? null;
  const role = await resolveMemberRole(ws.id, member as any);
  if (!isQuemConfirmaAtendimento({ isQuemAbriu: quemAbriu === user.id, role }))
    return { erro: { status: 403, detail: semPermissao } };
  return {
    solicitacao: { status: solicitacao.status, grupoDaEtapa: solicitacao.issue?.state?.group ?? null },
    retorno: { workspaceId: ws.id, projectId: project_id, issueId: issue_id },
  };
};

export const solicitacaoModule = new Elysia({ prefix: "/workspaces/:slug" })
  .use(authPlugin)
  .get("/sistemas-para-solicitacao/", async ({ params: { slug }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceAction(ws.id, user.id, EProjectAction.INTAKE_CREATE);
    return prisma.project.findMany({
      where: { workspaceId: ws.id, deletedAt: null, archivedAt: null },
      select: { id: true, name: true, identifier: true },
      orderBy: { name: "asc" },
    });
  })
  .get("/global-intake-issues/resumo/", async ({ params: { slug }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    return readResumoDaTriagem(ws.id, user.id);
  })
  .post("/projects/:project_id/inbox-issues/:issue_id/nao-atendido/", async ({ params, body, user, set }) => {
    const achado = await findSolicitacaoDeQuemConfirma(params, user, MENSAGEM_SEM_PERMISSAO);
    if ("erro" in achado) {
      set.status = achado.erro.status;
      return { detail: achado.erro.detail };
    }
    if (!isAguardandoConfirmacao(achado.solicitacao)) {
      set.status = 400;
      return { detail: MENSAGEM_NAO_CONCLUIDO };
    }
    const motivo = readMotivoDoNaoAtendido((body ?? {}) as { motivo?: unknown; motivo_html?: unknown });
    await saveRetornoATriagem({ ...achado.retorno, actorId: user.id, motivo, retorno: "nao_atendido" });
    return { id: params.issue_id, status: -2 };
  })
  .post("/projects/:project_id/inbox-issues/:issue_id/reabrir/", async ({ params, body, user, set }) => {
    const achado = await findSolicitacaoDeQuemConfirma(params, user, SEM_PERMISSAO_PARA_REABRIR);
    if ("erro" in achado) {
      set.status = achado.erro.status;
      return { detail: achado.erro.detail };
    }
    if (!isRecusada(achado.solicitacao.status)) {
      set.status = 400;
      return { detail: MENSAGEM_NAO_RECUSADA };
    }
    const motivo = readMotivoDaReabertura((body ?? {}) as { motivo?: unknown; motivo_html?: unknown });
    await saveRetornoATriagem({ ...achado.retorno, actorId: user.id, motivo, retorno: "reaberta" });
    return { id: params.issue_id, status: -2 };
  })
  .get("/atendentes/", async ({ params: { slug }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    const membros = await prisma.workspaceMember.findMany({
      where: { workspaceId: ws.id, isActive: true, deletedAt: null },
      include: { member: { select: { id: true, displayName: true, firstName: true, lastName: true } } },
    });
    const papeis = await Promise.all(membros.map((m) => resolveMemberRole(ws.id, m as any)));
    return membros
      .filter((_, i) => roleCan(papeis[i], EProjectAction.INTAKE_CREATE))
      .map((m) => ({
        id: m.member.id,
        display_name: m.member.displayName || `${m.member.firstName} ${m.member.lastName}`.trim(),
      }))
      .toSorted((a, b) => a.display_name.localeCompare(b.display_name, "pt-BR"));
  })
  .post("/projects/:project_id/inbox-issues/:issue_id/encaminhar/", async ({ params, user, set }) => {
    const achado = await findDecisaoNoAtendimento(params, user);
    if ("erro" in achado) {
      set.status = achado.erro.status;
      return { detail: achado.erro.detail };
    }
    await sendParaATriagem(achado.decisao);
    return { id: params.issue_id, status: -2 };
  })
  .post(
    "/projects/:project_id/inbox-issues/:issue_id/encerrar-no-atendimento/",
    async ({ params, body, user, set, headers }) => {
      const achado = await findDecisaoNoAtendimento(params, user);
      if ("erro" in achado) {
        set.status = achado.erro.status;
        return { detail: achado.erro.detail };
      }
      const resposta = readRespostaDoEncerramento((body ?? {}) as { resposta_html?: unknown });
      await closeNoAtendimento({ ...achado.decisao, autor: user as any, resposta, headers });
      return { id: params.issue_id, status: 3 };
    }
  )
  .post("/global-intake-issues/:issue_id/visto/", async ({ params: { slug, issue_id }, user }) => {
    const ws = await getWorkspaceOrFail(slug);
    await requireWorkspaceMember(ws.id, user.id);
    return markVistoPeloSolicitante(ws.id, issue_id, user.id);
  });
