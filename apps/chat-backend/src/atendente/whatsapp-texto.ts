/**
 * The text that goes to WhatsApp for an already stored message. WhatsApp has no
 * sender label, so the agent name goes in bold at the start, unless
 * they asked to send without the name. The body depends on the type
 * (strategy map): new type, one line.
 */

import { TIPO_CHAVE } from "@/atendente/chave";

const CORPO_POR_TIPO: Record<string, (texto: string) => string> = {
  [TIPO_CHAVE]: (chave) => `Remote access key: *${chave}*`,
};

const asIs = (texto: string) => texto;

export function formatTextoDoWhatsapp(m: { type: string; text: string | null; nome: string | null }): string | null {
  if (!m.text) return null;
  const corpo = (CORPO_POR_TIPO[m.type] ?? asIs)(m.text);
  return m.nome ? `*${m.nome}*:\n${corpo}` : corpo;
}
