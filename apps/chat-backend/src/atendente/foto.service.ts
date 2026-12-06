/**
 * Copies the WhatsApp profile photo to the chat storage and stores the address
 * in `entity_contacts.photo` (rules in `foto.ts`). Called by the Z-API
 * webhook after the conversation identified the requester.
 *
 * Never throws: a photo is decoration, and a failure here must not disrupt the customer's
 * message. Only downloads over https (the link comes from a third party) and only stores an image of
 * up to 2 MB.
 */

import prisma from "@db";
import { buildChaveDaFoto, buildUrlDaFoto, isFotoVencida } from "@/atendente/foto";
import { saveFotoDoResponsavel } from "@/atendente/plane.dao";
import { findResponsavelPorId } from "@/responsaveis";
import { saveMedia } from "@/storage";

const LIMITE_DA_FOTO = 2 * 1024 * 1024;

/** Same base as the address of media sent to WhatsApp (outbound.ts). */
const BASE_PUBLICA = (process.env.CHAT_PUBLIC_URL || "/chat-api").replace(/\/$/, "");

type Opcoes = { agora?: Date; baixar?: (url: string) => Promise<Response> };

const isHttps = (url: string) => /^https:\/\//i.test(url);

async function downloadImagem(url: string, baixar: (url: string) => Promise<Response>): Promise<Blob | null> {
  const resposta = await baixar(url);
  const tipo = resposta.headers.get("content-type") ?? "";
  if (!resposta.ok || !tipo.startsWith("image/")) return null;
  const imagem = await resposta.blob();
  return imagem.size > 0 && imagem.size <= LIMITE_DA_FOTO ? imagem : null;
}

export async function refreshFotoDoResponsavel(
  slug: string,
  entityContactId: string,
  url: string,
  opcoes: Opcoes = {}
): Promise<void> {
  const agora = opcoes.agora ?? new Date();
  try {
    if (!isHttps(url)) return;
    const responsavel = await findResponsavelPorId(slug, entityContactId);
    if (!responsavel || !isFotoVencida(responsavel.photo, agora)) return;
    const imagem = await downloadImagem(
      url,
      opcoes.baixar ?? ((u) => fetch(u, { signal: AbortSignal.timeout(10_000) }))
    );
    if (!imagem) return;
    await saveMedia(buildChaveDaFoto(entityContactId), imagem);
    await saveFotoDoResponsavel(entityContactId, buildUrlDaFoto(BASE_PUBLICA, entityContactId, agora));
  } catch (e) {
    console.error("[requester photo]", e);
  }
}

/** After the message is stored: if the conversation already knows who the requester is, update the photo. */
export async function refreshFotoDaSessao(sessionId: string, url: string | undefined): Promise<void> {
  if (!url) return;
  const sessao = await prisma.chatSession
    .findUnique({ where: { id: sessionId }, select: { workspaceId: true, entityContactId: true } })
    .catch(() => null);
  if (!sessao?.entityContactId) return;
  await refreshFotoDoResponsavel(sessao.workspaceId, sessao.entityContactId, url);
}
