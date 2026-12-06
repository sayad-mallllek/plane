/**
 * Agent actions on an open conversation: sending the remote access
 * key, pausing/resuming the unanswered-customer alert and setting entity,
 * system and requester during the conversation. Every action checks that the conversation
 * belongs to the URL space (the chat `workspaceId` is the slug).
 */

import prisma from "@db";
import { parseCadastro, type MudancaDoCadastro } from "@/atendente/cadastro-regras";
import { TIPO_CHAVE, parseChave } from "@/atendente/chave";
import { AtendenteError, AtendimentoNaoEncontradoError, CamposInvalidosError, requireValid } from "@/atendente/errors";
import { findEntidadeDoEspaco, type EntidadeDoEspaco } from "@/atendente/plane.dao";
import { findProjetoDoEspaco, type ProjetoDoEspaco } from "@/ligacoes/ligacoes.dao";
import { erro, type CampoComErro } from "@/ligacoes/payload";
import { serializeMessage } from "@/messages";
import { deliverOutbound } from "@/outbound";
import { findResponsavelPorId, type Responsavel } from "@/responsaveis";
import { serializeSession, withoutAvaliacao } from "@/sessoes";
import { sendToWorkspace } from "@/ws/hub";

type Sessao = NonNullable<Awaited<ReturnType<typeof prisma.chatSession.findFirst>>>;

export async function requireSessao(slug: string, id: string): Promise<Sessao> {
  const sessao = await prisma.chatSession.findFirst({ where: { id, workspaceId: slug } });
  if (!sessao) throw new AtendimentoNaoEncontradoError();
  return sessao;
}

const serializeParaEquipe = (s: Sessao) => withoutAvaliacao(serializeSession(s));

// ── Remote access key ─────────────────────────────────────────────────────────

export async function sendChave(slug: string, id: string, userId: string, body: unknown) {
  const chave = requireValid(parseChave(body));
  const sessao = await requireSessao(slug, id);
  if (sessao.status === "closed") throw new AtendenteError("This conversation has already been closed.", 409);
  const mensagem = await deliverOutbound(sessao, {
    sender: "attendant",
    type: TIPO_CHAVE,
    text: chave,
    senderUserId: userId,
  });
  return serializeMessage(mensagem, { full: true });
}

// ── Unanswered-customer alert ─────────────────────────────────────────────────

export async function changeAlerta(slug: string, id: string, pausar: boolean) {
  await requireSessao(slug, id);
  const sessao = await prisma.chatSession.update({
    where: { id },
    data: { slaAlertPausedAt: pausar ? new Date() : null },
  });
  return serializeParaEquipe(sessao);
}

// ── Entity, system and requester ──────────────────────────────────────────────

const serializeResponsavel = (r: Responsavel) => ({
  id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  photo: r.photo,
  entity_id: r.entityId,
  entity_name: r.entityName,
});

export async function readCadastro(slug: string, id: string) {
  const sessao = await requireSessao(slug, id);
  const [entidade, responsavel] = await Promise.all([
    sessao.entityId ? findEntidadeDoEspaco(slug, sessao.entityId) : null,
    sessao.entityContactId ? findResponsavelPorId(slug, sessao.entityContactId) : null,
  ]);
  return {
    session: serializeParaEquipe(sessao),
    entity: entidade,
    project: sessao.projectId
      ? { id: sessao.projectId, identifier: sessao.projectIdentifier, name: sessao.projectName }
      : null,
    responsavel: responsavel ? serializeResponsavel(responsavel) : null,
  };
}

type Encontrados = {
  entidade: EntidadeDoEspaco | null;
  projeto: ProjetoDoEspaco | null;
  responsavel: Responsavel | null;
};

async function findReferencias(slug: string, m: MudancaDoCadastro): Promise<Encontrados> {
  const [entidade, projeto, responsavel] = await Promise.all([
    m.entityId ? findEntidadeDoEspaco(slug, m.entityId) : null,
    m.projectId ? findProjetoDoEspaco(slug, m.projectId) : null,
    m.entityContactId ? findResponsavelPorId(slug, m.entityContactId) : null,
  ]);
  return { entidade, projeto, responsavel };
}

/** A well-formed id that does not belong to this space comes back on the field, like an invalid format. */
function requireEncontrados(m: MudancaDoCadastro, achados: Encontrados) {
  const errors: CampoComErro[] = [
    m.entityId && !achados.entidade ? erro("entity_id", "Entity not found in this space.") : null,
    m.projectId && !achados.projeto ? erro("project_id", "System not found in this space.") : null,
    m.entityContactId && !achados.responsavel
      ? erro("entity_contact_id", "Requester not found in this space.")
      : null,
  ].filter((e): e is CampoComErro => e !== null);
  if (errors.length) throw new CamposInvalidosError(errors);
}

const buildProjeto = (p: ProjetoDoEspaco | null) => ({
  projectId: p?.id ?? null,
  projectIdentifier: p?.identifier ?? null,
  projectName: p?.name ?? null,
});

/**
 * The requester belongs to an entity: choosing one already sets the entity, unless
 * the agent chose another in the same save.
 */
const buildMudanca = (m: MudancaDoCadastro, e: Encontrados) => ({
  ...(e.responsavel?.entityId ? { entityId: e.responsavel.entityId } : {}),
  ...("entityId" in m ? { entityId: m.entityId ?? null } : {}),
  ...("projectId" in m ? buildProjeto(e.projeto) : {}),
  ...("entityContactId" in m ? { entityContactId: m.entityContactId ?? null } : {}),
});

export async function updateCadastro(slug: string, id: string, body: unknown) {
  const mudanca = requireValid(parseCadastro(body));
  await requireSessao(slug, id);
  const encontrados = await findReferencias(slug, mudanca);
  requireEncontrados(mudanca, encontrados);
  await prisma.chatSession.update({ where: { id }, data: buildMudanca(mudanca, encontrados) });
  sendToWorkspace(slug, { type: "session.activity", session_id: id });
  return readCadastro(slug, id);
}
