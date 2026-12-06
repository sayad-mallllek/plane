/**
 * Server status of each entity on the map panel (red marker
 * when the server is down).
 *
 * Who knows this is the bservers gateway (`~/dev/js/qsSocket`), the same one the
 * socketMonitor shows in the "Connections" tab. Here there is only the CONTRACT and the pure
 * rule; the conversation with the gateway lives in `status.gateway.ts`.
 *
 * An entity the gateway does NOT know stays without information (`null`), never
 * "offline": a red marker is an accusation, and accusing for lack of data is worse
 * than saying nothing.
 */

import type { EntidadeParaBackup } from "@modules/painel-tv/backups/fonte";

export type StatusDoServidor = {
  /** Entity id IN PLANE. */
  entityId: string;
  online: boolean;
  conexoes: number;
};

export interface FonteDeStatusDeServidor {
  findStatus(entidades: EntidadeParaBackup[], agora: Date): Promise<StatusDoServidor[]>;
}

/** No gateway configured: no entity gets a status color. */
export const FONTE_DE_STATUS_VAZIA: FonteDeStatusDeServidor = {
  findStatus: async () => [],
};

/**
 * A connection as the gateway describes it. The administration (`clients.list`) says
 * `connected`; the monitor list (`getAll`) says `status` ("healthy"/"down").
 * Accepting both leaves the source free to switch ports without touching the rule.
 */
export type ConexaoDoGateway = {
  entCodigo: unknown;
  connected?: boolean;
  status?: string;
  isMonitor?: boolean;
};

const STATUS_ONLINE = new Set(["healthy", "online", "up", "connected"]);

export const isConexaoAberta = (conexao: ConexaoDoGateway): boolean =>
  typeof conexao.connected === "boolean"
    ? conexao.connected
    : STATUS_ONLINE.has(String(conexao.status ?? "").toLowerCase());

type EntradaDoStatus = {
  conexoes: ConexaoDoGateway[];
  entidades: EntidadeParaBackup[];
  /** Legacy entity id in Plane to its code in the SAC (the gateway `entCodigo`). */
  sacPorLegado: Map<number, number>;
};

const codigoDaConexao = (conexao: ConexaoDoGateway): string => String(conexao.entCodigo ?? "").trim();

/**
 * Online = the gateway has at least one OPEN connection from that entity. The
 * monitor (the operations screen) is also a connection and does not count: it is not the
 * customer's server.
 */
export function buildStatusDasEntidades({ conexoes, entidades, sacPorLegado }: EntradaDoStatus): StatusDoServidor[] {
  const porCodigo = new Map<string, ConexaoDoGateway[]>();
  for (const conexao of conexoes) {
    if (conexao.isMonitor) continue;
    const codigo = codigoDaConexao(conexao);
    if (!codigo) continue;
    porCodigo.set(codigo, [...(porCodigo.get(codigo) ?? []), conexao]);
  }

  return entidades.flatMap((entidade) => {
    const sac = entidade.legacyId === null ? undefined : sacPorLegado.get(entidade.legacyId);
    const daEntidade = sac === undefined ? undefined : porCodigo.get(String(sac));
    if (!daEntidade) return [];
    const abertas = daEntidade.filter(isConexaoAberta);
    return [{ entityId: entidade.id, online: abertas.length > 0, conexoes: abertas.length }];
  });
}
