/**
 * Who sees which conversation in the agent list (`GET /workspaces/:slug/sessions/`).
 *
 * The rule is by the action matrix, not by role:
 *  - conversations assigned to oneself, always;
 *  - others' (including closed ones and those the person just
 *    transferred) with `chat.ver_todas`;
 *  - the queue and the bot (`bot`, `queued`) only with `chat.ver_fila`.
 *
 * That is why whoever sees others' conversations keeps seeing one they
 * transferred, and whoever only sees their own stops seeing it at once.
 *
 * The database filter and the in-memory predicate sit side by side, over the same
 * rule, so they do not diverge.
 */

const FILA = ["bot", "queued"];

export type AcessoDaLista = { userId: string; verTodas: boolean; verFila: boolean };

type SessaoNaLista = { assignedAttendantId?: string | null; status: string };

const isDaFila = (status: string) => FILA.includes(status);

/** The part of the `where` that depends on who asks; `pedidos` is the `?status=` of the URL. */
export function buildFiltroDaVisibilidade(acesso: AcessoDaLista, pedidos: string[] | null) {
  const atribuidas = {
    status: pedidos ? { in: pedidos.filter((s) => !isDaFila(s)) } : { notIn: FILA },
    ...(acesso.verTodas ? {} : { assignedAttendantId: acesso.userId }),
  };
  const daFila = { status: { in: pedidos ? pedidos.filter(isDaFila) : FILA } };
  return { OR: acesso.verFila ? [atribuidas, daFila] : [atribuidas] };
}

export const isSessaoVisivel = (acesso: AcessoDaLista, sessao: SessaoNaLista): boolean =>
  isDaFila(sessao.status) ? acesso.verFila : acesso.verTodas || sessao.assignedAttendantId === acesso.userId;
