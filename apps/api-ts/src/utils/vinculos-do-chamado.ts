/**
 * Idempotent synchronization of a ticket's N:N links — labels
 * (issue_labels) and assignees (issue_assignees).
 *
 * These tables use soft deletion and the unique key includes the deleted column:
 * (issue_id, label_id, deleted_at). In Postgres NULL is distinct from NULL, which
 * breaks two assumptions of the old code:
 *
 *  1. stamping ALL the ticket's rows with the same `deleted_at` and then
 *     recreating the chosen ones collides as soon as there are two rows for the same
 *     label (the live one and a leftover from a previous swap): both become the same
 *     pair (issue_id, label_id, deleted_at). It was the `{"detail":"Record already
 *     exists."}` that appeared on the third label and, from then on, also blocked
 *     removal — every swap goes through the same path;
 *  2. `createMany({skipDuplicates: true})` does not deduplicate live rows, because
 *     ON CONFLICT does not see a conflict between two NULLs. Each swap left one more
 *     leftover in the table.
 *
 * The rule here is to keep AT MOST ONE row per (ticket, target): the existing row
 * is reused — restored when the link comes back, stamped
 * when it leaves — and redundant rows from previous swaps are discarded. With
 * that, applying the same set twice gives exactly the same result and
 * removal always works.
 */
import type { Prisma } from "@prisma/client";
import prisma from "@db";

/** Accepts both the global client and the one inside a transaction. */
export type ClienteDeVinculos = Prisma.TransactionClient | typeof prisma;

export type EscopoDoVinculo = {
  issueId: string;
  workspaceId: string;
  projectId: string;
};

type TabelaDeVinculos = {
  findMany: (args: any) => Promise<any[]>;
  createMany: (args: any) => Promise<unknown>;
  updateMany: (args: any) => Promise<unknown>;
  deleteMany: (args: any) => Promise<unknown>;
};

type EstrategiaDeVinculo = {
  /** Column that points to the other side of the link. */
  campo: "labelId" | "assigneeId";
  tabela: (cliente: ClienteDeVinculos) => TabelaDeVinculos;
};

type LinhaDeVinculo = { id: string; alvoId: string; deletedAt: Date | null };

const ESTRATEGIAS = {
  etiqueta: {
    campo: "labelId",
    tabela: (cliente) => cliente.issueLabel as unknown as TabelaDeVinculos,
  },
  responsavel: {
    campo: "assigneeId",
    tabela: (cliente) => cliente.issueAssignee as unknown as TabelaDeVinculos,
  },
} satisfies Record<string, EstrategiaDeVinculo>;

function agruparPorAlvo(linhas: LinhaDeVinculo[]): Map<string, LinhaDeVinculo[]> {
  const grupos = new Map<string, LinhaDeVinculo[]>();
  for (const linha of linhas) {
    const grupo = grupos.get(linha.alvoId);
    if (grupo) {
      grupo.push(linha);
      continue;
    }
    grupos.set(linha.alvoId, [linha]);
  }
  return grupos;
}

/**
 * Among the rows of the same target, the one that stays is the live one; with no live one, the
 * most recent deleted one stays. The rest are leftovers and are discarded.
 */
function linhaPrincipal(linhas: LinhaDeVinculo[]): LinhaDeVinculo {
  const viva = linhas.find((l) => l.deletedAt === null);
  if (viva) return viva;
  return linhas.reduce((maisNova, atual) =>
    (atual.deletedAt?.getTime() ?? 0) > (maisNova.deletedAt?.getTime() ?? 0) ? atual : maisNova
  );
}

type Plano = {
  criar: string[];
  restaurar: string[];
  carimbar: string[];
  descartar: string[];
};

function planejar(existentes: LinhaDeVinculo[], desejados: Set<string>): Plano {
  const plano: Plano = { criar: [], restaurar: [], carimbar: [], descartar: [] };
  const grupos = agruparPorAlvo(existentes);

  for (const [alvoId, linhas] of grupos) {
    const principal = linhaPrincipal(linhas);
    // Leftovers never survive: they are what collides on the next swap.
    plano.descartar.push(...linhas.filter((l) => l.id !== principal.id).map((l) => l.id));

    if (desejados.has(alvoId)) {
      if (principal.deletedAt) plano.restaurar.push(principal.id);
      continue;
    }
    if (!principal.deletedAt) plano.carimbar.push(principal.id);
  }

  for (const alvoId of desejados) {
    if (!grupos.has(alvoId)) plano.criar.push(alvoId);
  }
  return plano;
}

async function executar(
  estrategia: EstrategiaDeVinculo,
  { issueId, workspaceId, projectId }: EscopoDoVinculo,
  plano: Plano,
  tabela: TabelaDeVinculos
) {
  // Leftovers go first: it is what guarantees the stamp below does not
  // bump into another already-stamped row of the same target.
  if (plano.descartar.length) await tabela.deleteMany({ where: { id: { in: plano.descartar } } });
  if (plano.restaurar.length)
    await tabela.updateMany({ where: { id: { in: plano.restaurar } }, data: { deletedAt: null } });
  if (plano.carimbar.length)
    await tabela.updateMany({ where: { id: { in: plano.carimbar } }, data: { deletedAt: new Date() } });
  if (plano.criar.length) {
    await tabela.createMany({
      data: plano.criar.map((alvoId) => ({ issueId, [estrategia.campo]: alvoId, workspaceId, projectId })),
    });
  }
}

async function sincronizar(
  estrategia: EstrategiaDeVinculo,
  escopo: EscopoDoVinculo,
  alvos: string[],
  cliente: ClienteDeVinculos
) {
  const tabela = estrategia.tabela(cliente);
  const linhas = await tabela.findMany({
    where: { issueId: escopo.issueId },
    select: { id: true, deletedAt: true, [estrategia.campo]: true },
  });
  const existentes: LinhaDeVinculo[] = linhas.map((l) => ({
    id: l.id,
    alvoId: l[estrategia.campo],
    deletedAt: l.deletedAt,
  }));

  await executar(estrategia, escopo, planejar(existentes, new Set(alvos)), tabela);
}

/** Leaves the ticket with exactly these labels. Repeating the call changes nothing. */
export function sincronizarEtiquetas(
  escopo: EscopoDoVinculo,
  etiquetas: string[],
  cliente: ClienteDeVinculos = prisma
) {
  return sincronizar(ESTRATEGIAS.etiqueta, escopo, etiquetas, cliente);
}

/** Leaves the ticket with exactly these assignees. Repeating the call changes nothing. */
export function sincronizarResponsaveis(
  escopo: EscopoDoVinculo,
  responsaveis: string[],
  cliente: ClienteDeVinculos = prisma
) {
  return sincronizar(ESTRATEGIAS.responsavel, escopo, responsaveis, cliente);
}

/**
 * Whoever moves the ticket to another stage becomes an assignee of it, without removing
 * anyone: applies to the board (ticket PATCH) and to triage acceptance,
 * which takes the ticket to Em Análise. Without that the accepted ticket stayed only with
 * the agent who opened it, and it was not known who in Quality was analysing.
 */
export async function addResponsavel(
  escopo: EscopoDoVinculo,
  responsavelId: string,
  cliente: ClienteDeVinculos = prisma
) {
  const vivos = await cliente.issueAssignee.findMany({
    where: { issueId: escopo.issueId, deletedAt: null },
    select: { assigneeId: true },
  });
  const atuais = vivos.map((v) => v.assigneeId);
  if (atuais.includes(responsavelId)) return;
  await sincronizarResponsaveis(escopo, [...atuais, responsavelId], cliente);
}
