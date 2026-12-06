/**
 * Translation of the status of a legacy service desk visit (`visita` table) to the
 * Plane `VISIT_STATUS`. Used by the importer (`scripts/migrate-sac.ts`) and by the
 * fix script (`scripts/fix-legacy-visit-status.ts`).
 *
 * No PHP legado (`sac_visitas.php`, `criaRelatorioVisita.php`,
 * `includes/funcoesAjax.php` case 11) there are TWO columns:
 *   - `visita_situacao`: 0 = scheduled, 1 = completed;
 *   - `visita_status`:   0 = canceled (soft delete), 1 = active.
 */
import { VISIT_STATUS, type VisitStatus } from "@modules/technical-visit/visit-status";

export interface ILegacyVisitaSituacao {
  visita_situacao: unknown;
  visita_status: unknown;
}

export interface ILegacyVisita extends ILegacyVisitaSituacao {
  visita_id: unknown;
}

export interface IVisitStatusCorrection {
  from: number;
  to: VisitStatus;
  legacyIds: number[];
}

const LEGACY_STATUS_CANCELADA = 0;

const STATUS_POR_SITUACAO: Record<number, VisitStatus> = {
  0: VISIT_STATUS.AGENDADA,
  1: VISIT_STATUS.CONCLUIDA,
};

/** SELECT filter: the active and the canceled. Rows with null status or outside this are left out. */
export const LEGACY_VISITA_STATUS_SQL = "v.visita_status IN (0, 1)";

// `Number(null)` is 0: without this check, a null status would become "canceled".
const toLegacyNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === "") return null;
  return Number(value);
};

const isLegacyVisitaCancelada = (visita: ILegacyVisitaSituacao): boolean =>
  toLegacyNumber(visita.visita_status) === LEGACY_STATUS_CANCELADA;

export const mapLegacyVisitStatus = (visita: ILegacyVisitaSituacao): VisitStatus => {
  if (isLegacyVisitaCancelada(visita)) return VISIT_STATUS.CANCELADA;
  return STATUS_POR_SITUACAO[toLegacyNumber(visita.visita_situacao) ?? -1] ?? VISIT_STATUS.AGENDADA;
};

/**
 * What the first version of the importer wrote (`visita_situacao === 1 ? 1 : 0`).
 * The fix only touches the visit whose status is still this one: if someone already changed
 * the visit via the screen, it stays as is.
 */
export const getLegacyImportStatusV1 = (visita: ILegacyVisitaSituacao): number =>
  toLegacyNumber(visita.visita_situacao) === 1 ? 1 : 0;

const buildCorrectionKey = (from: number, to: number): string => `${from}->${to}`;

/** Groups legacy visits by (old status, correct status), only where the two differ. */
export const planVisitStatusCorrections = (visitas: ILegacyVisita[]): IVisitStatusCorrection[] => {
  const grupos = new Map<string, IVisitStatusCorrection>();

  for (const visita of visitas) {
    const legacyId = toLegacyNumber(visita.visita_id);
    if (legacyId === null) continue;

    const from = getLegacyImportStatusV1(visita);
    const to = mapLegacyVisitStatus(visita);
    if (from === to) continue;

    const key = buildCorrectionKey(from, to);
    const grupo = grupos.get(key) ?? { from, to, legacyIds: [] };
    grupo.legacyIds.push(legacyId);
    grupos.set(key, grupo);
  }

  return [...grupos.values()];
};
