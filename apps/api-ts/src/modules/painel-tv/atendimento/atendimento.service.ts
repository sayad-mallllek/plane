/**
 * Service TV panel: the data belongs to the CHAT, so api-ts only
 * passes the request through.
 *
 * Why go through here, rather than the TV talking directly to the chat: the panel
 * key belongs to api-ts, and its rule must exist in one place only. The TV
 * talks to a single origin (`/api/v1/tv/...`), and the chat only checks the
 * service secret the two already share (`CHAT_SERVICE_TOKEN`).
 */

import { CHAT_INTERNAL_URL } from "@modules/chat-chamado/anexos";
import { PainelError } from "@modules/painel-tv/chaves/chave.errors";
import { readServiceToken, SERVICE_TOKEN_HEADER } from "@utils/servico-interno";

const TIMEOUT_MS = 8_000;

export class PainelDoChatIndisponivelError extends PainelError {
  constructor() {
    super("The service panel is unavailable. Try again shortly.", 503);
  }
}

type Opcoes = { chatUrl?: string; token?: string | undefined; buscar?: typeof fetch };

export async function findPainelDeAtendimento(slug: string, opcoes: Opcoes = {}) {
  const { chatUrl = CHAT_INTERNAL_URL, token = readServiceToken(), buscar = fetch } = opcoes;
  if (!token) throw new PainelDoChatIndisponivelError();

  const resposta = await buscar(`${chatUrl}/internal/painel/${encodeURIComponent(slug)}/atendimento/`, {
    headers: { [SERVICE_TOKEN_HEADER]: token },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => null);

  if (!resposta?.ok) throw new PainelDoChatIndisponivelError();
  return resposta.json();
}
