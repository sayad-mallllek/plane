/**
 * Building the ticket context sent to the model.
 *
 * The model is a requirements-gathering specialist: without knowing which
 * project, which entity and what has already been said in the ticket, it can only
 * repeat platitudes. Here we gather title, description, recent comments,
 * type (fix/improvement), project, entity, priority, due date and the text
 * extracted from attachments.
 *
 * Type, entity, priority and due date are **modal selectors**, not text:
 * sending them filled in is what keeps the checklist from demanding from the description
 * information that is already in the adjacent field.
 *
 * Two sources, one order: the **saved ticket wins**; what the screen reported
 * is a fallback, because at creation the ticket does not exist in the database yet. The
 * exception is `tipo`, which the screen infers from the label chosen on the spot and which
 * therefore wins when given (see `tipoDoChamado`).
 *
 * Nothing here throws: an incomplete context still yields a suggestion, so each part
 * that fails is silently omitted.
 */

import prisma from "@db";
import type {ConfigIaRequisitos} from "@modules/ia-requisitos/config";
import {extrairTextoDeImagem} from "@modules/ia-requisitos/ocr";
import type {AnexoIa, CampoIa, ContextoIa} from "@modules/ia-requisitos/tipos";
import {rotuloDePrioridade} from "@utils/prioridade";
import {serveAsset} from "@utils/storage";

/** Latest comments sent, in chronological order. */
const MAX_COMENTARIOS = 5;
/** Attachments with OCR per call — each one costs a trip to the worker within the budget. */
const MAX_ANEXOS = 3;
/** Above this, OCR is not worth the time (contract: 2 s ceiling in total). */
const MAX_BYTES_OCR = 5 * 1024 * 1024;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What from the saved ticket enters the context, per field being edited (contract).
 * Sending back what the person is typing only confuses the model — the text
 * being edited already travels in `texto_atual`.
 */
const PARTES_POR_CAMPO: Record<CampoIa, {titulo: boolean; descricao: boolean}> = {
  titulo: {titulo: false, descricao: false},
  descricao: {titulo: true, descricao: false},
  comentario: {titulo: true, descricao: true},
};

/** Default fork labels that classify the ticket (see utils/project-defaults). */
const TIPO_POR_ROTULO: Record<string, string> = {
  correcao: "correcao",
  melhoria: "melhoria",
  duvida: "duvida",
};

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

/**
 * Editor HTML -> text, with ONE LINE PER BLOCK.
 *
 * The previous version replaced every tag with a space and then collapsed `\s+`: the
 * whole ticket arrived on a single line. The AI checklist reads sections, numbered
 * steps and GIVEN/WHEN/THEN (DADO/QUANDO/ENTÃO) criteria per line, and without them the author's five
 * criteria became one — the exception scenario, which requires two, became
 * unreachable. End of paragraph, list item, heading and `<br>` become a
 * line break; the rest of the tags still become a space.
 */
const FIM_DE_BLOCO = /<\/(?:p|div|li|h[1-6]|tr|blockquote|pre)>|<br\s*\/?>/gi;

function semHtml(html: string): string {
  return html
    .replace(FIM_DE_BLOCO, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * What the screen knows and the database does not yet: in the new-ticket modal the title and
 * description exist only in the browser. It enters as a FALLBACK — the saved record
 * always wins — and goes through the same size ceilings as the rest.
 */
export type ContextoInformado = {
  projeto?: unknown;
  entidade?: unknown;
  titulo?: unknown;
  descricao?: unknown;
  comentarios?: unknown;
  tipo?: unknown;
  /** Database key (`urgent`) or the already translated label (`Urgente`). */
  prioridade?: unknown;
  /** The due date chosen in the modal; any form that `Date` can read. */
  prazo?: unknown;
};

export type PedidoDeContexto = {
  workspaceId: string;
  /**
   * The ticket's project. It is `null` when the caller does not know which project
   * it is in — the comment box's "Improve with AI", for example, sends only the
   * text. Without a project there is nothing to look up in the database and the context comes entirely from
   * what the screen reported.
   */
  projectId: string | null;
  issueId?: string | null;
  /** Type reported by the screen when the ticket does not even exist yet. */
  tipo?: string | null;
  /** Entity reported by the screen when the ticket does not even exist yet. */
  entityId?: string | null;
  /** Context the screen already has at hand, used as a fallback. */
  informado?: ContextoInformado | null;
  campo: CampoIa;
  cfg: ConfigIaRequisitos;
};

/** Ceilings per field: what comes from the screen is user data going outward. */
const LIMITE = {nome: 200, titulo: 500, descricao: 5000, comentario: 2000} as const;

function textoInformado(valor: unknown, limite: number): string | null {
  if (typeof valor !== "string") return null;
  const limpo = valor.trim();
  return limpo ? limpo.slice(0, limite) : null;
}

/**
 * A date in ISO 8601, or `null` when it cannot be read.
 *
 * The modal sends `"2026-09-30"`, the database sends a `Date` — both become the same
 * instant in UTC, and anything that is not a date comes out as absent instead of
 * becoming "Invalid Date" in the middle of the context.
 */
function dataInformada(valor: unknown): string | null {
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor.toISOString();
  if (typeof valor !== "string" || !valor.trim()) return null;
  const data = new Date(valor.trim());
  return Number.isNaN(data.getTime()) ? null : data.toISOString();
}

function comentariosInformados(valor: unknown): string[] {
  if (!Array.isArray(valor)) return [];
  return valor
    .map((c) => textoInformado(c, LIMITE.comentario))
    .filter((c): c is string => Boolean(c))
    .slice(-MAX_COMENTARIOS);
}

/**
 * Project of an existing ticket. The comment box knows which ticket it is
 * in, not always which project — and permission is per project.
 */
export async function projetoDoChamado(workspaceId: string, issueId: string): Promise<string | null> {
  const chamado = await prisma.issue.findFirst({
    where: {id: issueId, workspaceId, deletedAt: null},
    select: {projectId: true},
  });
  return chamado?.projectId ?? null;
}

/** File name as the user sees it, with the id as a last resort. */
function nomeDoAnexo(anexo: {id: string; asset: string; attributes: unknown}): string {
  const nome = (anexo.attributes as any)?.name;
  if (typeof nome === "string" && nome.trim()) return nome.trim();
  return anexo.asset.split("/").pop() || anexo.id;
}

/**
 * The attachment binary. `IssueAttachment.asset` holds the `FileAsset` id in the
 * current flow and the old path in migrated records — both forms are
 * accepted, as in the legacy asset routes.
 */
async function conteudoDoAnexo(chaveOuId: string): Promise<{blob: Blob; tipo: string} | null> {
  const alternativas: any[] = [{asset: {endsWith: chaveOuId}}];
  if (UUID_RE.test(chaveOuId)) alternativas.unshift({id: chaveOuId});

  const arquivo = await prisma.fileAsset.findFirst({where: {OR: alternativas, isDeleted: false}});
  if (!arquivo) return null;
  if (arquivo.size > MAX_BYTES_OCR) return null;

  // The storage key is the asset id (see utils/storage and modules/asset).
  const resposta = await serveAsset(arquivo.id, arquivo.mimeType);
  if (!resposta) return null;
  return {blob: await resposta.blob(), tipo: arquivo.mimeType ?? ""};
}

/**
 * Attachments with the extracted text. The model is text-only: the error message usually
 * is in the screenshot, so without OCR the attachment adds nothing.
 * The OCRs run in parallel to fit the time budget.
 */
async function carregarAnexos(cfg: ConfigIaRequisitos, issueId: string): Promise<AnexoIa[]> {
  const anexos = await prisma.issueAttachment.findMany({
    where: {issueId, deletedAt: null},
    orderBy: {createdAt: "desc"},
    take: MAX_ANEXOS,
  });

  return Promise.all(
    anexos.map(async (anexo) => {
      const nome = nomeDoAnexo(anexo);
      try {
        const arquivo = await conteudoDoAnexo(anexo.asset);
        if (!arquivo || !arquivo.tipo.startsWith("image/")) return {nome, texto_extraido: ""};
        return {nome, texto_extraido: await extrairTextoDeImagem(cfg, {nome, tipo: arquivo.tipo, conteudo: arquivo.blob})};
      } catch (e: any) {
        console.warn(`[ia-requisitos] attachment "${nome}" ended up without extracted text:`, e?.message ?? e);
        return {nome, texto_extraido: ""};
      }
    }),
  );
}

/** Ticket type: the one reported by the screen wins; otherwise it comes from the item's labels. */
function tipoDoChamado(informado: string | null | undefined, rotulos: string[]): string | null {
  const explicito = TIPO_POR_ROTULO[normalizar(informado ?? "")];
  if (explicito) return explicito;
  for (const rotulo of rotulos) {
    const derivado = TIPO_POR_ROTULO[normalizar(rotulo)];
    if (derivado) return derivado;
  }
  return null;
}

export async function montarContexto(pedido: PedidoDeContexto): Promise<ContextoIa> {
  const partes = PARTES_POR_CAMPO[pedido.campo];

  const projeto = pedido.projectId
    ? await prisma.project.findFirst({
        where: {id: pedido.projectId, workspaceId: pedido.workspaceId, deletedAt: null},
        select: {name: true},
      })
    : null;

  const chamado = pedido.issueId && pedido.projectId
    ? await prisma.issue.findFirst({
        where: {id: pedido.issueId, projectId: pedido.projectId, workspaceId: pedido.workspaceId, deletedAt: null},
        select: {
          id: true,
          name: true,
          descriptionStripped: true,
          descriptionHtml: true,
          // The modal's structured fields: they are what spare the text from
          // repeating entity, priority and due date.
          priority: true,
          targetDate: true,
          entity: {select: {name: true}},
          labels: {select: {label: {select: {name: true}}}},
        },
      })
    : null;

  const entidadeInformada = pedido.entityId
    ? await prisma.entity.findFirst({
        where: {id: pedido.entityId, workspaceId: pedido.workspaceId, deletedAt: null},
        select: {name: true},
      })
    : null;

  const comentarios = chamado
    ? (
        await prisma.issueComment.findMany({
          where: {issueId: chamado.id, deletedAt: null},
          orderBy: {createdAt: "desc"},
          take: MAX_COMENTARIOS,
          select: {commentStripped: true, commentHtml: true},
        })
      )
        .reverse()
        .map((c) => c.commentStripped?.trim() || semHtml(c.commentHtml ?? ""))
        .filter(Boolean)
    : [];

  const anexos = chamado ? await carregarAnexos(pedido.cfg, chamado.id) : [];
  const rotulos = chamado?.labels.map((l) => l.label.name) ?? [];
  const daTela = pedido.informado ?? {};

  const contexto: ContextoIa = {
    tipo: tipoDoChamado(pedido.tipo ?? textoInformado(daTela.tipo, LIMITE.nome), rotulos),
    projeto: projeto?.name ?? textoInformado(daTela.projeto, LIMITE.nome),
    entidade: chamado?.entity?.name ?? entidadeInformada?.name ?? textoInformado(daTela.entidade, LIMITE.nome),
    // Structured fields: the stored value always wins when it exists, and what the
    // screen reported is a fallback — same as title and description. In
    // practice the priority always comes from the database when there is a ticket (the column
    // defaults to `none`); the due date only when someone has already chosen it.
    prioridade: rotuloDePrioridade(chamado?.priority) ?? rotuloDePrioridade(daTela.prioridade),
    prazo: dataInformada(chamado?.targetDate) ?? dataInformada(daTela.prazo),
    comentarios: comentarios.length ? comentarios : comentariosInformados(daTela.comentarios),
    anexos,
  };

  // From the saved ticket when it exists; from what is on the screen while it does not.
  if (partes.titulo) {
    const titulo = chamado?.name?.trim() || textoInformado(daTela.titulo, LIMITE.titulo);
    if (titulo) contexto.titulo = titulo;
  }
  if (partes.descricao) {
    const salva = chamado ? chamado.descriptionStripped?.trim() || semHtml(chamado.descriptionHtml ?? "") : "";
    const descricao = salva || textoInformado(daTela.descricao, LIMITE.descricao);
    if (descricao) contexto.descricao = descricao;
  }

  return contexto;
}
