/**
 * DAO for bulk messaging: data access only. Every rule (who receives, pace,
 * what is required) lives in `regras.ts` and `service.ts`.
 *
 * The chat `workspaceId` is the space SLUG; `entity_contacts`, `entities` and
 * `entity_contact_projects` belong to api-ts and are read via SQL.
 */

import prisma from "@db";
import {
  DISPARO_EXECUCAO_STATUS,
  DISPARO_ITEM_STATUS,
  type ContatoDoDisparo,
  type Destinatario,
  type FiltrosDoDisparo,
} from "@/disparo/regras";

type Prisma = typeof prisma;
type NovaMensagem = Parameters<Prisma["chatDisparoMensagem"]["create"]>[0]["data"];
type MudancaDaMensagem = Parameters<Prisma["chatDisparoMensagem"]["update"]>[0]["data"];
type NovaExecucao = Omit<Parameters<Prisma["chatDisparoExecucao"]["create"]>[0]["data"], "mensagem" | "itens">;

const EM_ABERTO = [DISPARO_ITEM_STATUS.PENDENTE, DISPARO_ITEM_STATUS.PROCESSANDO];

// ── Mensagens ─────────────────────────────────────────────────────────────────

const WITH_ULTIMO_ENVIO = {
  execucoes: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true, total: true, status: true } },
} as const;

export const listMensagens = (slug: string) =>
  prisma.chatDisparoMensagem.findMany({
    where: { workspaceId: slug, deletedAt: null },
    include: WITH_ULTIMO_ENVIO,
    orderBy: { createdAt: "desc" },
  });

export type MensagemWithUltimoEnvio = Awaited<ReturnType<typeof listMensagens>>[number];

export const findMensagem = (slug: string, id: string) =>
  prisma.chatDisparoMensagem.findFirst({
    where: { id, workspaceId: slug, deletedAt: null },
    include: WITH_ULTIMO_ENVIO,
  });

export const createMensagem = (data: NovaMensagem) =>
  prisma.chatDisparoMensagem.create({ data, include: WITH_ULTIMO_ENVIO });

export const updateMensagem = (id: string, data: MudancaDaMensagem) =>
  prisma.chatDisparoMensagem.update({ where: { id }, data, include: WITH_ULTIMO_ENVIO });

// ── Recipients (api-ts tables) ───────────────────────────────────────────────

/**
 * Active requesters who accept messages, from an active entity of the space. Same
 * cut as the SAC (`ativo = 1 AND enviar_mensagem = 1`, JOIN with the entity).
 */
export async function findContatos(slug: string, filtros: FiltrosDoDisparo): Promise<ContatoDoDisparo[]> {
  return (await prisma.$queryRaw`
    SELECT ec.id::text AS "contactId",
           ec.name AS name,
           e.name AS "entityName",
           COALESCE(NULLIF(ec.phone_digits, ''), ec.phone) AS phone
      FROM entity_contacts ec
      JOIN entities e ON e.id = ec.entity_id
      JOIN workspaces w ON w.id = ec.workspace_id
     WHERE w.slug = ${slug}
       AND ec.deleted_at IS NULL AND ec.is_active = true AND ec.receive_messages = true
       AND e.deleted_at IS NULL AND e.is_active = true
       AND (${filtros.entityType}::int IS NULL OR e.entity_type = ${filtros.entityType}::int)
       AND (${filtros.entityId}::text IS NULL OR e.id::text = ${filtros.entityId}::text)
       AND (${filtros.projectId}::text IS NULL OR EXISTS (
             SELECT 1 FROM entity_contact_projects ecp
              WHERE ecp.contact_id = ec.id AND ecp.project_id::text = ${filtros.projectId}::text))
       AND (cardinality(${filtros.contactTypeIds}::text[]) = 0 OR ec.type_id::text = ANY(${filtros.contactTypeIds}::text[]))
     ORDER BY ec.created_at ASC, ec.id ASC`) as ContatoDoDisparo[];
}

// ── Runs and items ────────────────────────────────────────────────────────────

export const hasExecucaoEmAndamento = async (mensagemId: string): Promise<boolean> =>
  (await prisma.chatDisparoExecucao.count({
    where: { mensagemId, status: DISPARO_EXECUCAO_STATUS.EM_ANDAMENTO },
  })) > 0;

/** The run and items are born together: no run without a queue. */
export const createExecucaoWithItens = (mensagemId: string, execucao: NovaExecucao, destinatarios: Destinatario[]) =>
  prisma.$transaction(async (tx) => {
    const criada = await tx.chatDisparoExecucao.create({ data: { ...execucao, mensagemId } });
    await tx.chatDisparoItem.createMany({
      data: destinatarios.map((d) => ({
        execucaoId: criada.id,
        workspaceId: execucao.workspaceId,
        telefone: d.telefone,
        contactId: d.contactId,
        contactName: d.name,
        entityName: d.entityName,
      })),
    });
    return criada;
  });

export const listExecucoes = (slug: string, mensagemId: string | null, take: number) =>
  prisma.chatDisparoExecucao.findMany({
    where: { workspaceId: slug, ...(mensagemId ? { mensagemId } : {}) },
    orderBy: { createdAt: "desc" },
    take,
  });

export type Execucao = Awaited<ReturnType<typeof listExecucoes>>[number];

export const findExecucao = (slug: string, id: string) =>
  prisma.chatDisparoExecucao.findFirst({ where: { id, workspaceId: slug } });

export const listItens = (execucaoId: string, status: string | null) =>
  prisma.chatDisparoItem.findMany({
    where: { execucaoId, ...(status ? { status } : {}) },
    orderBy: [{ tentadoEm: { sort: "asc", nulls: "last" } }, { contactName: "asc" }],
  });

export type Item = Awaited<ReturnType<typeof listItens>>[number];

/** Count per run and status, in a single query (no per-row `_count`). */
export async function countItensPorStatus(execucaoIds: string[]) {
  if (!execucaoIds.length) return [];
  const linhas = await prisma.chatDisparoItem.groupBy({
    by: ["execucaoId", "status"],
    where: { execucaoId: { in: execucaoIds } },
    _count: { _all: true },
  });
  return linhas.map((l) => ({ execucaoId: l.execucaoId, status: l.status, total: l._count._all }));
}

export const cancelExecucao = (id: string, agora: Date) =>
  prisma.$transaction([
    prisma.chatDisparoItem.updateMany({
      where: { execucaoId: id, status: DISPARO_ITEM_STATUS.PENDENTE },
      data: { status: DISPARO_ITEM_STATUS.CANCELADO },
    }),
    prisma.chatDisparoExecucao.update({
      where: { id },
      data: { status: DISPARO_EXECUCAO_STATUS.CANCELADA, finishedAt: agora },
    }),
  ]);

// ── Fila (worker) ─────────────────────────────────────────────────────────────

export const listWorkspacesWithEnvioAberto = async (): Promise<string[]> =>
  (
    await prisma.chatDisparoExecucao.findMany({
      where: { status: DISPARO_EXECUCAO_STATUS.EM_ANDAMENTO },
      distinct: ["workspaceId"],
      select: { workspaceId: true },
    })
  ).map((e) => e.workspaceId);

/** Instant of the space's last attempt: the pace counts from it. */
export const findUltimaTentativa = async (slug: string): Promise<Date | null> =>
  (
    await prisma.chatDisparoItem.aggregate({
      where: { workspaceId: slug, tentadoEm: { not: null } },
      _max: { tentadoEm: true },
    })
  )._max.tentadoEm;

/**
 * Takes the next pending item and already marks it `processando`, in a single statement:
 * `SKIP LOCKED` prevents two passes from taking the same phone.
 */
export async function claimProximoItem(slug: string, agora: Date): Promise<string | null> {
  const linhas = (await prisma.$queryRaw`
    UPDATE chat_disparo_itens SET status = ${DISPARO_ITEM_STATUS.PROCESSANDO}, tentado_em = ${agora}
     WHERE id = (
       SELECT i.id FROM chat_disparo_itens i
         JOIN chat_disparo_execucoes e ON e.id = i.execucao_id
        WHERE i.workspace_id = ${slug} AND i.status = ${DISPARO_ITEM_STATUS.PENDENTE}
          AND e.status = ${DISPARO_EXECUCAO_STATUS.EM_ANDAMENTO}
        ORDER BY e.created_at ASC, i.created_at ASC, i.id ASC
        LIMIT 1
        FOR UPDATE OF i SKIP LOCKED)
    RETURNING id::text AS id`) as Array<{ id: string }>;
  return linhas[0]?.id ?? null;
}

export const findItemWithExecucao = (id: string) =>
  prisma.chatDisparoItem.findUniqueOrThrow({ where: { id }, include: { execucao: true } });

export type ItemWithExecucao = Awaited<ReturnType<typeof findItemWithExecucao>>;

export const markItem = (id: string, data: { status: string; erro?: string | null; externalId?: string | null }) =>
  prisma.chatDisparoItem.update({ where: { id }, data });

/** A run with nothing pending or being sent is completed. */
export const finishExecucoesWithoutPendencia = (slug: string, agora: Date) =>
  prisma.chatDisparoExecucao.updateMany({
    where: {
      workspaceId: slug,
      status: DISPARO_EXECUCAO_STATUS.EM_ANDAMENTO,
      itens: { none: { status: { in: EM_ABERTO } } },
    },
    data: { status: DISPARO_EXECUCAO_STATUS.CONCLUIDA, finishedAt: agora },
  });

export const failItensProcessando = (erro: string) =>
  prisma.chatDisparoItem.updateMany({
    where: { status: DISPARO_ITEM_STATUS.PROCESSANDO },
    data: { status: DISPARO_ITEM_STATUS.FALHOU, erro },
  });

// ── Configuration ─────────────────────────────────────────────────────────────

export const findConfig = (slug: string) => prisma.chatDisparoConfig.findUnique({ where: { workspaceId: slug } });

export const saveConfig = (slug: string, mensagensPorMinuto: number, userId: string) =>
  prisma.chatDisparoConfig.upsert({
    where: { workspaceId: slug },
    create: { workspaceId: slug, mensagensPorMinuto, updatedById: userId },
    update: { mensagensPorMinuto, updatedById: userId },
  });
