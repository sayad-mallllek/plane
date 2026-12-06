/**
 * Business rules of the technical visit: create (including from a ticket),
 * edit with guards on who can touch what, closing lock,
 * linked tickets and report attachment. Queries live in the DAO; the route only reads the
 * request and calls from here.
 */
import prisma from "@db";
import { Prisma } from "@prisma/client";
import { randomUUID } from "crypto";
import { roleCan, EProjectAction, type EffectiveRole } from "@utils/permission-checks";
import { instanteDaEntrada } from "@utils/prazo";
import { saveAsset, serveAsset } from "@utils/storage";
import {
  findReportDenial,
  findVisitDenial,
  type VisitActor,
  type VisitDenial,
} from "@modules/technical-visit/visit-access";
import {
  findClosingErrors,
  isChamadoAberto,
  requiresClosingCheck,
  type VisitFieldError,
} from "@modules/technical-visit/visit-closing";
import {
  VisitClosingError,
  VisitError,
  VisitNotFoundError,
  VisitReferenceError,
} from "@modules/technical-visit/visit-error";
import { buildVisitListWhere, type VisitListQuery } from "@modules/technical-visit/visit-filters";
import { buildCodigoDoChamado, serializeVisit } from "@modules/technical-visit/visit-serializer";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";
import * as dao from "@modules/technical-visit/visit.dao";
import { paginate } from "@utils/pagination";

type Tx = Prisma.TransactionClient;
type Corpo = Record<string, unknown>;

export type VisitContext = { workspaceId: string; userId: string; role: EffectiveRole };

/** Attachment cap: the signed report is a PDF or a photo of the sheet. */
export const TAMANHO_MAXIMO_DO_ANEXO = 25 * 1024 * 1024;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const normalizeUuid = (valor: unknown): string | null => {
  if (typeof valor !== "string") return null;
  return valor.trim() || null;
};

const readTexto = (valor: unknown): string | null => (valor === null || valor === undefined ? null : String(valor));

const readUnicos = (valor: unknown): string[] => [...new Set(dao.readIds(valor))];

// ── Request body → columns ──────────────────────────────────────────────

type Campo = { coluna: string; parse: (valor: unknown) => unknown };

const CAMPOS: Record<string, Campo> = {
  technician_id: { coluna: "technicianId", parse: normalizeUuid },
  technician2_id: { coluna: "technician2Id", parse: normalizeUuid },
  entity_id: { coluna: "entityId", parse: normalizeUuid },
  contacts: { coluna: "contacts", parse: readTexto },
  city: { coluna: "city", parse: readTexto },
  scheduled_date: { coluna: "scheduledDate", parse: (v) => instanteDaEntrada(v, "inicio") },
  started_at: { coluna: "startedAt", parse: (v) => instanteDaEntrada(v, "inicio") },
  finished_at: { coluna: "finishedAt", parse: (v) => instanteDaEntrada(v, "fim") },
  status: { coluna: "status", parse: Number },
  period: { coluna: "period", parse: readTexto },
  summary: { coluna: "summary", parse: readTexto },
  conclusion: { coluna: "conclusion", parse: readTexto },
  mot_update: { coluna: "motUpdate", parse: Boolean },
  mot_bug_fix: { coluna: "motBugFix", parse: Boolean },
  mot_training: { coluna: "motTraining", parse: Boolean },
  mot_improvement: { coluna: "motImprovement", parse: Boolean },
  mot_commercial: { coluna: "motCommercial", parse: Boolean },
  mot_other: { coluna: "motOther", parse: Boolean },
  mot_other_description: { coluna: "motOtherDescription", parse: readTexto },
  project_ids: { coluna: "projectIds", parse: readUnicos },
  module_ids: { coluna: "moduleIds", parse: readUnicos },
};

// Django API names that old clients still send on creation.
const APELIDOS: Record<string, string> = {
  technician: "technician_id",
  technician_2: "technician2_id",
  entity: "entity_id",
};

const withNomesAtuais = (corpo: Corpo): Corpo => {
  const faltantes = Object.entries(APELIDOS).filter(([antigo, atual]) => antigo in corpo && !(atual in corpo));
  return { ...corpo, ...Object.fromEntries(faltantes.map(([antigo, atual]) => [atual, corpo[antigo]])) };
};

const buildDados = (corpo: Corpo): Record<string, any> =>
  Object.fromEntries(
    Object.entries(CAMPOS)
      .filter(([nome]) => corpo[nome] !== undefined)
      .map(([nome, campo]) => [campo.coluna, campo.parse(corpo[nome])])
  );

// ── References (technician, entity, systems, features) ─────────────────

type Referencias = {
  technicianId?: string | null;
  technician2Id?: string | null;
  entityId?: string | null;
  projectIds?: string[];
  moduleIds?: string[];
};

async function findTecnicoErrors(workspaceId: string, merged: Referencias, alterados: Referencias) {
  const pedidos = (["technicianId", "technician2Id"] as const).filter((c) => alterados[c]);
  const ids = pedidos.map((c) => alterados[c] as string).filter((id) => UUID_RE.test(id));
  const membros = await dao.findMembrosAtivos(workspaceId, ids);
  const path = { technicianId: "technician_id", technician2Id: "technician2_id" } as const;
  const erros: VisitFieldError[] = pedidos
    .filter((c) => !membros.has(alterados[c] as string))
    .map((c) => ({ path: path[c], message: "Choose a technician who is part of the workspace." }));
  const repetido = !!merged.technician2Id && merged.technician2Id === merged.technicianId;
  return repetido ? [...erros, { path: "technician2_id", message: "The 2nd technician must be a different person." }] : erros;
}

async function findEntidadeErrors(workspaceId: string, alterados: Referencias): Promise<VisitFieldError[]> {
  if (!alterados.entityId) return [];
  const valida = UUID_RE.test(alterados.entityId) && (await dao.findEntidade(workspaceId, alterados.entityId));
  return valida ? [] : [{ path: "entity_id", message: "Entity not found." }];
}

async function findSistemaErrors(workspaceId: string, merged: Referencias, alterados: Referencias) {
  const erros: VisitFieldError[] = [];
  const projectIds = merged.projectIds ?? [];
  const validos = await dao.findProjetosDoEspaco(
    workspaceId,
    projectIds.filter((id) => UUID_RE.test(id))
  );
  if (alterados.projectIds && projectIds.some((id) => !validos.has(id))) {
    erros.push({ path: "project_ids", message: "System not found." });
  }
  const moduleIds = merged.moduleIds ?? [];
  if (!(alterados.moduleIds || alterados.projectIds) || !moduleIds.length) return erros;
  const modulos = await dao.findModulosDoEspaco(
    workspaceId,
    moduleIds.filter((id) => UUID_RE.test(id))
  );
  const doSistema = modulos.filter((m) => projectIds.includes(m.projectId));
  if (doSistema.length !== moduleIds.length) {
    erros.push({ path: "module_ids", message: "Choose features of the visit's systems." });
  }
  return erros;
}

async function requireReferencias(workspaceId: string, merged: Referencias, alterados: Referencias) {
  const erros = [
    ...(await findTecnicoErrors(workspaceId, merged, alterados)),
    ...(await findEntidadeErrors(workspaceId, alterados)),
    ...(await findSistemaErrors(workspaceId, merged, alterados)),
  ];
  if (erros.length) throw new VisitReferenceError(erros);
}

// ── Guardas ────────────────────────────────────────────────────────────────────

const buildActor = (ctx: VisitContext): VisitActor => ({
  userId: ctx.userId,
  canManageAll: roleCan(ctx.role, EProjectAction.VISIT_MANAGE_ALL),
});

const requirePermitido = (negativa: VisitDenial | null) => {
  if (negativa) throw new VisitError(negativa.message, negativa.status);
};

async function requireVisita(workspaceId: string, visitId: string) {
  const visita = UUID_RE.test(visitId) ? await dao.findVisita(workspaceId, visitId) : null;
  if (!visita) throw new VisitNotFoundError();
  return visita;
}

const readChamadosVinculados = (visita: { visitIssues: any[] }) =>
  visita.visitIssues.map((link) => ({
    codigo: buildCodigoDoChamado(link.issue),
    isOpen: isChamadoAberto(link.issue.state?.group),
  }));

function requireEncerravel(visitaMesclada: any) {
  const erros = findClosingErrors(visitaMesclada, readChamadosVinculados(visitaMesclada));
  if (erros.length) throw new VisitClosingError(erros);
}

// ── Leitura ────────────────────────────────────────────────────────────────────

async function serializeComDetalhes(visita: any) {
  return serializeVisit(visita, new Date(), await dao.findDetalhesDaVisita(visita));
}

export async function getVisita(workspaceId: string, visitId: string) {
  return serializeComDetalhes(await requireVisita(workspaceId, visitId));
}

export function listVisitas(workspaceId: string, query: VisitListQuery & { cursor?: string; per_page?: string }) {
  const agora = new Date();
  const where = buildVisitListWhere(workspaceId, query, agora);
  return paginate({
    query: (skip, take) => dao.listVisitas(where, skip, take),
    count: () => dao.countVisitas(where),
    cursor: query.cursor,
    perPage: query.per_page ? Number(query.per_page) : undefined,
    transform: (visitas) => visitas.map((v) => serializeVisit(v, agora)),
  });
}

// ── Contacts (entity contacts) ────────────────────────────────────────

/**
 * Replaces the contacts linked to the visit with the received list. The free
 * text `contacts` is not touched: the two coexist.
 */
async function syncResponsaveis(tx: Tx, visitId: string, workspaceId: string, contactIds: unknown) {
  const ids = Array.isArray(contactIds)
    ? [...new Set(contactIds.map(normalizeUuid).filter((id): id is string => !!id))]
    : [];
  // Without this check, a malformed id becomes a uuid syntax error in
  // Postgres: 500 instead of "bad request".
  if (ids.some((id) => !UUID_RE.test(id))) throw new VisitError("Invalid contact.", 400);
  if (!ids.length) {
    await tx.technicalVisitContact.deleteMany({ where: { visitId } });
    return;
  }
  const validos = await tx.entityContact.count({ where: { id: { in: ids }, workspaceId, deletedAt: null } });
  if (validos !== ids.length) throw new VisitError("Invalid contact.", 400);
  await tx.technicalVisitContact.deleteMany({ where: { visitId, contactId: { notIn: ids } } });
  await tx.technicalVisitContact.createMany({
    data: ids.map((contactId) => ({ visitId, contactId, workspaceId })),
    skipDuplicates: true,
  });
}

// ── Creation ────────────────────────────────────────────────────────────────────

async function requireChamados(workspaceId: string, issueIds: string[]) {
  const validos = issueIds.filter((id) => UUID_RE.test(id));
  const chamados = await dao.findChamadosDoEspaco(workspaceId, validos);
  if (chamados.length === issueIds.length) return chamados;
  throw new VisitReferenceError([{ path: "issue_ids", message: "Ticket not found." }]);
}

const readCidadeDaEntidade = async (workspaceId: string, entityId: string | null | undefined) =>
  entityId && UUID_RE.test(entityId) ? ((await dao.findEntidade(workspaceId, entityId))?.city ?? null) : null;

/**
 * A visit opened from a ticket inherits its entity and system, as
 * in the SAC. The city comes from the entity when nobody typed another.
 */
async function buildPadroesDaCriacao(ctx: VisitContext, dados: Record<string, any>, chamados: any[]) {
  const entityId = dados.entityId ?? chamados.find((c) => c.entityId)?.entityId ?? null;
  const projectIds = dados.projectIds ?? [...new Set(chamados.map((c) => c.projectId))];
  const city = dados.city?.trim() ? dados.city : await readCidadeDaEntidade(ctx.workspaceId, entityId);
  return { technicianId: dados.technicianId ?? ctx.userId, entityId, projectIds, city };
}

export async function createVisita(ctx: VisitContext, corpoRecebido: Corpo) {
  const corpo = withNomesAtuais(corpoRecebido);
  const dados = buildDados(corpo);
  const issueIds = readUnicos(corpo.issue_ids);
  const chamados = await requireChamados(ctx.workspaceId, issueIds);
  const padroes = await buildPadroesDaCriacao(ctx, dados, chamados);
  const merged = { ...dados, ...padroes };
  await requireReferencias(ctx.workspaceId, merged, merged);

  const visita = await prisma.$transaction(async (tx: Tx) => {
    const criada = await tx.technicalVisit.create({
      data: {
        ...merged,
        workspaceId: ctx.workspaceId,
        createdById: ctx.userId,
        status: dados.status ?? VISIT_STATUS.AGENDADA,
        visitNumber: await dao.nextVisitNumber(tx, ctx.workspaceId, new Date()),
        legacyId: typeof corpo.legacy_id === "number" ? corpo.legacy_id : null,
      },
    });
    if (issueIds.length) await dao.createVinculos(tx, criada.id, issueIds);
    if (corpo.contact_ids !== undefined) await syncResponsaveis(tx, criada.id, ctx.workspaceId, corpo.contact_ids);
    const completa = await dao.findVisitaNaTransacao(tx, criada.id);
    if (requiresClosingCheck(completa.status)) requireEncerravel(completa);
    return completa;
  });
  return serializeComDetalhes(visita);
}

// ── Editing ─────────────────────────────────────────────────────────────────────

/** Effects of the status change that do not depend on who asks. */
function applyEfeitosDaSituacao(dados: Record<string, any>, atual: any) {
  const iniciou = dados.status === VISIT_STATUS.EM_ANDAMENTO && !dados.startedAt && !atual.startedAt;
  if (iniciou) dados.startedAt = new Date();
  // On completion, the end is NOT filled with "now": the report asks for the real
  // departure time, and inventing it would make the closing lock always pass.
}

async function applyCidadeDaNovaEntidade(ctx: VisitContext, dados: Record<string, any>, corpo: Corpo, atual: any) {
  const trocouEntidade = dados.entityId && dados.entityId !== atual.entityId && corpo.city === undefined;
  if (trocouEntidade) dados.city = await readCidadeDaEntidade(ctx.workspaceId, dados.entityId);
}

const isEntrandoEmEncerramento = (dados: Record<string, any>, atual: any) =>
  dados.status !== undefined && dados.status !== atual.status && requiresClosingCheck(dados.status);

export async function updateVisita(ctx: VisitContext, visitId: string, corpo: Corpo) {
  const atual = await requireVisita(ctx.workspaceId, visitId);
  requirePermitido(findVisitDenial(corpo, atual, buildActor(ctx)));
  const dados = buildDados(corpo);
  applyEfeitosDaSituacao(dados, atual);
  await applyCidadeDaNovaEntidade(ctx, dados, corpo, atual);
  const merged = { ...atual, ...dados };
  await requireReferencias(
    ctx.workspaceId,
    { ...merged, projectIds: dao.readIds(merged.projectIds), moduleIds: dao.readIds(merged.moduleIds) },
    dados
  );
  if (isEntrandoEmEncerramento(dados, atual)) requireEncerravel(merged);

  const visita = await prisma.$transaction(async (tx: Tx) => {
    await tx.technicalVisit.update({ where: { id: visitId }, data: dados });
    if (corpo.contact_ids !== undefined) await syncResponsaveis(tx, visitId, ctx.workspaceId, corpo.contact_ids);
    return dao.findVisitaNaTransacao(tx, visitId);
  });
  return serializeComDetalhes(visita);
}

export async function deleteVisita(workspaceId: string, visitId: string) {
  await requireVisita(workspaceId, visitId);
  await prisma.technicalVisit.update({ where: { id: visitId }, data: { deletedAt: new Date() } });
}

// ── Chamados vinculados ────────────────────────────────────────────────────────

async function requireRelatorioEditavel(ctx: VisitContext, visitId: string) {
  const visita = await requireVisita(ctx.workspaceId, visitId);
  requirePermitido(findReportDenial(visita, buildActor(ctx)));
  return visita;
}

export async function linkChamado(ctx: VisitContext, visitId: string, issueId: unknown) {
  await requireRelatorioEditavel(ctx, visitId);
  const id = normalizeUuid(issueId);
  const [chamado] = id && UUID_RE.test(id) ? await dao.findChamadosDoEspaco(ctx.workspaceId, [id]) : [];
  if (!chamado) throw new VisitError("Ticket not found.", 404);
  if (await dao.findVinculo(visitId, chamado.id)) throw new VisitError("Ticket already linked to this visit.", 409);
  await prisma.$transaction((tx: Tx) => dao.createVinculos(tx, visitId, [chamado.id]));
  return getVisita(ctx.workspaceId, visitId);
}

export async function unlinkChamado(ctx: VisitContext, visitId: string, issueId: string) {
  await requireRelatorioEditavel(ctx, visitId);
  const vinculo = UUID_RE.test(issueId) ? await dao.findVinculo(visitId, issueId) : null;
  if (!vinculo) throw new VisitError("Ticket not linked to this visit.", 404);
  await dao.removeVinculo(vinculo.id);
}

// ── Report attachment ─────────────────────────────────────────────────────────

function requireArquivo(arquivo: unknown): File {
  const erro = (message: string) => new VisitReferenceError([{ path: "file", message }]);
  if (!(arquivo instanceof Blob)) throw erro("Choose a file.");
  if (!arquivo.size) throw erro("The file is empty.");
  if (arquivo.size > TAMANHO_MAXIMO_DO_ANEXO) throw erro("The file exceeds 25 MB.");
  return arquivo as File;
}

/**
 * Saves the attachment. In the "Aguardando Assinatura" status the attachment is the
 * signed report and completes the visit; if the visit cannot close yet, the file
 * is not even saved (otherwise a "signed" one would be left hanging on an open visit).
 */
export async function addAnexo(ctx: VisitContext, visitId: string, arquivoRecebido: unknown) {
  const visita = await requireRelatorioEditavel(ctx, visitId);
  const arquivo = requireArquivo(arquivoRecebido);
  const concluiAoAnexar = visita.status === VISIT_STATUS.AGUARDANDO_ASSINATURA;
  if (concluiAoAnexar) requireEncerravel(visita);

  const id = randomUUID();
  const asset = `visits/${visitId}/${id}`;
  await saveAsset(asset, arquivo);
  await dao.createAnexo({
    id,
    workspaceId: ctx.workspaceId,
    visitId,
    asset,
    nome: arquivo.name || "arquivo",
    tipo: arquivo.type || "application/octet-stream",
    tamanho: arquivo.size,
    enviadoPor: ctx.userId,
  });
  if (concluiAoAnexar) {
    await prisma.technicalVisit.update({ where: { id: visitId }, data: { status: VISIT_STATUS.CONCLUIDA } });
  }
  return getVisita(ctx.workspaceId, visitId);
}

export async function readAnexo(workspaceId: string, visitId: string, anexoId: string) {
  await requireVisita(workspaceId, visitId);
  const anexo = UUID_RE.test(anexoId) ? await dao.findAnexo(visitId, anexoId) : null;
  // A SAC attachment the importer could not download has a record, but no binary.
  const resposta = anexo ? await serveAsset(anexo.asset, anexo.mimeType) : null;
  if (!anexo || !resposta) throw new VisitError("File not found.", 404);
  const nome = ((anexo.attributes ?? {}) as Record<string, unknown>).name as string | undefined;
  return { resposta, nome: nome ?? "arquivo" };
}

export async function removeAnexo(ctx: VisitContext, visitId: string, anexoId: string) {
  await requireRelatorioEditavel(ctx, visitId);
  const anexo = UUID_RE.test(anexoId) ? await dao.findAnexo(visitId, anexoId) : null;
  if (!anexo) throw new VisitError("File not found.", 404);
  await dao.removeAnexo(anexo.id);
}
