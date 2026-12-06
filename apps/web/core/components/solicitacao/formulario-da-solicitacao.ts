/**
 * Rules of the request modal, without React: the request sent to the API and what
 * is missing before it can be submitted. The same modal opens the request from the chat conversation
 * (from-chat route) and from the "New request" button (default triage route).
 */

export type FormularioDaSolicitacao = {
  projectId: string;
  titulo: string;
  moduloId: string;
  /** Empty: no entity. */
  entidadeId: string;
  /** Rich text editor HTML. */
  complementoHtml: string;
  /** Customer blocked: urgent priority (as in the service desk). */
  clienteParado: boolean;
  /** Images pasted into the details, already in the system storage; linked to the ticket after it is created. */
  assetIds: string[];
};

export type DadosDaSolicitacao = {
  name: string;
  priority: "urgent" | "none";
  module_id?: string;
  entity_id: string | null;
  description_html?: string;
};

export type PedidoDeSolicitacao = { projectId: string; dados: DadosDaSolicitacao; assetIds: string[] };

export type ErroDoCampo = { path: string; message: string };

/** An image pasted into the editor comes out as `<image-component>`: it counts as a description. */
const isComplementoVazio = (html: string) =>
  !/<(img|image-component)\b/i.test(html) &&
  !html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .trim();

export const buildPedidoDaSolicitacao = (formulario: FormularioDaSolicitacao): PedidoDeSolicitacao => ({
  projectId: formulario.projectId,
  dados: {
    name: formulario.titulo.trim(),
    priority: formulario.clienteParado ? "urgent" : "none",
    ...(formulario.moduloId ? { module_id: formulario.moduloId } : {}),
    entity_id: formulario.entidadeId || null,
    ...(isComplementoVazio(formulario.complementoHtml) ? {} : { description_html: formulario.complementoHtml }),
  },
  assetIds: formulario.assetIds,
});

export type RegrasDaSolicitacao = {
  /** On the standalone one the description is required; from the conversation it is the transcript. */
  isDescricaoObrigatoria: boolean;
};

type Pendencia = [(formulario: FormularioDaSolicitacao, regras: RegrasDaSolicitacao) => boolean, string];

// Same order and same rules as the server (`findCamposQueFaltamNaSolicitacao`).
const PENDENCIAS: Pendencia[] = [
  [(f) => !f.projectId, "Choose the system."],
  [(f) => !f.titulo.trim(), "Enter the title."],
  [(f) => !f.entidadeId, "Choose the entity."],
  [
    (f, regras) => regras.isDescricaoObrigatoria && isComplementoVazio(f.complementoHtml),
    "Describe the customer's problem.",
  ],
];

/** The first thing missing before submitting, or `undefined` when nothing is missing. */
export const findPendenciaDaSolicitacao = (
  formulario: FormularioDaSolicitacao,
  regras: RegrasDaSolicitacao
): string | undefined => PENDENCIAS.find(([isFaltando]) => isFaltando(formulario, regras))?.[1];

/** The message the API returned for a field (`errors: [{ path, message }]`). */
export const readErroDoCampoDaSolicitacao = (erros: ErroDoCampo[], path: string): string | undefined =>
  erros.find((erro) => erro.path === path)?.message;
