/**
 * Pure rules of the Z-API webhook: who can call and what is already too old.
 */
import { timingSafeEqual } from "crypto";

/**
 * A message 2 days old or more is discarded (`momment` of `zapi/receber.php`).
 * Z-API resends the accumulated queue when the instance comes back up, and replying
 * today to the day-before-yesterday's "good morning" opens a conversation nobody asked for.
 */
export const IDADE_MAXIMA_DA_MENSAGEM_MS = 2 * 24 * 60 * 60 * 1000;

export const isMensagemAntiga = (momentMs: number | undefined, agora: number): boolean =>
  typeof momentMs === "number" && agora - momentMs >= IDADE_MAXIMA_DA_MENSAGEM_MS;

const isIgual = (esperado: string, recebido: string | undefined): boolean => {
  if (!recebido) return false;
  const a = Buffer.from(esperado);
  const b = Buffer.from(recebido);
  return a.length === b.length && timingSafeEqual(a, b);
};

/**
 * Without a configured token the space accepts any call (user decision:
 * do not break whoever is already live). Once configured, the value must come in the header
 * `Client-Token` or in `?token=` in the URL registered in Z-API.
 */
export function isWebhookAutorizado(
  configurado: string | null | undefined,
  recebido: { header: string | undefined; query: string | undefined }
): boolean {
  if (!configurado) return true;
  return isIgual(configurado, recebido.header) || isIgual(configurado, recebido.query);
}
