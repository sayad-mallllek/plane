/**
 * WhatsApp profile photo stored on the requester (`entity_contacts.photo`).
 * Legacy: `zapi/gravarFotoZap.php`, which copied the photo to disk and only
 * replaced it after 30 days.
 *
 * The link Z-API sends is from the WhatsApp CDN and expires in a few days, so
 * the photo is COPIED to the chat storage (`responsaveis/<id>.jpg`). The copy
 * date goes in the address itself (`?v=`): it says when to refresh, without a
 * new column in a table that belongs to api-ts, and it also busts the browser cache.
 */

export const VALIDADE_DA_FOTO_MS = 30 * 24 * 60 * 60 * 1000;

const PASTA = "responsaveis";
const MIME = "image/jpeg";

export const buildChaveDaFoto = (entityContactId: string): string => `${PASTA}/${entityContactId}.jpg`;

export const buildUrlDaFoto = (base: string, entityContactId: string, copiadaEm: Date): string =>
  `${base.replace(/\/$/, "")}/media/${buildChaveDaFoto(entityContactId)}?mime=${encodeURIComponent(MIME)}&v=${copiadaEm.getTime()}`;

const COPIA_DO_CHAT = new RegExp(`/media/${PASTA}/[^?]+\\?.*\\bv=(\\d+)`);

/** No photo, a photo that is not a chat copy (SAC path) or a copy older than 30 days. */
export function isFotoVencida(photo: string | null | undefined, agora: Date): boolean {
  const copiadaEm = Number(photo?.match(COPIA_DO_CHAT)?.[1] ?? Number.NaN);
  if (!Number.isFinite(copiadaEm)) return true;
  return agora.getTime() - copiadaEm > VALIDADE_DA_FOTO_MS;
}
