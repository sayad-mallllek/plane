/**
 * Record cited by the audit trail: readable label and the route that opens it.
 *
 * The trail stores only `entity` + `entity_id`. On screen that became "Ticket
 * b9cc59d1" and the administrator had no way to know WHICH ticket the person viewed
 * or changed. Here each type says what it is called and where it lives, in a map of
 * strategies: a new type is just one more entry, without touching the rest.
 *
 * Resolution is in BATCHES: one query per type per page, never one per row.
 */

import prisma from "@db";

/** What the screen needs to show and open the cited record. */
export type RegistroDaAuditoria = {
  tipo: string;
  id: string;
  rotulo: string;
  /** Route in the web app, or null when the type has no screen (or the record is gone). */
  caminho: string | null;
};

/** The minimum of the trail row needed to describe the record. */
export type LinhaDaTrilha = {
  entity: string;
  entityId: string;
  /** Comes from the database as loose JSON; always read through `metadadoDe`. */
  metadata?: unknown;
  changes?: unknown;
};

/** Tolerant reading of the JSON stored in the trail. */
const metadadoDe = (linha: LinhaDaTrilha, campo: string): unknown =>
  (linha.metadata as Record<string, unknown> | null | undefined)?.[campo];

type Carregador = (ids: string[], workspaceId: string) => Promise<Map<string, any>>;

type EstrategiaDeRegistro = {
  /** Type name on screen ("Ticket", "Request"). */
  titulo: string;
  /** Loads the records of that type in batches. */
  load: Carregador;
  /** Readable identification of the record (the title already comes first). */
  describe: (dado: any, linha: LinhaDaTrilha) => string;
  /** Web route that opens the record, or null when there is no screen. */
  caminho: (dado: any, linha: LinhaDaTrilha, slug: string) => string | null;
};

/** Grouping key: the same id can belong to different types. */
export const chaveDoRegistro = (linha: Pick<LinhaDaTrilha, "entity" | "entityId">) =>
  `${linha.entity}:${linha.entityId}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Only the start of the id: enough to check, without cluttering the table. */
const curto = (id: string) => id.slice(0, 8);

const joinRotulo = (...partes: (string | null | undefined)[]) => partes.filter(Boolean).join(" ");

/** The label is a table row: a long title becomes a summary. */
function tituloCurto(texto: unknown, maxLen = 60): string {
  const limpo = String(texto ?? "").trim();
  if (limpo.length <= maxLen) return limpo;
  return `${limpo.slice(0, maxLen)}…`;
}

const entreParenteses = (texto: unknown) => {
  const limpo = String(texto ?? "").trim();
  return limpo ? `(${limpo})` : "";
};

/**
 * Batch load of one type. A failure here never breaks the listing: without the record
 * the row still appears, just without a link.
 */
function carregaPor<T extends { id: string }>(find: (ids: string[], workspaceId: string) => Promise<T[]>): Carregador {
  return async (ids, workspaceId) => {
    const uuids = ids.filter((id) => UUID.test(id));
    if (uuids.length === 0) return new Map();
    const encontrados = await find(uuids, workspaceId).catch((e) => {
      console.error("[audit] failed to resolve trail records:", e);
      return [] as T[];
    });
    return new Map(encontrados.map((registro) => [registro.id, registro]));
  };
}

/** Type without its own database record: the trail row already says everything. */
const semCarga: Carregador = async (ids) => new Map(ids.map((id) => [id, {}]));

/** Ticket identifier as the user reads it: "QLT-12". */
const codigoDoChamado = (identifier: unknown, sequenceId: unknown) =>
  `${String(identifier ?? "").trim()}-${sequenceId ?? 0}`.replace(/^-/, "");

/** Annual ticket number ("34-2026"), when the trigger has already numbered it. */
function numeroAnual(dado: any): string {
  if (!dado?.ticketSequence || !dado?.ticketYear) return "";
  return `(${dado.ticketSequence}-${dado.ticketYear})`;
}

const caminhoDoChamado = (slug: string, projectId: unknown, issueId: unknown) =>
  `/${slug}/projects/${projectId}/issues/${issueId}`;

/**
 * The request opens in the global Triage drawer, which works for any
 * situation; the system triage only opens what is in the tab list.
 */
const caminhoDaSolicitacao = (slug: string, projectId: unknown, issueId: unknown) =>
  `/${slug}/global-intake/?projectId=${projectId}&inboxIssueId=${issueId}`;

const MANIFESTACAO: Record<string, string> = { sugestao: "Suggestion", reclamacao: "Complaint" };

const nomeDaPessoa = (dado: any) =>
  `${dado?.firstName ?? ""} ${dado?.lastName ?? ""}`.trim() || dado?.displayName || dado?.email || "";

const ESTRATEGIAS: Record<string, EstrategiaDeRegistro> = {
  issue: {
    titulo: "Ticket",
    load: carregaPor((ids, workspaceId) =>
      prisma.issue.findMany({
        where: { id: { in: ids }, workspaceId },
        select: {
          id: true,
          name: true,
          sequenceId: true,
          projectId: true,
          ticketSequence: true,
          ticketYear: true,
          deletedAt: true,
          project: { select: { identifier: true } },
        },
      })
    ),
    describe: (dado) =>
      joinRotulo(codigoDoChamado(dado.project?.identifier, dado.sequenceId), numeroAnual(dado), tituloCurto(dado.name)),
    caminho: (dado, _linha, slug) => caminhoDoChamado(slug, dado.projectId, dado.id),
  },

  intake: {
    titulo: "Request",
    load: carregaPor((ids, workspaceId) =>
      prisma.issue.findMany({
        where: { id: { in: ids }, workspaceId },
        select: {
          id: true,
          name: true,
          projectId: true,
          deletedAt: true,
          entity: { select: { name: true } },
        },
      })
    ),
    describe: (dado) => joinRotulo(tituloCurto(dado.name), entreParenteses(dado.entity?.name)),
    caminho: (dado, _linha, slug) => caminhoDaSolicitacao(slug, dado.projectId, dado.id),
  },

  comment: {
    titulo: "Comment",
    load: carregaPor((ids, workspaceId) =>
      prisma.issueComment.findMany({
        where: { id: { in: ids }, workspaceId },
        select: {
          id: true,
          issueId: true,
          projectId: true,
          deletedAt: true,
          issue: { select: { name: true, sequenceId: true, project: { select: { identifier: true } } } },
        },
      })
    ),
    describe: (dado) =>
      joinRotulo(
        "on",
        codigoDoChamado(dado.issue?.project?.identifier, dado.issue?.sequenceId),
        tituloCurto(dado.issue?.name)
      ),
    caminho: (dado, _linha, slug) => caminhoDoChamado(slug, dado.projectId, dado.issueId),
  },

  // An attachment has no screen of its own: whoever opens it is the ticket or visit that carries it.
  attachment: {
    titulo: "Attachment",
    load: carregaPor((ids) =>
      prisma.fileAsset.findMany({ where: { id: { in: ids } }, select: { id: true, attributes: true, deletedAt: true } })
    ),
    describe: (dado) => tituloCurto((dado.attributes as any)?.name ?? ""),
    caminho: () => null,
  },

  project: {
    titulo: "Project",
    load: carregaPor((ids, workspaceId) =>
      prisma.project.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, name: true, identifier: true, deletedAt: true },
      })
    ),
    describe: (dado) => joinRotulo(tituloCurto(dado.name), entreParenteses(dado.identifier)),
    caminho: (dado, _linha, slug) => `/${slug}/projects/${dado.id}/issues`,
  },

  workspace: {
    titulo: "Workspace",
    load: carregaPor((ids) =>
      prisma.workspace.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, deletedAt: true } })
    ),
    describe: (dado) => tituloCurto(dado.name),
    caminho: (_dado, _linha, slug) => `/${slug}/settings`,
  },

  entity: {
    titulo: "Entity",
    load: carregaPor((ids, workspaceId) =>
      prisma.entity.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, name: true, city: true, deletedAt: true },
      })
    ),
    describe: (dado) => tituloCurto(dado.name),
    caminho: (_dado, _linha, slug) => `/${slug}/settings/entities`,
  },

  entity_contact: {
    titulo: "Contact",
    load: carregaPor((ids, workspaceId) =>
      prisma.entityContact.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, name: true, deletedAt: true, entity: { select: { name: true } } },
      })
    ),
    describe: (dado) => joinRotulo(tituloCurto(dado.name), entreParenteses(dado.entity?.name)),
    caminho: (_dado, _linha, slug) => `/${slug}/contatos`,
  },

  entity_contact_type: {
    titulo: "Contact type",
    load: carregaPor((ids, workspaceId) =>
      prisma.entityContactType.findMany({ where: { id: { in: ids }, workspaceId }, select: { id: true, name: true } })
    ),
    describe: (dado) => tituloCurto(dado.name),
    caminho: (_dado, _linha, slug) => `/${slug}/contatos`,
  },

  technical_visit: {
    titulo: "Technical visit",
    load: carregaPor((ids, workspaceId) =>
      prisma.technicalVisit.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, visitNumber: true, city: true, deletedAt: true, entity: { select: { name: true } } },
      })
    ),
    describe: (dado) => joinRotulo(dado.visitNumber ?? "", entreParenteses(dado.entity?.name ?? dado.city)),
    caminho: (dado, _linha, slug) => `/${slug}/visits/${dado.id}`,
  },

  page: {
    titulo: "Page",
    load: carregaPor((ids, workspaceId) =>
      prisma.page.findMany({
        where: { id: { in: ids }, workspaceId },
        select: {
          id: true,
          name: true,
          isGlobal: true,
          deletedAt: true,
          projects: { select: { projectId: true }, take: 1 },
        },
      })
    ),
    describe: (dado) => tituloCurto(dado.name),
    caminho: (dado, _linha, slug) => {
      const projectId = dado.projects?.[0]?.projectId;
      if (dado.isGlobal || !projectId) return `/${slug}/wiki/${dado.id}`;
      return `/${slug}/projects/${projectId}/pages/${dado.id}`;
    },
  },

  cycle: {
    titulo: "Cycle",
    load: carregaPor((ids, workspaceId) =>
      prisma.cycle.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, name: true, projectId: true, deletedAt: true },
      })
    ),
    describe: (dado) => tituloCurto(dado.name),
    caminho: (dado, _linha, slug) => `/${slug}/projects/${dado.projectId}/cycles/${dado.id}`,
  },

  module: {
    titulo: "Module",
    load: carregaPor((ids, workspaceId) =>
      prisma.module.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, name: true, projectId: true, deletedAt: true },
      })
    ),
    describe: (dado) => tituloCurto(dado.name),
    caminho: (dado, _linha, slug) => `/${slug}/projects/${dado.projectId}/modules/${dado.id}`,
  },

  curriculo: {
    titulo: "Résumé",
    load: carregaPor((ids, workspaceId) =>
      prisma.curriculo.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, name: true, position: true },
      })
    ),
    describe: (dado) => joinRotulo(tituloCurto(dado.name), entreParenteses(dado.position)),
    caminho: (_dado, _linha, slug) => `/${slug}/curriculos`,
  },

  ouvidoria: {
    titulo: "Ombudsman",
    load: carregaPor((ids, workspaceId) =>
      prisma.ouvidoria.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, kind: true, name: true, protocol: true },
      })
    ),
    describe: (dado) =>
      joinRotulo(MANIFESTACAO[String(dado.kind)] ?? "Submission", "from", tituloCurto(dado.name), dado.protocol ?? ""),
    caminho: (_dado, _linha, slug) => `/${slug}/ouvidoria`,
  },

  panel_key: {
    titulo: "Panel key",
    load: carregaPor((ids, workspaceId) =>
      prisma.painelChave.findMany({
        where: { id: { in: ids }, workspaceId },
        select: { id: true, name: true, lastFour: true },
      })
    ),
    describe: (dado) => joinRotulo(tituloCurto(dado.name), entreParenteses(`ending ${dado.lastFour}`)),
    caminho: (_dado, _linha, slug) => `/${slug}/settings/paineis-tv`,
  },

  // Member and user are the same person; what changes is the event context.
  member: {
    titulo: "Member",
    load: carregaPor((ids) =>
      prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, firstName: true, lastName: true, displayName: true, email: true, deletedAt: true },
      })
    ),
    describe: (dado) => joinRotulo(nomeDaPessoa(dado), entreParenteses(dado.email)),
    caminho: (_dado, _linha, slug) => `/${slug}/settings/members`,
  },

  user: {
    titulo: "User",
    load: carregaPor((ids) =>
      prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, firstName: true, lastName: true, displayName: true, email: true, deletedAt: true },
      })
    ),
    describe: (dado) => joinRotulo(nomeDaPessoa(dado), entreParenteses(dado.email)),
    caminho: (_dado, _linha, slug) => `/${slug}/settings/members`,
  },

  // Conversations live in the chat database; the protocol stored in the trail is what opens the screen.
  chat_session: {
    titulo: "Conversation",
    load: semCarga,
    describe: (_dado, linha) => String(metadadoDe(linha, "protocolo") ?? ""),
    caminho: (_dado, linha, slug) => {
      const protocolo = String(metadadoDe(linha, "protocolo") ?? "").trim();
      if (!protocolo) return null;
      return `/${slug}/chat-view/${protocolo}`;
    },
  },

  chat_attendant: {
    titulo: "Agent",
    load: carregaPor((ids) =>
      prisma.user.findMany({
        where: { id: { in: ids } },
        select: { id: true, firstName: true, lastName: true, displayName: true, email: true, deletedAt: true },
      })
    ),
    describe: (dado) => joinRotulo(nomeDaPessoa(dado), entreParenteses(dado.email)),
    caminho: (_dado, _linha, slug) => `/${slug}/chat`,
  },

  chat_disparo: {
    titulo: "Bulk messaging",
    load: semCarga,
    describe: (_dado, linha) => tituloCurto(metadadoDe(linha, "titulo") ?? metadadoDe(linha, "nome") ?? ""),
    caminho: (_dado, _linha, slug) => `/${slug}/chat/disparo`,
  },

  report: {
    titulo: "Report",
    load: semCarga,
    describe: (_dado, linha) => tituloCurto(metadadoDe(linha, "relatorio") ?? metadadoDe(linha, "nome") ?? ""),
    caminho: (_dado, _linha, slug) => `/${slug}/reports`,
  },

  audit_log: {
    titulo: "Audit trail",
    load: semCarga,
    describe: () => "",
    caminho: (_dado, _linha, slug) => `/${slug}/settings/auditoria`,
  },
};

/** Type the trail does not know yet: readable, but without promising a screen. */
const estrategiaDesconhecida = (tipo: string): EstrategiaDeRegistro => ({
  titulo: tipo,
  load: semCarga,
  describe: (_dado, linha) => curto(linha.entityId),
  caminho: () => null,
});

const estrategiaDe = (tipo: string) => ESTRATEGIAS[tipo] ?? estrategiaDesconhecida(tipo);

/** Fields where the name of what was deleted usually remains. */
const NOMES_GUARDADOS = ["name", "nome", "titulo", "title", "display_name", "assunto", "protocolo"];

function nomeGuardado(linha: LinhaDaTrilha): string {
  const doMetadata = NOMES_GUARDADOS.map((campo) => metadadoDe(linha, campo)).find(
    (valor) => typeof valor === "string" && valor
  );
  if (doMetadata) return tituloCurto(doMetadata);

  const changes = (linha.changes ?? {}) as Record<string, { de?: unknown } | undefined>;
  const doDiff = NOMES_GUARDADOS.map((campo) => changes[campo]?.de).find((valor) => typeof valor === "string" && valor);
  return doDiff ? tituloCurto(doDiff) : "";
}

/**
 * Describes the record cited by a trail row. Pure: receives the record
 * already loaded (or null, when it no longer exists).
 */
export function describeRegistro(linha: LinhaDaTrilha, dado: unknown, slug: string): RegistroDaAuditoria {
  const estrategia = estrategiaDe(linha.entity);
  const base = { tipo: linha.entity, id: linha.entityId };

  if (!dado) {
    return {
      ...base,
      rotulo: `${joinRotulo(estrategia.titulo, nomeGuardado(linha) || curto(linha.entityId))} (removed)`,
      caminho: null,
    };
  }

  const rotulo = joinRotulo(estrategia.titulo, estrategia.describe(dado, linha));
  if ((dado as any).deletedAt) return { ...base, rotulo: `${rotulo} (removed)`, caminho: null };

  return { ...base, rotulo, caminho: estrategia.caminho(dado, linha, slug) };
}

/**
 * Resolves the record of each page row, in batches: one query per TYPE,
 * never one per row. The result key is `chaveDoRegistro`.
 */
export async function resolveRegistrosDaTrilha(
  linhas: LinhaDaTrilha[],
  ctx: { workspaceId: string; slug: string }
): Promise<Map<string, RegistroDaAuditoria>> {
  const idsPorTipo = new Map<string, Set<string>>();
  for (const linha of linhas) {
    const ids = idsPorTipo.get(linha.entity) ?? new Set<string>();
    ids.add(linha.entityId);
    idsPorTipo.set(linha.entity, ids);
  }

  const carregados = new Map<string, Map<string, any>>();
  await Promise.all(
    [...idsPorTipo].map(async ([tipo, ids]) => {
      carregados.set(tipo, await estrategiaDe(tipo).load([...ids], ctx.workspaceId));
    })
  );

  return new Map(
    linhas.map((linha) => [
      chaveDoRegistro(linha),
      describeRegistro(linha, carregados.get(linha.entity)?.get(linha.entityId) ?? null, ctx.slug),
    ])
  );
}
