/**
 * Server status source that talks to the bservers gateway (qsSocket).
 *
 * **The connection belongs to the SERVER, not the browser.** The TV panel opens without a Plane
 * login; if the page talked to the gateway, the admin token would be
 * in the HTML of an ownerless screen. So api-ts queries the gateway with its own
 * credential and delivers the result already digested on the panel route, which the
 * panel key authenticates.
 *
 * It is HTTP, not WebSocket: the gateway accepts the SAME admin actions on both
 * ports (`GET /admin/<action>` with `x-admin-token`), and a query every
 * 20 s does not justify keeping a socket alive inside the API.
 *
 * Gateway down = no entity gets a color, and the map stays up.
 */

import { readEntidadesLegado } from "@modules/painel-tv/mapa/dados";
import type { EntidadeParaBackup } from "@modules/painel-tv/backups/fonte";
import {
  FONTE_DE_STATUS_VAZIA,
  buildStatusDasEntidades,
  type ConexaoDoGateway,
  type FonteDeStatusDeServidor,
  type StatusDoServidor,
} from "@modules/painel-tv/servidores/status";

const CACHE_MS = 20_000;
const TIMEOUT_MS = 8_000;
const LIMITE_DE_CONEXOES = 5000;

type Opcoes = {
  url: string;
  token: string;
  buscar?: typeof fetch;
  agora?: () => Date;
};

type RespostaDoGateway = { ok?: boolean; data?: { clients?: ConexaoDoGateway[] } };

export function createFonteGatewayDeStatus({
  url,
  token,
  buscar = fetch,
  agora = () => new Date(),
}: Opcoes): FonteDeStatusDeServidor {
  const base = url.replace(/\/$/, "");
  let cache: { em: number; conexoes: Promise<ConexaoDoGateway[]> } | null = null;

  const consultar = async (): Promise<ConexaoDoGateway[]> => {
    const resposta = await buscar(`${base}/admin/clients.list?limit=${LIMITE_DE_CONEXOES}`, {
      headers: { "x-admin-token": token },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!resposta.ok) throw new Error(`gateway responded ${resposta.status}`);
    const corpo = (await resposta.json()) as RespostaDoGateway;
    return corpo.data?.clients ?? [];
  };

  const conexoes = (): Promise<ConexaoDoGateway[]> => {
    const instante = agora().getTime();
    if (!cache || instante - cache.em > CACHE_MS) cache = { em: instante, conexoes: consultar() };
    return cache.conexoes;
  };

  return {
    async findStatus(entidades: EntidadeParaBackup[]): Promise<StatusDoServidor[]> {
      const legado = readEntidadesLegado();
      const sacPorLegado = new Map(Object.entries(legado).map(([id, e]) => [Number(id), e.sac]));
      return buildStatusDasEntidades({ conexoes: await conexoes(), entidades, sacPorLegado });
    },
  };
}

/**
 * PRODUCTION gateway, always, including in staging. The real bservers
 * only connect to it; pointing staging at the local gateway
 * would leave the whole map without server status. The variable exists to change
 * the address without touching the code, not to choose an environment.
 */
export const GATEWAY_PADRAO = "https://gwsocket.qualitysistemas.inf.br";

/**
 * Which source applies in this environment. Without `GATEWAY_ADMIN_TOKEN`, the empty one: the
 * address has a default, the credential does not. A network failure too: the map draws
 * without the status color.
 */
export function createFonteDeStatusDeServidor(
  env: Record<string, string | undefined> = process.env
): FonteDeStatusDeServidor {
  const url = env.GATEWAY_ADMIN_URL?.trim() || GATEWAY_PADRAO;
  const token = env.GATEWAY_ADMIN_TOKEN?.trim();
  if (!token) return FONTE_DE_STATUS_VAZIA;
  const fonte = createFonteGatewayDeStatus({ url, token });
  return {
    findStatus: (entidades, instante) =>
      fonte.findStatus(entidades, instante).catch((erro) => {
        console.error("[painel-tv] servers gateway unavailable:", erro?.message ?? erro);
        return [];
      }),
  };
}
