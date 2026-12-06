/**
 * The call in the API JSON (snake_case, like the rest of the chat). Nothing here reads the
 * database: the input is the already loaded Prisma record.
 */

import { withoutAvaliacao, serializeSession } from "@/sessoes";

export function serializeLigacao(l: any) {
  return {
    id: l.id,
    session_id: l.sessionId,
    call_id: l.callId,
    caller: l.caller ?? null,
    extension: l.extension ?? null,
    status: l.status,
    started_at: l.startedAt ?? null,
    ended_at: l.endedAt ?? null,
    duration_sec: l.durationSec ?? null,
    recording_url: l.recordingUrl ?? null,
    descricao: l.descricao ?? null,
    concluded_by_id: l.concludedById ?? null,
    concluded_at: l.concludedAt ?? null,
    ticket_kind: l.ticketKind ?? null,
    ticket_id: l.ticketId ?? null,
    ticket_project_id: l.ticketProjectId ?? null,
    ticket_label: l.ticketLabel ?? null,
    created_at: l.createdAt,
  };
}

export type LigacaoSerializada = ReturnType<typeof serializeLigacao>;

/** Session + call, without the customer rating (a call has no survey). */
export const serializeSessaoComLigacao = (s: any) => ({
  session: withoutAvaliacao(serializeSession(s)),
  ligacao: s.ligacao ? serializeLigacao(s.ligacao) : null,
});
