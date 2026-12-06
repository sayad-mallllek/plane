// Notification helpers (D3).

import prisma from "@db";
import { publishRealtime } from "@utils/realtime";

/**
 * Notify all Quality-team members of a project that a new intake was opened.
 * Quality membership = legacy role level 8 OR a workflowRole keyed "qualidade".
 * The actor (creator) is never notified about their own intake.
 */
export async function notifyQualityOfIntake(opts: {
  workspaceId: string;
  projectId: string;
  issueId: string;
  /** `null` when the opening came from the client portal: there is no team actor. */
  actorId: string | null;
  issueName: string;
  /** A stalled (urgent) client changes the title: it is what Quality needs to see first. */
  priority?: string | null;
}): Promise<void> {
  const receivers = (await findQualidadeDoProjeto(opts.projectId)).filter((id) => id !== opts.actorId);
  const urgente = opts.priority === "urgent";

  if (!receivers.length) return;

  avisarSino(opts.workspaceId, receivers);
  await prisma.notification.createMany({
    data: receivers.map((receiverId) => ({
      workspaceId: opts.workspaceId,
      projectId: opts.projectId,
      issueId: opts.issueId,
      receiverId,
      actorId: opts.actorId,
      title: urgente ? "Customer down: new request" : "New request",
      message: opts.issueName,
      entity: "intake",
      entityId: opts.issueId,
      data: { type: "intake_opened", urgente },
      triggered: "intake",
    })),
  });
}

/** The notice for each path that returns the request to triage. */
export const AVISOS_DE_RETORNO_A_TRIAGEM = {
  /** The service said the client was NOT served after completion. */
  nao_atendido: { title: "Not fulfilled: back to triage", type: "intake_not_fulfilled" },
  /** The client did not accept the refusal and the service reopened it. */
  reaberta: { title: "Request reopened: back to triage", type: "intake_reopened" },
} as const;

export type RetornoATriagem = keyof typeof AVISOS_DE_RETORNO_A_TRIAGEM;

/**
 * The request went back to triage (not fulfilled or reopened): the project's
 * Quality needs to see the reason.
 */
export async function notifyQualidadeDoRetorno(opts: {
  workspaceId: string;
  projectId: string;
  issueId: string;
  actorId: string;
  issueName: string;
  motivo: string;
  retorno: RetornoATriagem;
}): Promise<void> {
  const aviso = AVISOS_DE_RETORNO_A_TRIAGEM[opts.retorno];
  const receivers = (await findQualidadeDoProjeto(opts.projectId)).filter((id) => id !== opts.actorId);
  if (!receivers.length) return;
  avisarSino(opts.workspaceId, receivers);
  await prisma.notification.createMany({
    data: receivers.map((receiverId) => ({
      workspaceId: opts.workspaceId,
      projectId: opts.projectId,
      issueId: opts.issueId,
      receiverId,
      actorId: opts.actorId,
      title: aviso.title,
      message: `${opts.issueName}: ${opts.motivo}`.slice(0, 200),
      entity: "intake",
      entityId: opts.issueId,
      data: { type: aviso.type },
      triggered: "intake",
    })),
  });
}

/**
 * A request born with Service (portal, ombudsman): whoever belongs to the
 * Service department in the project is told. Quality is only notified when
 * Service forwards it to triage.
 */
export async function notifyAtendimentoDeNovaSolicitacao(opts: {
  workspaceId: string;
  projectId: string;
  issueId: string;
  actorId: string | null;
  issueName: string;
}): Promise<void> {
  const receivers = (await findSetorDoProjeto(opts.projectId, "atendimento")).filter((id) => id !== opts.actorId);
  if (!receivers.length) return;
  avisarSino(opts.workspaceId, receivers);
  await prisma.notification.createMany({
    data: receivers.map((receiverId) => ({
      workspaceId: opts.workspaceId,
      projectId: opts.projectId,
      issueId: opts.issueId,
      receiverId,
      actorId: opts.actorId,
      title: "New request in service",
      message: opts.issueName,
      entity: "intake",
      entityId: opts.issueId,
      data: { type: "intake_in_service" },
      triggered: "intake",
    })),
  });
}

/** The request was assigned to an agent (ombudsman): only they are notified. */
export async function notifyAtendenteDaSolicitacao(opts: {
  workspaceId: string;
  projectId: string;
  issueId: string;
  actorId: string;
  receiverId: string;
  issueName: string;
}): Promise<void> {
  if (opts.receiverId === opts.actorId) return;
  await prisma.notification.create({
    data: {
      workspaceId: opts.workspaceId,
      projectId: opts.projectId,
      issueId: opts.issueId,
      receiverId: opts.receiverId,
      actorId: opts.actorId,
      title: "New request in service",
      message: opts.issueName,
      entity: "intake",
      entityId: opts.issueId,
      data: { type: "intake_in_service" },
      triggered: "intake",
    },
  });
  avisarSino(opts.workspaceId, [opts.receiverId]);
}

/** Who belongs to a department in the project, by role key (permissao-estrutural: chooses WHO is notified). */
async function findSetorDoProjeto(projectId: string, chave: string): Promise<string[]> {
  const members = await prisma.projectMember.findMany({
    where: { projectId, isActive: true, deletedAt: null, workflowRole: { key: chave } },
    select: { memberId: true },
  });
  return members.map((m) => m.memberId);
}

/** Who belongs to the Quality department in the project: legacy level 8 or role with key "qualidade". */
async function findQualidadeDoProjeto(projectId: string): Promise<string[]> {
  const members = await prisma.projectMember.findMany({
    where: { projectId, isActive: true, deletedAt: null },
    include: { workflowRole: { select: { key: true, level: true } } },
  });
  return (
    members
      // permissao-estrutural: chooses WHO is notified (the Quality department), not who can act.
      .filter((m) => m.workflowRole?.key === "qualidade" || m.workflowRole?.level === 8 || m.role === 8)
      .map((m) => m.memberId)
  );
}

/**
 * Notifies whoever works on the ticket that the CLIENT touched it via the portal:
 * replied, reopened or closed.
 *
 * Goes to the active assignees. A ticket without an assignee (still in triage,
 * for example) notifies the project's Quality, who handles intake: the
 * client's message must not fall into the void.
 */
export async function notifyInteracaoDoCliente(opts: {
  workspaceId: string;
  projectId: string;
  issueId: string;
  title: string;
  message: string;
  tipo: string;
}): Promise<void> {
  const responsaveis = await prisma.issueAssignee.findMany({
    where: { issueId: opts.issueId, deletedAt: null, assignee: { isActive: true, deletedAt: null } },
    select: { assigneeId: true },
  });
  const receivers = responsaveis.length
    ? [...new Set(responsaveis.map((r) => r.assigneeId))]
    : await findQualidadeDoProjeto(opts.projectId);
  if (!receivers.length) return;

  await prisma.notification.createMany({
    data: receivers.map((receiverId) => ({
      workspaceId: opts.workspaceId,
      projectId: opts.projectId,
      issueId: opts.issueId,
      receiverId,
      actorId: null,
      title: opts.title,
      message: opts.message.slice(0, 200),
      entity: "issue",
      entityId: opts.issueId,
      data: { type: "portal_cliente", tipo: opts.tipo },
      triggered: "comment",
    })),
  });
  avisarSino(opts.workspaceId, receivers);
}

/**
 * Notifies whoever needs to act when the ticket changes stage.
 *
 * The board only tells the story to whoever is looking: IT sent it to
 * "Em Teste" and Quality was not told; Quality sent it back with a bug and the
 * developer found out by chance.
 *
 * Who is notified:
 *
 *   1. the ticket's ASSIGNEES — whoever has it needs to know it moved;
 *   2. if no assignee is in the department that works on the destination stage, the
 *      whole department, so the ticket does not sit waiting for someone to notice.
 *
 * The department that owns a stage is not hardcoded here: it is read from the transitions
 * configured in Roles — the owner is whoever has permission to LEAVE that stage.
 * Only Quality leaves "Em Teste"; only IT leaves "Em Desenvolvimento". So
 * changing the rules in the UI changes the recipient too, without touching code.
 */
export async function notifyStateChange(opts: {
  workspaceId: string;
  projectId: string;
  issueId: string;
  actorId: string;
  issueName: string;
  fromState: string;
  toState: string;
}): Promise<void> {
  if (opts.fromState === opts.toState) return;

  const donos = await prisma.roleStateTransition.findMany({
    where: { workspaceId: opts.workspaceId, allowed: true, fromStateName: opts.toState },
    select: { roleId: true },
  });
  const idsDosDonos = new Set(donos.map((d) => d.roleId));

  const membros = await prisma.projectMember.findMany({
    where: { projectId: opts.projectId, isActive: true, deletedAt: null },
    select: { memberId: true, workflowRoleId: true },
  });
  const doSetorDaEtapa = new Set(
    membros.filter((m) => m.workflowRoleId && idsDosDonos.has(m.workflowRoleId)).map((m) => m.memberId)
  );

  const responsaveis = (
    await prisma.issueAssignee.findMany({
      where: { issueId: opts.issueId, deletedAt: null },
      select: { assigneeId: true },
    })
  ).map((a) => a.assigneeId);

  const destinatarios = new Set(responsaveis);
  const algumResponsavelDoSetor = responsaveis.some((id) => doSetorDaEtapa.has(id));
  if (!algumResponsavelDoSetor) for (const id of doSetorDaEtapa) destinatarios.add(id);
  destinatarios.delete(opts.actorId);
  if (!destinatarios.size) return;

  // A deactivated account gets no notice. The migration left external contacts as
  // assignees of old tickets: without this filter, people who do not even log into the
  // system piled up notifications for other people's work.
  const ativos = await prisma.user.findMany({
    where: { id: { in: [...destinatarios] }, isActive: true, deletedAt: null },
    select: { id: true },
  });
  if (!ativos.length) return;

  avisarSino(
    opts.workspaceId,
    ativos.map((a) => a.id)
  );
  await prisma.notification.createMany({
    data: ativos.map(({ id: receiverId }) => ({
      workspaceId: opts.workspaceId,
      projectId: opts.projectId,
      issueId: opts.issueId,
      receiverId,
      actorId: opts.actorId,
      title: `${opts.fromState} → ${opts.toState}`,
      message: opts.issueName,
      entity: "issue",
      entityId: opts.issueId,
      data: { type: "state_changed", from: opts.fromState, to: opts.toState },
      triggered: "state",
    })),
  });
}

/**
 * Notifies whoever opened the request that it was refused, with the reason: it is what the
 * service passes on to the client.
 */
export async function notifyRecusaDaSolicitacao(opts: {
  workspaceId: string;
  projectId: string;
  issueId: string;
  actorId: string;
  receiverId: string;
  issueName: string;
  motivo: string;
}): Promise<void> {
  await prisma.notification.create({
    data: {
      workspaceId: opts.workspaceId,
      projectId: opts.projectId,
      issueId: opts.issueId,
      receiverId: opts.receiverId,
      actorId: opts.actorId,
      title: "Request refused",
      message: `${opts.issueName}: ${opts.motivo}`.slice(0, 200),
      entity: "intake",
      entityId: opts.issueId,
      data: { type: "intake_declined" },
      triggered: "intake",
    },
  });
  avisarSino(opts.workspaceId, [opts.receiverId]);
}

/**
 * Notifies, in the bell, every active workspace member that a post went out on the message board.
 *
 * The bell was born for tickets and requests: the message board notification goes with
 * `entity: "mural"` and the post id in `entityId`, with no project or ticket. The
 * screen opens the post from there. Whoever published is not notified of their own post.
 */
export async function notifyMuralPublished(opts: {
  workspaceId: string;
  recadoId: string;
  actorId: string;
  title: string;
}): Promise<void> {
  const membros = await prisma.workspaceMember.findMany({
    where: {
      workspaceId: opts.workspaceId,
      isActive: true,
      deletedAt: null,
      memberId: { not: opts.actorId },
      member: { isActive: true, deletedAt: null, isBotUser: false },
    },
    select: { memberId: true },
  });
  const receivers = membros.map((m) => m.memberId);
  if (!receivers.length) return;

  await prisma.notification.createMany({
    data: receivers.map((receiverId) => ({
      workspaceId: opts.workspaceId,
      receiverId,
      actorId: opts.actorId,
      title: "New message board post",
      message: opts.title,
      entity: "mural",
      entityId: opts.recadoId,
      data: { type: "mural_published" },
      triggered: "mural",
    })),
  });
  avisarSino(opts.workspaceId, receivers);
}

/**
 * Lights up the bell right away.
 *
 * Saving the notification was not enough: the screen only showed it on the next
 * reload, and the whole service seemed to notify nothing. The
 * bus is per workspace, so the `receiver` goes in the event and each
 * browser ignores what is not its own.
 */
function avisarSino(workspaceId: string, receivers: string[]): void {
  for (const receiver of receivers) {
    publishRealtime(workspaceId, { entity: "notification", action: "create", receiver });
  }
}
