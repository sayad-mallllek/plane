/**
 * The mandatory reason of the decisions about the request (refuse, not served,
 * reopen), without React. The reason comes out of the rich text editor as HTML; the minimum
 * counts only the visible text, like the server
 * (`modules/solicitacao/motivo-escrito.rules.ts`), which returns the error on the field
 * `motivo_html`; the screen shows it there.
 */

export const MINIMO_DO_MOTIVO = 10;

type RespostaDoServidor = { detail?: string; errors?: { path: string; message: string }[] } | undefined;

export type RegrasDoMotivo = {
  /** What is missing in the reason (editor HTML), or `undefined` when it is already good enough. */
  findPendencia: (motivoHtml: string) => string | undefined;
  /** The message the screen puts on the editor when the server refuses. */
  readErro: (erro: RespostaDoServidor) => string;
};

const ENTIDADES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"' };

/** The visible text of the editor HTML: without markup and with the spaces joined. */
export const readTextoDoHtml = (html: string): string =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&amp;|&lt;|&gt;|&quot;/g, (entidade) => ENTIDADES[entidade])
    .replace(/\s+/g, " ")
    .trim();

const CAMPOS_DO_MOTIVO = new Set(["motivo_html", "motivo"]);

export const createRegrasDoMotivo = (mensagens: { semMotivo: string; falha: string }): RegrasDoMotivo => ({
  findPendencia: (motivoHtml) =>
    readTextoDoHtml(motivoHtml).length < MINIMO_DO_MOTIVO ? mensagens.semMotivo : undefined,
  readErro: (erro) =>
    erro?.errors?.find((e) => CAMPOS_DO_MOTIVO.has(e.path))?.message ?? erro?.detail ?? mensagens.falha,
});

export const REGRAS_DA_RECUSA = createRegrasDoMotivo({
  semMotivo: `Write the reason for the refusal with at least ${MINIMO_DO_MOTIVO} characters.`,
  falha: "Could not refuse. Try again.",
});

export const REGRAS_DO_NAO_ATENDIDO = createRegrasDoMotivo({
  semMotivo: `Write what was missing with at least ${MINIMO_DO_MOTIVO} characters.`,
  falha: "Could not return to triage. Try again.",
});

export const REGRAS_DA_REABERTURA = createRegrasDoMotivo({
  semMotivo: `Write why to reopen with at least ${MINIMO_DO_MOTIVO} characters.`,
  falha: "Could not reopen. Try again.",
});
