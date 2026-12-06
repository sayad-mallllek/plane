/**
 * The conversation as each viewer may see it.
 *
 * `serializeSession` is the full form, from the database to the API JSON. What changes
 * from viewer to viewer comes out of here as a separate function, so the route
 * picks explicitly — and so it fits in a test without starting the server.
 */

import { readAlertaPausadoAte } from "@/atendente/alerta";
import { parseClientInfo } from "@/atendente/client-info";
import { isAbandonado, rotuloDoAbandono } from "@/ciclo-de-vida/abandono";

/** Nothing here reads the database: the input is the already loaded Prisma record. */
export function serializeSession(s: any, agora: Date = new Date()) {
  return {
    id: s.id,
    protocol: s.protocol,
    channel: s.channel,
    workspace_id: s.workspaceId,
    contact_id: s.contactId ?? null,
    // Contact (client record) already linked to this conversation.
    entity_contact_id: s.entityContactId ?? null,
    client_name: s.clientName ?? s.contact?.name ?? null,
    contact_email: s.contact?.email ?? null,
    contact_entity_id: s.contact?.entityId ?? null,
    client_phone: s.clientPhone ?? null,
    client_email: s.clientEmail ?? null,
    status: s.status,
    queue_id: s.queueId ?? null,
    assigned_attendant_id: s.assignedAttendantId ?? null,
    project_id: s.projectId ?? null,
    project_identifier: s.projectIdentifier ?? null,
    project_name: s.projectName ?? null,
    last_client_message_at: s.lastClientMessageAt ?? null,
    last_attendant_message_at: s.lastAttendantMessageAt ?? null,
    client_last_read_at: s.clientLastReadAt ?? null,
    rating_score: s.ratingScore ?? null,
    rating_comment: s.ratingComment ?? null,
    rating_state: s.ratingState ?? null,
    created_at: s.createdAt,
    closed_at: s.closedAt ?? null,
    // Lifecycle (src/ciclo-de-vida/): closing classification, abandonment,
    // pause and the ticket opened from the conversation.
    entity_id: s.entityId ?? null,
    close_reason: s.closeReason ?? null,
    close_module_id: s.closeModuleId ?? null,
    close_module_name: s.closeModuleName ?? null,
    close_note: s.closeNote ?? null,
    end_kind: s.endKind ?? null,
    abandon_type: s.abandonType ?? null,
    abandon_label: isAbandonado(s) ? rotuloDoAbandono(s.abandonType) : null,
    paused_at: s.pausedAt ?? null,
    issue_id: s.issueId ?? null,
    issue_project_id: s.issueProjectId ?? null,
    issue_label: s.issueLabel ?? null,
    // Agent tools (src/atendente/): paused alert and the client technical data.
    sla_alert_paused_until: readAlertaPausadoAte(s.slaAlertPausedAt ?? null, agora),
    client_info: parseClientInfo(s.clientInfo),
  };
}

export type SessaoSerializada = ReturnType<typeof serializeSession>;

/**
 * The same conversation, without the client rating.
 *
 * The satisfaction survey is a management instrument: whoever reads it is whoever has
 * `chat.ver_avaliacao` (by default, only the administrator). Showing the score and
 * comment to the agent who was just rated changes the next conversation:
 * they may take it out on the client, and that is not what the survey is for.
 */
export function withoutAvaliacao<T extends SessaoSerializada>(sessao: T): T {
  return { ...sessao, rating_score: null, rating_comment: null };
}

/** The conversation as it goes out to the team: with the rating only for whoever has `chat.ver_avaliacao`. */
export function applyVisaoDaAvaliacao<T extends SessaoSerializada>(sessao: T, canVerAvaliacao: boolean): T {
  return canVerAvaliacao ? sessao : withoutAvaliacao(sessao);
}

/**
 * Did anyone actually serve this conversation?
 *
 * It is what separates "the service ended" from "there was no service": whoever opened the
 * chat, waited and gave up has nothing to rate.
 */
export function hasAtendimento(s: { assignedAttendantId?: string | null }): boolean {
  return Boolean(s.assignedAttendantId);
}
