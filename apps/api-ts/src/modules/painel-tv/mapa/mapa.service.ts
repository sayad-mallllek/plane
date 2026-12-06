/**
 * Map panel: joins the workspace entities, the open tickets of each
 * one, the overdue backups and the server status, and returns the points
 * the TV draws.
 *
 * The backup and server status sources are INJECTED: without a legacy database
 * or a configured gateway, they return an empty list and the map stays up.
 */

import { buildBackupsAtrasados } from "@modules/painel-tv/backups/atrasados";
import { FONTE_VAZIA, type EntidadeParaBackup, type FonteDeBackups } from "@modules/painel-tv/backups/fonte";
import { createFonteDeBackups } from "@modules/painel-tv/backups/mysql.fonte";
import { readEntidadesLegado, readMunicipiosDeMs } from "@modules/painel-tv/mapa/dados";
import { buildMapa, type EntidadeDoMapa } from "@modules/painel-tv/mapa/mapa";
import { countChamadosAbertos, countChamadosUrgentes, findEntidadesDoEspaco } from "@modules/painel-tv/mapa/mapa.dao";
import { FONTE_DE_STATUS_VAZIA, type FonteDeStatusDeServidor } from "@modules/painel-tv/servidores/status";
import { createFonteDeStatusDeServidor } from "@modules/painel-tv/servidores/status.gateway";

export type MapaDeps = {
  backups: FonteDeBackups;
  servidores: FonteDeStatusDeServidor;
  now: () => Date;
};

/**
 * The environment sources, resolved once. Each one decides on its own whether it can
 * answer (environment variable configured) or whether it is the empty one.
 */
const padrao: MapaDeps = {
  backups: createFonteDeBackups(),
  servidores: createFonteDeStatusDeServidor(),
  now: () => new Date(),
};

export async function findMapa(workspaceId: string, deps: Partial<MapaDeps> = {}) {
  const { backups = padrao.backups, servidores = padrao.servidores, now = padrao.now } = deps;
  const agora = now();

  const [entidades, abertos, urgentes] = await Promise.all([
    findEntidadesDoEspaco(workspaceId),
    countChamadosAbertos(workspaceId),
    countChamadosUrgentes(workspaceId),
  ]);

  const paraFontes: EntidadeParaBackup[] = entidades.map((e) => ({
    id: e.id,
    nome: e.name,
    legacyId: e.legacyId,
    sacCode: e.sacCode,
  }));
  const [atrasados, status] = await Promise.all([
    backups.findAtrasados(paraFontes, agora),
    servidores.findStatus(paraFontes, agora),
  ]);
  const listaDeBackups = buildBackupsAtrasados(atrasados, { agora });

  const doMapa: EntidadeDoMapa[] = entidades.map((e) => ({
    id: e.id,
    nome: e.name,
    cidade: e.city,
    uf: e.state,
    legacyId: e.legacyId,
    abertos: abertos.get(e.id) ?? 0,
    urgentes: urgentes.get(e.id) ?? 0,
  }));

  const mapa = buildMapa({
    entidades: doMapa,
    municipios: readMunicipiosDeMs(),
    coordenadas: readEntidadesLegado(),
    backups: listaDeBackups.itens,
    servidores: status,
  });

  return {
    gerado_em: agora.toISOString(),
    ...mapa,
    total_entidades: entidades.length,
    servidores_offline: status.filter((s) => !s.online).length,
    backups: listaDeBackups,
  };
}

/** For tests only: empty sources, no MySQL and no gateway. */
export const DEPS_SEM_FONTES: Pick<MapaDeps, "backups" | "servidores"> = {
  backups: FONTE_VAZIA,
  servidores: FONTE_DE_STATUS_VAZIA,
};
