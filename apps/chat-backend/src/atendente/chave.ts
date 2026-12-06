/**
 * Remote access key sent to the customer (AnyDesk, TeamViewer). It is a
 * message of its own type (`chave`): WhatsApp receives the key in bold and the
 * site widget shows a copy button. Legacy: `popChatAt_enviachave.php`
 * e `popChatAt_posta_chave.php`.
 */

import { asCorpo, erro, readText, type Resultado } from "@/ligacoes/payload";

export const TIPO_CHAVE = "chave";

const LIMITE_DA_CHAVE = 200;

export function parseChave(body: unknown): Resultado<string> {
  const chave = readText(asCorpo(body).chave, LIMITE_DA_CHAVE);
  if (!chave) return { ok: false, errors: [erro("chave", "Enter the access key.")] };
  return { ok: true, data: chave };
}
