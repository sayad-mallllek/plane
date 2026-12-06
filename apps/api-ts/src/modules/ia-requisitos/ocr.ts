/**
 * Text extraction from the images attached to the ticket.
 *
 * The ticket has screenshots, and that is where the error text usually is; the model
 * is text-only. The model's worker does the extraction, at `POST /ocr`.
 *
 * The endpoint may not exist in the service yet: the path is ready and degrades
 * silently (empty string), so the attachment enters the context with just its name — which is
 * already information.
 */

import type {ConfigIaRequisitos} from "@modules/ia-requisitos/config";

/** Fields accepted as extracted text, in order of preference. */
const CAMPOS_DE_TEXTO = ["texto_extraido", "texto", "text"] as const;

export async function extrairTextoDeImagem(
  cfg: ConfigIaRequisitos,
  arquivo: {nome: string; tipo: string; conteudo: Blob},
): Promise<string> {
  if (!cfg.urlOcr) return "";
  try {
    const form = new FormData();
    form.append("arquivo", arquivo.conteudo, arquivo.nome);
    const res = await fetch(cfg.urlOcr, {
      method: "POST",
      headers: {"X-API-Key": cfg.chave},
      body: form,
      signal: AbortSignal.timeout(cfg.tempoLimiteOcrMs),
    });
    if (!res.ok) return "";
    const corpo = (await res.json()) as Record<string, unknown>;
    const campo = CAMPOS_DE_TEXTO.find((c) => typeof corpo?.[c] === "string");
    return campo ? String(corpo[campo]) : "";
  } catch (e: any) {
    console.warn(`[ia-requisitos] OCR unavailable for "${arquivo.nome}":`, e?.message ?? e);
    return "";
  }
}
