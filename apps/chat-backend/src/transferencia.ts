/**
 * Who is notified, via the socket, when a conversation changes owner.
 *
 *  - the RECEIVER gets `session.transferred` (the alert sounds and the conversation enters
 *    their list);
 *  - whoever HANDLED it and whoever TRANSFERRED it get `session.transferred_out`: the screen
 *    removes the conversation from the list right away when the person does not administer the chat
 *    (ver `src/visibilidade.ts`).
 *
 * Pure: the route sends each notice with `sendToUser`.
 */

export type AvisoDaTransferencia = { userId: string; payload: Record<string, unknown> };

type Transferencia = {
  sessionId: string;
  clientName: string | null;
  /** Who handled it before (null when the conversation had no owner). */
  anteriorUserId: string | null;
  /** Who requested the transfer. */
  porUserId: string;
  paraUserId: string;
};

export function buildAvisosDaTransferencia(t: Transferencia): AvisoDaTransferencia[] {
  const recebeu: AvisoDaTransferencia = {
    userId: t.paraUserId,
    payload: {
      type: "session.transferred",
      session_id: t.sessionId,
      to_user_id: t.paraUserId,
      client_name: t.clientName,
    },
  };
  const deixaram = [...new Set([t.anteriorUserId, t.porUserId])].filter(
    (userId): userId is string => !!userId && userId !== t.paraUserId
  );
  return [
    recebeu,
    ...deixaram.map((userId) => ({
      userId,
      payload: { type: "session.transferred_out", session_id: t.sessionId, to_user_id: t.paraUserId },
    })),
  ];
}
