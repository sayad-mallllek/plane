/**
 * The request as triage reads it: the GET by id and the system listing both come
 * from here. The request and the ticket are the same record, so the assignees
 * and labels are the ticket's: without them the screen opened the request empty
 * while the ticket was already assigned (11/23/2026).
 */
import type { Prisma } from "@prisma/client";
import { formatNumeroDoChamado } from "@utils/numero-do-chamado";
import { isDevolvido } from "@modules/solicitacao/devolucao-a-triagem.rules";

export const INCLUDE_DO_CHAMADO_DA_SOLICITACAO = {
  state: { select: { id: true, group: true } },
  entity: { select: { id: true, name: true } },
  assignees: { where: { deletedAt: null }, select: { assigneeId: true } },
  labels: { where: { deletedAt: null }, select: { labelId: true } },
} satisfies Prisma.IssueInclude;

/** Returned to Quality comes first; then the newest. */
export const ORDEM_DA_TRIAGEM = [
  { issue: { devolvidoEm: { sort: "desc", nulls: "last" } } },
  { createdAt: "desc" },
] satisfies Prisma.IntakeIssueOrderByWithRelationInput[];

export type ChamadoDaSolicitacao = Prisma.IssueGetPayload<{ include: typeof INCLUDE_DO_CHAMADO_DA_SOLICITACAO }>;

type IntakeDaSolicitacao = {
  snoozeTill: Date | null;
  duplicateOf: string | null;
  source: string | null;
} | null;

const serializeChamado = (issue: ChamadoDaSolicitacao) => ({
  id: issue.id,
  name: issue.name,
  state_id: issue.stateId,
  priority: issue.priority,
  project_id: issue.projectId,
  workspace_id: issue.workspaceId,
  sequence_id: issue.sequenceId,
  ticket_number: formatNumeroDoChamado(issue),
  description_html: issue.descriptionHtml ?? "<p></p>",
  // Triage shows (and corrects) which entity the request belongs to.
  entity_id: issue.entityId,
  entity: issue.entity ? { id: issue.entity.id, name: issue.entity.name } : null,
  assignee_ids: issue.assignees.map((a) => a.assigneeId),
  label_ids: issue.labels.map((l) => l.labelId),
  is_devolvido: isDevolvido({ devolvidoEm: issue.devolvidoEm, grupoDaEtapa: issue.state?.group }),
  created_at: issue.createdAt?.toISOString(),
  updated_at: issue.updatedAt?.toISOString(),
});

/** The request in the UI's `TInboxIssue` format; `status` is decided by the caller. */
export const serializeSolicitacao = (issue: ChamadoDaSolicitacao, intake: IntakeDaSolicitacao, status: number) => ({
  id: issue.id,
  status,
  snoozed_till: intake?.snoozeTill ?? null,
  duplicate_to: intake?.duplicateOf ?? undefined,
  source: intake?.source ?? "IN_APP",
  created_by: issue.createdById,
  issue: serializeChamado(issue),
});
