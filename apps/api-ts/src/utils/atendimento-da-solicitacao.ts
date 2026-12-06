/**
 * The request follows its ticket.
 *
 * Triage and the ticket state were born as two separate tracks: the team
 * dragged the card to "Concluído" on the board and the request status
 * stayed "Pendente", waiting for someone to open triage, click "Accept"
 * and then "Mark as fulfilled". Nobody goes back there — the work happens on the
 * board —, so the queue of open requests only grew, full of items whose
 * work had finished weeks earlier. Whoever opened the ticket saw "Pending" forever.
 *
 * Here the two tracks become one: once the ticket is completed, the request becomes
 * ACCEPTED, in the Pending tab with the Completed tag (see
 * `@utils/situacao-da-solicitacao`). Whoever CLOSES it is the service, which says whether the
 * customer was served (status 3, `saveAtendimentoDaSolicitacao`, Completed
 * tab) or not (goes back to triage). Until 11/19/2026 completing already marked it as fulfilled; the product owner
 * asked for the service to confirm.
 *
 * ## The way back matters as much as the way there
 *
 * "Return to Em Teste" is routine — it completes, Quality rejects, it comes back. So
 * leaving "Concluído" reopens the request, and reopens it as ACCEPTED, not as
 * PENDING: triage has already happened and the work is in progress; throwing it back
 * to pending would make the triage queue chase an already-triaged item again.
 *
 * ## What this function does NOT touch
 *
 * REJECTED and DUPLICATE are decisions someone made on purpose about the
 * request, and not about the progress of the work. Completing a ticket marked
 * as duplicate does not undo the judgment of whoever marked it.
 *
 * Cancelled does not fulfil either: "fulfilled" means delivered, and cancelling is the
 * opposite. The ticket leaves the board, but the request stays open,
 * because whoever asked did not receive it.
 */

import prisma from "@db";

/** Mirrors `EInboxIssueStatus` from `@plane/types` — the backend does not import the front package. */
const SITUACAO = {
  noAtendimento: -3,
  pendente: -2,
  recusada: -1,
  adiada: 0,
  aceita: 1,
  duplicada: 2,
  atendida: 3,
} as const;

/** Activity mark of the automatic service. An unknown field draws nothing in the screen trail. */
const MARCA = "solicitacao_atendida";

/** How much of the last comment fits in the record — the whole text lives in the comment. */
const LIMITE_DO_RESUMO = 500;

/**
 * Decisions someone made about the request itself.
 *
 * The ticket's progress does not undo them: a ticket marked as duplicate stays
 * duplicate after being completed, and a rejected one stays rejected.
 */
const DECIDIDAS_A_MAO: readonly number[] = [SITUACAO.recusada, SITUACAO.duplicada];

/** Statuses that are still waiting for the work to finish. */
const EM_ANDAMENTO: readonly number[] = [SITUACAO.noAtendimento, SITUACAO.pendente, SITUACAO.adiada, SITUACAO.aceita];

/** Where the request goes, given the group the ticket entered. */
const DESTINO: Record<string, (atual: number) => number | null> = {
  // Pending or deferred become accepted; accepted stays as is, waiting for the service.
  completed: (atual) => (EM_ANDAMENTO.includes(atual) && atual !== SITUACAO.aceita ? SITUACAO.aceita : null),
  // Any group that is not completion reopens what had closed on its own.
  outro: (atual) => (atual === SITUACAO.atendida ? SITUACAO.aceita : null),
};

function destinoDe(grupo: string, atual: number): number | null {
  if (DECIDIDAS_A_MAO.includes(atual)) return null;
  return (DESTINO[grupo] ?? DESTINO.outro)(atual);
}

/** The ticket's last comment, in plain text — it is what tells how the problem was resolved. */
async function ultimoComentario(issueId: string): Promise<string | null> {
  const comentario = await prisma.issueComment.findFirst({
    where: { issueId, deletedAt: null },
    orderBy: { createdAt: "desc" },
    select: { commentStripped: true, commentHtml: true },
  });
  if (!comentario) return null;
  const texto = (comentario.commentStripped ?? comentario.commentHtml ?? "").replace(/<[^>]+>/g, " ");
  const limpo = texto.replace(/\s+/g, " ").trim();
  return limpo ? limpo.slice(0, LIMITE_DO_RESUMO) : null;
}

type Entrada = {
  issueId: string;
  /** Group of the state the ticket just entered (`completed`, `started`, …). */
  grupo: string;
  /** `null` when the customer acted, through the portal: there is no Plane user behind it. */
  autorId: string | null;
  workspaceId: string;
  projectId: string;
};

/**
 * Puts the request in step with the ticket.
 *
 * Silent when there is no request, when the status does not change, or when
 * someone has already decided its fate by hand.
 */
export async function acompanharSolicitacao({ issueId, grupo }: Entrada): Promise<void> {
  const solicitacao = await prisma.intakeIssue.findFirst({
    where: { issueId, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!solicitacao) return;

  if (DECIDIDAS_A_MAO.includes(solicitacao.status)) return;
  const destino = destinoDe(grupo, solicitacao.status);

  // The stage changed, the seen mark of whoever opened it restarts: reopened is not "resolved
  // seen", and the next completion counts again in the Request/Triage menu.
  // Applies even without changing the status: completed and reopened are both "accepted".
  await prisma.intakeIssue.update({
    where: { id: solicitacao.id },
    data: { ...(destino === null ? {} : { status: destino }), vistoPeloSolicitanteEm: null },
  });
}

/**
 * Whoever asked confirmed the service (the customer closing through the portal): the
 * request closes as fulfilled, with the outcome recorded.
 */
export async function markAtendidaPorQuemPediu({
  issueId,
  workspaceId,
  projectId,
}: {
  issueId: string;
  workspaceId: string;
  projectId: string;
}): Promise<void> {
  const solicitacao = await prisma.intakeIssue.findFirst({
    where: { issueId, deletedAt: null },
    select: { id: true, status: true },
  });
  if (!solicitacao || !EM_ANDAMENTO.includes(solicitacao.status)) return;
  await prisma.intakeIssue.update({ where: { id: solicitacao.id }, data: { status: SITUACAO.atendida } });
  await saveAtendimentoDaSolicitacao({
    issueId,
    autorId: null,
    workspaceId,
    projectId,
    statusAnterior: solicitacao.status,
  });
}

/**
 * The service confirmed the customer was served (status 3): stores HOW it was
 * resolved together with the service, because whoever reads the closed request wants the
 * outcome, not just the date.
 */
export async function saveAtendimentoDaSolicitacao({
  issueId,
  autorId,
  workspaceId,
  projectId,
  statusAnterior,
}: {
  issueId: string;
  /** `null` when the customer confirmed, through the portal. */
  autorId: string | null;
  workspaceId: string;
  projectId: string;
  statusAnterior: number;
}): Promise<void> {
  const desfecho = await ultimoComentario(issueId);
  await prisma.issueActivity.create({
    data: {
      issueId,
      workspaceId,
      projectId,
      actorId: autorId,
      field: MARCA,
      oldValue: String(statusAnterior),
      newValue: desfecho ?? "fulfilled without an outcome comment",
      comment: "confirmed that the request was fulfilled",
    },
  });
}
