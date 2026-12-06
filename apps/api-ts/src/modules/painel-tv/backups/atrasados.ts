/**
 * "Overdue backup" list on the side of the map panel: how many days since the
 * last backup arrived, the severity of the delay and the list cutoff.
 *
 * The backup source (`fonte.ts`) says WHO is overdue; here we only
 * sort, classify and cut. Pure.
 */

import type { BackupDaEntidade } from "@modules/painel-tv/backups/fonte";

export const GRAVIDADES = ["atencao", "alerta", "critico"] as const;
export type GravidadeDoAtraso = (typeof GRAVIDADES)[number];

const DIA_MS = 86_400_000;
const LIMITE_PADRAO = 15;

/** Delay bands, from mildest to most severe. */
const FAIXAS: { ate: number; gravidade: GravidadeDoAtraso }[] = [
  { ate: 3, gravidade: "atencao" },
  { ate: 7, gravidade: "alerta" },
];

/** Without a send date the delay is unknown, and unknown is the worst case. */
export const readGravidade = (dias: number | null): GravidadeDoAtraso =>
  dias === null ? "critico" : (FAIXAS.find((f) => dias <= f.ate)?.gravidade ?? "critico");

const readDias = (ultimoEm: string | null, agora: Date): number | null =>
  ultimoEm === null ? null : Math.max(0, Math.floor((agora.getTime() - new Date(ultimoEm).getTime()) / DIA_MS));

export type ItemDoBackup = {
  entity_id: string;
  entidade: string;
  sistema: string;
  ultimo_em: string | null;
  dias: number | null;
  gravidade: GravidadeDoAtraso;
};

type Opcoes = { agora: Date; limite?: number };

/** From most overdue to least; `total` counts the whole list, not the slice. */
export function buildBackupsAtrasados(
  atrasados: BackupDaEntidade[],
  { agora, limite = LIMITE_PADRAO }: Opcoes
): { total: number; itens: ItemDoBackup[] } {
  const itens = atrasados
    .map((b): ItemDoBackup => {
      const dias = readDias(b.ultimoEm, agora);
      return {
        entity_id: b.entityId,
        entidade: b.entidade,
        sistema: b.sistema,
        ultimo_em: b.ultimoEm,
        dias,
        gravidade: readGravidade(dias),
      };
    })
    .toSorted((a, b) => (b.dias ?? Number.MAX_SAFE_INTEGER) - (a.dias ?? Number.MAX_SAFE_INTEGER));

  return { total: itens.length, itens: itens.slice(0, limite) };
}
