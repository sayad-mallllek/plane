/**
 * What the agent reports when closing (`popChatAt_fimchatmot.php` of the
 * SAC): which system the support was for, the entity (required), the reason
 * type, the feature (system module, the old "system menu"), the
 * note and who the person on the other end was.
 *
 * The record is created here because it is the only moment when the agent has
 * the information fresh — afterwards nobody comes back to complete it. And it is created in
 * `entity_contacts` (Requesters), not in a parallel record: it is the same
 * record that the technical visit and the entity use.
 *
 * The chat `Contact` keeps existing and being updated — it is the phone
 * conversation history, not the customer record.
 */

import prisma from "@db";
import { CAUSA_DO_FIM } from "@/ciclo-de-vida/abandono";
import { closeAtendimento } from "@/ciclo-de-vida/encerrar";
import { parseCatalogoDeMotivos, validateEncerramento } from "@/ciclo-de-vida/encerramento-regras";
import { findResponsavelPorId, saveResponsavel, workspaceIdDoSlug, type Responsavel } from "@/responsaveis";

export type CadastroDoEncerramento = {
  /** Existing requester chosen by the agent in the search. */
  contact_id?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  entity_id?: string | null;
  type_id?: string | null;
};

export type DadosDoEncerramento = {
  project_id?: string | null;
  contact?: CadastroDoEncerramento | null;
  entity_id?: string | null;
  /** Reason type label, from the catalog in BotConfig.closeReasons. */
  motivo?: string | null;
  /** Feature: module of the system served. */
  module_id?: string | null;
  note?: string | null;
};

/** Business error on closing, with the HTTP status the route returns. */
export class EncerramentoError extends Error {
  constructor(
    message: string,
    readonly status = 422
  ) {
    super(message);
    this.name = new.target.name;
  }
}

const LIMITE_DA_OBSERVACAO = 2000;

type Sessao = {
  id: string;
  workspaceId: string;
  contactId: string | null;
  clientPhone: string | null;
  clientEmail: string | null;
  entityContactId: string | null;
  entityId: string | null;
  projectId: string | null;
  status: string;
};

async function readSessao(sessionId: string): Promise<Sessao> {
  const sessao = await prisma.chatSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      workspaceId: true,
      contactId: true,
      clientPhone: true,
      clientEmail: true,
      entityContactId: true,
      entityId: true,
      projectId: true,
      status: true,
    },
  });
  if (!sessao) throw new EncerramentoError("Conversation not found.", 404);
  if (sessao.status === "closed") throw new EncerramentoError("This conversation has already been closed.", 409);
  return sessao;
}

/** The chat history follows the record, so the list shows the right name. */
async function updateHistoricoDoChat(contactId: string | null, responsavel: Responsavel) {
  if (!contactId) return;
  await prisma.contact.update({
    where: { id: contactId },
    data: {
      name: responsavel.name,
      ...(responsavel.email ? { email: responsavel.email } : {}),
      ...(responsavel.entityId ? { entityId: responsavel.entityId } : {}),
    },
  });
}

async function saveResponsavelDaSessao(
  sessao: Sessao,
  cadastro: CadastroDoEncerramento | null | undefined,
  atendenteId?: string | null
) {
  if (!cadastro) return null;
  const responsavel = await saveResponsavel(
    sessao.workspaceId,
    {
      id: cadastro.contact_id ?? sessao.entityContactId ?? null,
      name: cadastro.name ?? null,
      // The contact the customer gave in the pre-chat completes the record.
      email: cadastro.email ?? sessao.clientEmail ?? null,
      phone: cadastro.phone ?? sessao.clientPhone ?? null,
      entityId: cadastro.entity_id ?? null,
      typeId: cadastro.type_id ?? null,
    },
    atendenteId
  );
  if (!responsavel) return null;
  // The history before the link: whoever waits for the link to appear (the list, the
  // tests) already finds the chat contact with the new name.
  await updateHistoricoDoChat(sessao.contactId, responsavel);
  await prisma.chatSession.updateMany({
    where: { id: sessao.id },
    data: { entityContactId: responsavel.id, clientName: responsavel.name },
  });
  return responsavel;
}

/**
 * Only the record of who was on the other end, without classifying or closing: the
 * call completion (src/ligacoes) closes on its own.
 */
export async function saveContatoDoAtendimento(
  sessionId: string,
  cadastro: CadastroDoEncerramento,
  atendenteId?: string | null
): Promise<Responsavel | null> {
  return saveResponsavelDaSessao(await readSessao(sessionId), cadastro, atendenteId);
}

/** Does the entity exist IN THIS space? An id from another space does not enter the record. */
async function hasEntidade(slug: string, entityId: string): Promise<boolean> {
  const workspaceId = await workspaceIdDoSlug(slug);
  if (!workspaceId) return false;
  const linhas = (await prisma.$queryRaw`
    SELECT 1 FROM entities WHERE id::text = ${entityId} AND workspace_id::text = ${workspaceId} AND deleted_at IS NULL LIMIT 1
  `) as unknown[];
  return linhas.length > 0;
}

/** The module must belong to the served system: it is the feature OF THAT system. */
async function readModulo(moduleId: string, projectId: string | null): Promise<string> {
  const linhas = (await prisma.$queryRaw`
    SELECT name FROM modules
     WHERE id::text = ${moduleId} AND project_id::text = ${projectId ?? ""} AND deleted_at IS NULL
     LIMIT 1`) as Array<{ name: string }>;
  const modulo = linhas[0];
  if (!modulo) throw new EncerramentoError("The feature does not belong to the served system.");
  return modulo.name;
}

/**
 * Name and abbreviation of the system: the report by system reads `project_name`, and storing
 * only the id left the conversation classified without appearing in the report.
 */
async function readSistema(slug: string, projectId: string) {
  const linhas = (await prisma.$queryRaw`
    SELECT p.id::text AS id, p.identifier, p.name
      FROM projects p JOIN workspaces w ON w.id = p.workspace_id
     WHERE w.slug = ${slug} AND p.id::text = ${projectId} AND p.deleted_at IS NULL
     LIMIT 1`) as Array<{ id: string; identifier: string; name: string }>;
  const sistema = linhas[0];
  if (!sistema) throw new EncerramentoError("System not found.");
  return { projectId: sistema.id, projectIdentifier: sistema.identifier, projectName: sistema.name };
}

/**
 * The entity of the already known contact: whoever the bot identified by phone,
 * or whoever the agent chose in the search, already belongs to an entity. Asking again
 * would be rework.
 */
async function readEntidadeDoContato(slug: string, contactId: string | null | undefined): Promise<string | null> {
  if (!contactId) return null;
  return (await findResponsavelPorId(slug, contactId))?.entityId ?? null;
}

async function readCatalogo(workspaceId: string) {
  const cfg = await prisma.botConfig.findUnique({ where: { workspaceId }, select: { closeReasons: true } });
  return parseCatalogoDeMotivos(cfg?.closeReasons ?? []);
}

const readTexto = (valor: unknown): string | null =>
  typeof valor === "string" && valor.trim() ? valor.trim().slice(0, LIMITE_DA_OBSERVACAO) : null;

/**
 * Validates, stores the classification and the record, and only then closes: the
 * closing message goes out right after and the data must already exist when it does.
 * Nothing is stored if validation refuses.
 */
export async function closeWithEncerramento(
  sessionId: string,
  dados: DadosDoEncerramento,
  atendenteId?: string | null
) {
  const sessao = await readSessao(sessionId);
  const projectId = dados.project_id || sessao.projectId;
  const motivo = readTexto(dados.motivo);
  const entidadeInformada = dados.entity_id || dados.contact?.entity_id || null;

  const entidadeConhecida =
    sessao.entityId ??
    (await readEntidadeDoContato(sessao.workspaceId, dados.contact?.contact_id ?? sessao.entityContactId));

  const erro = validateEncerramento({
    entityId: entidadeInformada ?? entidadeConhecida,
    motivo,
    catalogo: await readCatalogo(sessao.workspaceId),
  });
  if (erro) throw new EncerramentoError(erro);
  if (entidadeInformada && !(await hasEntidade(sessao.workspaceId, entidadeInformada)))
    throw new EncerramentoError("Entity not found.");
  const sistema = dados.project_id ? await readSistema(sessao.workspaceId, dados.project_id) : {};
  const nomeDoModulo = dados.module_id ? await readModulo(dados.module_id, projectId) : null;

  const responsavel = await saveResponsavelDaSessao(sessao, dados.contact, atendenteId);
  await prisma.chatSession.updateMany({
    where: { id: sessionId },
    data: {
      ...sistema,
      entityId: entidadeInformada ?? responsavel?.entityId ?? entidadeConhecida,
      closeReason: motivo,
      closeModuleId: dados.module_id || null,
      closeModuleName: nomeDoModulo,
      closeNote: readTexto(dados.note),
    },
  });
  return closeAtendimento({ sessionId, causa: CAUSA_DO_FIM.ATENDENTE, closedById: atendenteId ?? null });
}
