/**
 * Status of the entity in the legacy intranet (`quality_site.entidades`).
 *
 * The intranet keeps two fields: `entidades_status` (1 active, 0 deleted) and
 * `entidades_situacao` ("descongelado" is a client in good standing; "congelado" stopped
 * being a client). All legacy screens that list clients filter by
 * `entidades_situacao = 'descongelado'`, so that is the "is still a
 * client" rule that Plane mirrors in `is_active` and `frozen_at`.
 */

export type SituacaoNaIntranet = { situacao: string | null; status: number | null };
export type SituacaoNoPlane = { isActive: boolean; congelada: boolean };

const DESCONGELADO = "descongelado";

export function readSituacaoDaEntidade({ situacao, status }: SituacaoNaIntranet): SituacaoNoPlane {
  const congelada = (situacao ?? "").trim().toLowerCase() !== DESCONGELADO;
  return { isActive: !congelada && status === 1, congelada };
}

/** Reason saved in `frozen_reason` by whoever syncs; it is how the automatic unfreeze recognizes what was its own. */
export const MOTIVO_DA_SINCRONIZACAO = "Congelada na intranet legada";
