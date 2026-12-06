/**
 * The triage inbox of a project and the state in which a request is born.
 *
 * Single source: both functions lived inside the project module and became
 * necessary in the client portal too, which opens a request through the same
 * path. Two copies would diverge the day the triage state changed
 * name, and the client request would land in a different state from the team's.
 */

import prisma from "@db";
import { recordActivities } from "@utils/activity";
import { AUDIT_ACTIONS, AUDIT_ENTITIES, recordAudit } from "@utils/audit";
import { markChamadoNaoLido } from "@utils/chamado-nao-lido";
import type { FieldErrorItem } from "@utils/field-error";
import { notifyAtendenteDaSolicitacao, notifyQualityOfIntake } from "@utils/notifications";
import { inicioDeHoje } from "@utils/prazo";
import { publishRealtime } from "@utils/realtime";
import { nextSequenceId } from "@utils/sequence";

/**
 * The project triage state, created on the spot if it does not exist: a request
 * without a state would show up outside any board column.
 *
 * The lookup is by the `isTriage` mark and only then by group — an old project has the
 * right state without the mark, and then the mark is written at once.
 */
export async function findTriageState(projectId: string) {
  const byFlag = await prisma.state.findFirst({ where: { projectId, isTriage: true, deletedAt: null } });
  if (byFlag) return byFlag;

  const byGroup = await prisma.state.findFirst({ where: { projectId, group: "triage", deletedAt: null } });
  if (byGroup) {
    await prisma.state.update({ where: { id: byGroup.id }, data: { isTriage: true } });
    return byGroup;
  }

  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: { workspaceId: true },
  });
  if (!project) return null;
  return prisma.state.create({
    data: {
      projectId,
      workspaceId: project.workspaceId,
      name: "Triagem",
      color: "#6366f1",
      group: "triage",
      sequence: 5000,
      isTriage: true,
      slug: "triagem",
    },
  });
}

/** The only active triage inbox of the project. */
export async function findOrCreateIntake(projectId: string, workspaceId: string) {
  const existing = await prisma.intake.findFirst({ where: { projectId, deletedAt: null, isActive: true } });
  if (existing) return existing;
  return prisma.intake.create({ data: { projectId, workspaceId } });
}

const isModuloDoSistema = async (moduleId: string, projectId: string) =>
  Boolean(await prisma.module.findFirst({ where: { id: moduleId, projectId, deletedAt: null }, select: { id: true } }));

const isEntidadeDoEspaco = async (entityId: string, workspaceId: string) =>
  Boolean(
    await prisma.entity.findFirst({ where: { id: entityId, workspaceId, deletedAt: null }, select: { id: true } })
  );

/** The system exists in this workspace; otherwise, 404. Does not require a link for whoever opens it. */
export async function requireSistemaDoEspaco(projectId: string, workspaceId: string): Promise<void> {
  const sistema = await prisma.project.findFirst({
    where: { id: projectId, workspaceId, deletedAt: null },
    select: { id: true },
  });
  if (!sistema) throw { status: 404, message: "System not found." };
}

type ReferenciasDaSolicitacao = {
  projectId: string;
  workspaceId: string;
  moduleId?: string | null;
  entityId?: string | null;
};

/**
 * The request fields that point to another record: the module must belong
 * to the chosen system and the entity to the workspace. Applies to opening via the
 * chat conversation and to the standalone one; each refusal goes back to its field.
 */
export async function findErrosDaSolicitacao({
  projectId,
  workspaceId,
  moduleId,
  entityId,
}: ReferenciasDaSolicitacao): Promise<FieldErrorItem[]> {
  const [isModuloValido, isEntidadeValida] = await Promise.all([
    !moduleId || isModuloDoSistema(moduleId, projectId),
    !entityId || isEntidadeDoEspaco(entityId, workspaceId),
  ]);
  return [
    ...(isModuloValido ? [] : [{ path: "module_id", message: "The module does not belong to the chosen system." }]),
    ...(isEntidadeValida ? [] : [{ path: "entity_id", message: "The entity was not found in this workspace." }]),
  ];
}

/** No text and no image: `<p></p>`, `<p><br></p>`, `&nbsp;` and whitespace describe nothing. */
export const isDescricaoVazia = (html: string | null | undefined): boolean =>
  !/<(img|image-component)\b/i.test(html ?? "") &&
  !(html ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .trim();

type CamposDaAbertura = {
  entityId?: string | null;
  descriptionHtml?: string | null;
  /** For a chat conversation the description is the transcript; only the standalone one requires the text. */
  exigeDescricao: boolean;
};

/**
 * What opening must not leave blank (new intranet tests,
 * 16/11/2026: it saved without an entity and without the client problem). Each missing item
 * goes back to its field.
 */
export const findCamposQueFaltamNaSolicitacao = ({
  entityId,
  descriptionHtml,
  exigeDescricao,
}: CamposDaAbertura): FieldErrorItem[] => [
  ...(entityId ? [] : [{ path: "entity_id", message: "Enter the entity." }]),
  ...(exigeDescricao && isDescricaoVazia(descriptionHtml)
    ? [{ path: "description_html", message: "Describe the client problem." }]
    : []),
];

/**
 * The ticket start is the day the request was opened (client
 * request, 23/10/2026): the due date counts from opening by Support, not from
 * acceptance in triage, which does not touch this field. Plain date, like every
 * `start_date` (start of day in the office time zone, see @utils/prazo).
 */
export const buildInicioDaSolicitacao = (abertaEm: Date = new Date()): Date => inicioDeHoje(0, abertaEm);

export type NovaSolicitacaoDoTime = {
  workspaceId: string;
  projectId: string;
  user: { id: string; email?: string | null };
  name: string;
  priority?: string;
  descriptionHtml?: string;
  entityId?: string | null;
  /** System module, already checked by `findErrosDaSolicitacao`. */
  moduleId?: string | null;
  assigneeIds?: string[];
  /** Where the ticket came from, when it was not typed on screen (e.g. "chat" + conversation id). */
  externalSource?: string;
  externalId?: string;
  headers?: Record<string, string | undefined>;
  auditMetadata?: Record<string, unknown>;
  /**
   * Born with Support (status -3), assigned to this agent, and only they are
   * notified; Quality finds out when they forward it. Without this, it is born in
   * triage and notifies Quality.
   */
  atendenteId?: string;
};

type EntradaDaSolicitacao = {
  status: number;
  responsaveis: (dados: NovaSolicitacaoDoTime) => string[];
  avisar: (dados: NovaSolicitacaoDoTime, issue: { id: string; name: string; priority: string | null }) => Promise<void>;
};

/** Where the request is born: in Quality triage or with an agent. */
const ENTRADAS_DA_SOLICITACAO: Record<"triagem" | "atendimento", EntradaDaSolicitacao> = {
  triagem: {
    status: -2,
    // Whoever opened it is assigned (plus the listed assignees), as in ticket creation.
    responsaveis: (dados) => [dados.user.id, ...(dados.assigneeIds ?? [])],
    avisar: (dados, issue) =>
      notifyQualityOfIntake({
        workspaceId: dados.workspaceId,
        projectId: dados.projectId,
        issueId: issue.id,
        actorId: dados.user.id,
        issueName: issue.name,
        priority: issue.priority,
      }),
  },
  atendimento: {
    status: -3,
    responsaveis: (dados) => [dados.atendenteId as string],
    avisar: (dados, issue) =>
      notifyAtendenteDaSolicitacao({
        workspaceId: dados.workspaceId,
        projectId: dados.projectId,
        issueId: issue.id,
        actorId: dados.user.id,
        receiverId: dados.atendenteId as string,
        issueName: issue.name,
      }),
  },
};

/**
 * Opens the request in triage on behalf of someone on the team. Single source of
 * `POST /inbox-issues/` and of opening from the chat: both are born the same
 * (triage, sequence, opener assigned, notice to Quality, realtime and
 * LGPD trail). The client portal has its own path because there is no Plane user
 * behind it (see modules/portal/solicitacoes.ts).
 */
export async function createSolicitacao(dados: NovaSolicitacaoDoTime) {
  const { workspaceId, projectId, user } = dados;
  const entrada = ENTRADAS_DA_SOLICITACAO[dados.atendenteId ? "atendimento" : "triagem"];
  const triageState = await findTriageState(projectId);
  const issue = await prisma.issue.create({
    data: {
      projectId,
      workspaceId,
      sequenceId: await nextSequenceId(prisma, projectId),
      name: dados.name,
      stateId: triageState?.id ?? null,
      priority: dados.priority ?? "none",
      startDate: buildInicioDaSolicitacao(),
      isDraft: false,
      createdById: user.id,
      ...(dados.descriptionHtml !== undefined
        ? { descriptionHtml: dados.descriptionHtml, descriptionStripped: dados.descriptionHtml.replace(/<[^>]+>/g, "") }
        : {}),
      ...(dados.entityId ? { entityId: dados.entityId } : {}),
      ...(dados.externalSource ? { externalSource: dados.externalSource, externalId: dados.externalId ?? null } : {}),
    },
  });
  // The request is the ticket: born with the same "created" as the ticket opened on the board.
  await recordActivities({ issueId: issue.id, workspaceId, projectId, actorId: user.id }, [
    { verb: "created", field: "issue", comment: "created the work item" },
  ]);
  if (dados.moduleId)
    await prisma.moduleIssue.create({ data: { moduleId: dados.moduleId, issueId: issue.id, projectId, workspaceId } });
  const intake = await findOrCreateIntake(projectId, workspaceId);
  await prisma.intakeIssue.create({
    // `createdById` is whoever waits for the answer when the ticket is
    // completed (see modules/portal/resposta). Without it the queue does not know the name
    // of the requester, nor whom to ring the bell for.
    data: {
      intakeId: intake.id,
      issueId: issue.id,
      workspaceId,
      projectId,
      status: entrada.status,
      source: "in-app",
      createdById: user.id,
    },
  });
  const assigneeSet = new Set<string>(entrada.responsaveis(dados));
  await prisma.issueAssignee.createMany({
    data: Array.from(assigneeSet).map((uid) => ({ issueId: issue.id, assigneeId: uid, workspaceId, projectId })),
    skipDuplicates: true,
  });
  await markChamadoNaoLido({ issueId: issue.id, actorId: user.id });
  await entrada.avisar(dados, issue);
  publishRealtime(workspaceId, {
    entity: "intake",
    action: "create",
    project_id: projectId,
    id: issue.id,
    issue_id: issue.id,
    actor: user.id,
  });
  publishRealtime(workspaceId, {
    entity: "issue",
    action: "create",
    project_id: projectId,
    id: issue.id,
    actor: user.id,
  });
  // LGPD: opening of a request (ticket request) by the client.
  recordAudit({
    workspaceId,
    entity: AUDIT_ENTITIES.INTAKE,
    entityId: issue.id,
    action: AUDIT_ACTIONS.CREATE,
    actor: user,
    headers: dados.headers,
    metadata: { project_id: projectId, name: issue.name, ...dados.auditMetadata },
  });
  return issue;
}
