/**
 * Where the panel backups come from (the map's side list and the backups panel).
 *
 * The panel does not know the legacy MySQL: it asks the SOURCE. Today there are two — the
 * empty one (no database configured, the screen shows "No backup data") and the
 * legacy MySQL one (`backup.envio_autom`). A new source, like the backend of the
 * backup-manager plugin, is one more entry in the factory.
 */

export type BackupDaEntidade = {
  /** Entity id IN PLANE (not the legacy code). */
  entityId: string;
  entidade: string;
  sistema: string;
  /** ISO of the last backup received; `null` when none has ever arrived. */
  ultimoEm: string | null;
};

/** One upload, with the flags the legacy report shows. */
export type EnvioDeBackup = {
  entityId: string;
  /** System code already normalized (the integration group becomes 8). */
  sistema: number;
  sistemaNome: string;
  enviadoEm: string;
  tamanhoBytes: number;
  /** 0 not corrupted, 1 corrupted, 2 could not upload to the FTP. */
  corrompido: number;
  envioFtp: boolean;
  erroBackup: boolean;
  erroRestore: boolean;
};

import type { EnvioDetalhado } from "@modules/painel-tv/backups/historico";

/** `sacCode` is the code in the desktop service desk: it is what `envio_autom` speaks. */
export type EntidadeParaBackup = { id: string; nome: string; legacyId: number | null; sacCode: number | null };

/** What the interactive panel's drawer asks for: one entity, one system, N days. */
export type ConsultaDoHistorico = {
  entidade: EntidadeParaBackup;
  /** Already normalized code (the integration group is 8); `null` brings all. */
  sistema: number | null;
  agora: Date;
  dias: number;
};

export interface FonteDeBackups {
  /** Last backup of each entity × system pair that fell behind the cutoff. */
  findAtrasados(entidades: EntidadeParaBackup[], agora: Date, dias?: number): Promise<BackupDaEntidade[]>;
  /** Uploads from the last `dias`, one per entity × system, the most recent. */
  findEnviosRecentes(entidades: EntidadeParaBackup[], agora: Date, dias?: number): Promise<EnvioDeBackup[]>;
  /** All uploads of an entity in the period, including broken ones. */
  findHistorico(consulta: ConsultaDoHistorico): Promise<EnvioDetalhado[]>;
}

/** No database configured: no rows, and the screen says "No backup data". */
export const FONTE_VAZIA: FonteDeBackups = {
  findAtrasados: async () => [],
  findEnviosRecentes: async () => [],
  findHistorico: async () => [],
};
