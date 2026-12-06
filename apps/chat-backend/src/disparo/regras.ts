/**
 * Pure rules for bulk messaging: destination phone, list without repeats,
 * send pace, reading what arrives in the routes and run summary.
 * Does not read the database or call the provider.
 */

import { telefoneWithDdi } from "@/responsaveis";
import {
  asCorpo,
  erro,
  finish,
  isBlank,
  isUuid,
  readText,
  type CampoComErro,
  type Resultado,
} from "@/ligacoes/payload";

export const DISPARO_ITEM_STATUS = {
  PENDENTE: "pendente",
  PROCESSANDO: "processando",
  ENVIADO: "enviado",
  FALHOU: "falhou",
  CANCELADO: "cancelado",
} as const;
export type DisparoItemStatus = (typeof DISPARO_ITEM_STATUS)[keyof typeof DISPARO_ITEM_STATUS];

export const DISPARO_EXECUCAO_STATUS = {
  EM_ANDAMENTO: "em_andamento",
  CONCLUIDA: "concluida",
  CANCELADA: "cancelada",
} as const;
export type DisparoExecucaoStatus = (typeof DISPARO_EXECUCAO_STATUS)[keyof typeof DISPARO_EXECUCAO_STATUS];

export const RITMO = { PADRAO: 20, MIN: 1, MAX: 60 } as const;

const TITULO_MAX = 200;
const TEXTO_MAX = 4000;
export const ARQUIVO_MAX_BYTES = 10 * 1024 * 1024;

// ── Telefone ──────────────────────────────────────────────────────────────────

const PRIMEIRO_DIGITO_DE_CELULAR = new Set(["6", "7", "8", "9"]);

/**
 * Destination number in the format WhatsApp delivers: 55 + area code + number, with
 * the ninth digit on mobile. The record inherited from the SAC has the same mobile with and
 * without the 9; without adding it here, the same person would receive twice. Landline
 * (starts with 2 to 5) stays as it is. Anything that is not a Brazilian phone returns `null`.
 */
export function normalizeTelefoneDisparo(valor?: string | null): string | null {
  const withDdi = telefoneWithDdi(valor);
  if (!withDdi.startsWith("55")) return null;
  const local = withDdi.slice(2);
  if (local[0] === "0") return null;
  if (local.length === 11) return local[2] === "9" ? withDdi : null;
  if (local.length !== 10) return null;
  if (!PRIMEIRO_DIGITO_DE_CELULAR.has(local[2]!)) return withDdi;
  return `55${local.slice(0, 2)}9${local.slice(2)}`;
}

export type ContatoDoDisparo = {
  contactId: string;
  name: string;
  entityName: string | null;
  phone: string | null;
};

export type Destinatario = Omit<ContatoDoDisparo, "phone"> & { telefone: string };

export type ListaDeDestinatarios = { destinatarios: Destinatario[]; withoutTelefone: number; repetidos: number };

/** One recipient per phone; the first record with the number keeps it. */
export function buildDestinatarios(contatos: readonly ContatoDoDisparo[]): ListaDeDestinatarios {
  const porTelefone = new Map<string, Destinatario>();
  let withoutTelefone = 0;
  let repetidos = 0;
  for (const { phone, ...contato } of contatos) {
    const telefone = normalizeTelefoneDisparo(phone);
    if (!telefone) {
      withoutTelefone += 1;
      continue;
    }
    if (porTelefone.has(telefone)) {
      repetidos += 1;
      continue;
    }
    porTelefone.set(telefone, { ...contato, telefone });
  }
  return { destinatarios: [...porTelefone.values()], withoutTelefone, repetidos };
}

// ── Ritmo ─────────────────────────────────────────────────────────────────────

export const getIntervaloMs = (porMinuto: number): number => Math.round(60_000 / porMinuto);

/** Is the space's last send already one interval away? */
export const isHoraDoProximoEnvio = (ultimoEnvio: Date | null, agora: Date, porMinuto: number): boolean =>
  !ultimoEnvio || agora.getTime() - ultimoEnvio.getTime() >= getIntervaloMs(porMinuto);

export function readRitmo(body: unknown): Resultado<number> {
  const valor = Number(asCorpo(body).mensagens_por_minuto);
  const valido =
    !isBlank(asCorpo(body).mensagens_por_minuto) && Number.isInteger(valor) && valor >= RITMO.MIN && valor <= RITMO.MAX;
  return valido
    ? { ok: true, data: valor }
    : { ok: false, errors: [erro("mensagens_por_minuto", `Use a whole number from ${RITMO.MIN} to ${RITMO.MAX}.`)] };
}

// ── Filtros ───────────────────────────────────────────────────────────────────

export type FiltrosDoDisparo = {
  entityType: number | null;
  entityId: string | null;
  projectId: string | null;
  /** Requester types (Mayor, Accountant…) who receive; empty = all. */
  contactTypeIds: string[];
};

/** SAC entity types (0 City Hall … 7 Consortium), the same as the registration. */
const TIPO_DE_ENTIDADE_MAX = 7;

const readTipoDeEntidade = (valor: unknown): number | null | undefined => {
  if (isBlank(valor)) return null;
  const numero = Number(valor);
  return Number.isInteger(numero) && numero >= 0 && numero <= TIPO_DE_ENTIDADE_MAX ? numero : undefined;
};

const readUuidOpcional = (valor: unknown): string | null | undefined => {
  if (isBlank(valor)) return null;
  return isUuid(valor) ? valor : undefined;
};

/** List of contact types; `undefined` when any is not a valid id. */
const readTiposDeContato = (valor: unknown): string[] | undefined => {
  if (isBlank(valor)) return [];
  if (!Array.isArray(valor) || !valor.every(isUuid)) return undefined;
  return [...new Set(valor as string[])];
};

export function readFiltros(body: unknown): Resultado<FiltrosDoDisparo> {
  const b = asCorpo(body);
  const entityType = readTipoDeEntidade(b.entity_type);
  const entityId = readUuidOpcional(b.entity_id);
  const projectId = readUuidOpcional(b.project_id);
  const contactTypeIds = readTiposDeContato(b.contact_type_ids);
  const errors = [
    entityType === undefined ? erro("entity_type", "Invalid entity type.") : null,
    entityId === undefined ? erro("entity_id", "Invalid entity.") : null,
    projectId === undefined ? erro("project_id", "Invalid system.") : null,
    contactTypeIds === undefined ? erro("contact_type_ids", "Invalid contact type.") : null,
  ].filter((e): e is CampoComErro => e !== null);
  return finish(errors, () => ({
    entityType: entityType!,
    entityId: entityId!,
    projectId: projectId!,
    contactTypeIds: contactTypeIds!,
  }));
}

// ── Mensagem e arquivo ────────────────────────────────────────────────────────

export type DadosDaMensagem = { titulo: string; texto: string | null };

/** With a file, the text is the caption and may be missing; without a file, it is the message. */
export function readMensagem(body: unknown, temArquivo: boolean): Resultado<DadosDaMensagem> {
  const b = asCorpo(body);
  const titulo = readText(b.titulo, TITULO_MAX);
  const texto = isBlank(b.texto) ? null : String(b.texto).slice(0, TEXTO_MAX);
  const errors = [
    titulo ? null : erro("titulo", "Enter the title."),
    texto || temArquivo ? null : erro("texto", "Write the text or attach a file."),
  ].filter((e): e is CampoComErro => e !== null);
  return finish(errors, () => ({ titulo: titulo!, texto }));
}

export type TipoDoArquivo = "image" | "document";

const TIPO_POR_MIME: Record<string, TipoDoArquivo> = {
  "image/jpeg": "image",
  "image/png": "image",
  "image/gif": "image",
  "image/webp": "image",
  "application/pdf": "document",
};

export const getTipoDoArquivo = (mime?: string | null): TipoDoArquivo | null => TIPO_POR_MIME[mime ?? ""] ?? null;

export function readArquivo(arquivo: { type: string; size: number }): Resultado<TipoDoArquivo> {
  const tipo = getTipoDoArquivo(arquivo.type);
  if (!tipo) return { ok: false, errors: [erro("arquivo", "Upload an image (JPG, PNG, GIF or WEBP) or a PDF.")] };
  if (arquivo.size > ARQUIVO_MAX_BYTES) return { ok: false, errors: [erro("arquivo", "The file exceeds 10 MB.")] };
  return { ok: true, data: tipo };
}

// ── Run summary ───────────────────────────────────────────────────────────────

export type ResumoDosItens = Record<DisparoItemStatus, number> & { total: number; emAberto: number };

export function summarizeItens(linhas: readonly { status: string; total: number }[]): ResumoDosItens {
  const somaDe = (status: DisparoItemStatus) =>
    linhas.filter((l) => l.status === status).reduce((soma, l) => soma + l.total, 0);
  const porStatus = Object.fromEntries(Object.values(DISPARO_ITEM_STATUS).map((s) => [s, somaDe(s)])) as Record<
    DisparoItemStatus,
    number
  >;
  const total = Object.values(porStatus).reduce((a, b) => a + b, 0);
  return { total, ...porStatus, emAberto: porStatus.pendente + porStatus.processando };
}
