/**
 * The reason for decisions on the request (refuse, not served, reopen),
 * no database. The UI sends what was written in the rich text editor in
 * `motivo_html`; the HTML goes through the portal allowlist, because it becomes a
 * comment and reaches whoever opened the request. The plain-text `motivo` stays valid
 * for callers already using the API that way. The error is returned on the field it came in.
 */
import { escapeHtml } from "@utils/email-template";
import { createFieldError } from "@utils/field-error";
import { limparTextoDoCliente, textoSemMarcacao } from "@modules/portal/texto-rico";

export const MINIMO_DO_MOTIVO = 10;

export type MotivoEscrito = { html: string; texto: string };

type CorpoComMotivo = { motivo?: unknown; motivo_html?: unknown };

const requireMinimo = (motivo: MotivoEscrito, campo: string, mensagem: string): MotivoEscrito => {
  if (motivo.texto.length < MINIMO_DO_MOTIVO) throw createFieldError(campo, mensagem);
  return motivo;
};

const readDoEditor = (bruto: unknown): MotivoEscrito => {
  const html = limparTextoDoCliente(bruto);
  return { html, texto: textoSemMarcacao(html) };
};

const readDeTextoPuro = (bruto: unknown): MotivoEscrito => {
  const texto = typeof bruto === "string" ? bruto.trim() : "";
  return { html: `<p>${escapeHtml(texto).replace(/\n/g, "<br />")}</p>`, texto };
};

/** The reason ready to become a comment; too short is returned on the field it came in. */
export const readMotivoEscrito = (corpo: CorpoComMotivo, mensagemSemMotivo: string): MotivoEscrito =>
  corpo.motivo_html === undefined
    ? requireMinimo(readDeTextoPuro(corpo.motivo), "motivo", mensagemSemMotivo)
    : requireMinimo(readDoEditor(corpo.motivo_html), "motivo_html", mensagemSemMotivo);

/** The decision comment: the title in bold and, below, the reason as written. */
export const buildComentarioComMotivo = (titulo: string, motivo: MotivoEscrito): MotivoEscrito => ({
  html: `<p><strong>${titulo}</strong></p>${motivo.html}`,
  texto: `${titulo} ${motivo.texto}`,
});
