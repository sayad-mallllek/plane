/**
 * The URGENT strip at the top: every open urgent ticket in the workspace, with the
 * department it is in (see setor-do-chamado.service). The department tells the
 * service team who currently holds the customer's request.
 */
import { findUrgentesAbertos } from "@modules/urgentes/urgentes.dao";
import { findSetoresDosChamados } from "@modules/urgentes/setor-do-chamado.service";
import { formatNumeroDoChamado } from "@utils/numero-do-chamado";

type Urgente = Awaited<ReturnType<typeof findUrgentesAbertos>>[number];

const serializeUrgente = (urgente: Urgente, setor: string | null) => ({
  id: urgente.id,
  name: urgente.name,
  priority: urgente.priority,
  sequence_id: urgente.sequenceId,
  ticket_number: formatNumeroDoChamado(urgente),
  legacy_ticket_number: urgente.legacyTicketNumber ?? null,
  // No request (opened directly as a ticket): null.
  solicitacao_status: urgente.intakeIssues[0]?.status ?? null,
  state: urgente.state ? { name: urgente.state.name, group: urgente.state.group, color: urgente.state.color } : null,
  project: urgente.project
    ? { id: urgente.project.id, identifier: urgente.project.identifier, name: urgente.project.name }
    : null,
  assignee_ids: urgente.assignees.map((a) => a.assigneeId),
  setor,
  updated_at: urgente.updatedAt?.toISOString(),
});

export async function listUrgentes(workspaceId: string) {
  const urgentes = await findUrgentesAbertos(workspaceId);
  const setores = await findSetoresDosChamados(
    workspaceId,
    urgentes.map((u) => ({ id: u.id, state: u.state, assigneeIds: u.assignees.map((a) => a.assigneeId) }))
  );
  return urgentes.map((urgente) => serializeUrgente(urgente, setores.get(urgente.id) ?? null));
}
