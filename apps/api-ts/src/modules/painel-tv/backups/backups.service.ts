/**
 * Backups TV panel: joins the workspace entities (with their service desk code) with what the
 * backup source knows, and returns the two lists of the legacy
 * report.
 *
 * The source is INJECTED: without `LEGACY_BACKUP_DB_URL`, it returns empty lists and the
 * panel shows "No backup data" instead of breaking.
 */

import { FONTE_VAZIA, type EntidadeParaBackup, type FonteDeBackups } from "@modules/painel-tv/backups/fonte";
import { findEntidadeDoEspaco } from "@modules/painel-tv/backups/backups.dao";
import {
  EntidadeDoBackupNaoEncontradaError,
  ValidacaoDoHistoricoError,
} from "@modules/painel-tv/backups/backups.errors";
import { readDiasDoHistorico, readSistemaDoHistorico, type EnvioDetalhado } from "@modules/painel-tv/backups/historico";
import { createFonteDeBackups } from "@modules/painel-tv/backups/mysql.fonte";
import {
  buildPainelDeBackups,
  formatTamanho,
  type EntidadeDoBackup,
} from "@modules/painel-tv/backups/painel-de-backups";
import { findEntidadesDoEspaco } from "@modules/painel-tv/mapa/mapa.dao";

const DIAS_PADRAO = 1;
const DIAS_MAXIMO = 30;

export type BackupsDeps = { fonte: FonteDeBackups; now: () => Date };

const padrao: BackupsDeps = { fonte: createFonteDeBackups(), now: () => new Date() };

/** The panel's `?dias=`: integer from 1 to 30; anything else gets the default. */
export function readDiasDoPainel(valor: unknown): number {
  const dias = Number(valor);
  if (!Number.isFinite(dias) || dias < 1) return DIAS_PADRAO;
  return Math.min(Math.floor(dias), DIAS_MAXIMO);
}

type Consulta = { uf?: string | null; dias?: number };

export async function findPainelDeBackups(
  workspaceId: string,
  { uf = null, dias = DIAS_PADRAO }: Consulta = {},
  deps: Partial<BackupsDeps> = {}
) {
  const { fonte = padrao.fonte, now = padrao.now } = deps;
  const agora = now();

  const entidades = await findEntidadesDoEspaco(workspaceId);
  const paraFontes: EntidadeParaBackup[] = entidades.map((e) => ({
    id: e.id,
    nome: e.name,
    legacyId: e.legacyId,
    sacCode: e.sacCode,
  }));

  const [atrasados, envios] = await Promise.all([
    fonte.findAtrasados(paraFontes, agora, dias),
    fonte.findEnviosRecentes(paraFontes, agora, dias),
  ]);

  const doPainel: EntidadeDoBackup[] = entidades.map((e) => ({
    id: e.id,
    // The backup speaks the desktop service desk code, not the intranet legacy id.
    codigo: e.sacCode,
    nome: e.name,
    cidade: e.city,
    uf: e.state,
    expiraEm: null,
  }));

  return {
    gerado_em: agora.toISOString(),
    ...buildPainelDeBackups({ entidades: doPainel, envios, atrasados, agora, dias, uf }),
  };
}

/** For tests only: empty source, no MySQL. */
export const DEPS_SEM_FONTE: Pick<BackupsDeps, "fonte"> = { fonte: FONTE_VAZIA };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const serializeEnvioDetalhado = (envio: EnvioDetalhado) => ({
  id: envio.id,
  sistema: envio.sistema,
  sistema_nome: envio.sistemaNome,
  enviado_em: envio.enviadoEm,
  tamanho_bytes: envio.tamanhoBytes,
  tamanho: formatTamanho(envio.tamanhoBytes),
  arquivo: envio.arquivo,
  origem: envio.origem,
  ip_externo: envio.ipExterno,
  versao: envio.versao,
  corrompido: envio.corrompido,
  envio_ftp: envio.envioFtp,
  erro_backup: envio.erroBackup,
  erro_restore: envio.erroRestore,
  ok: envio.ok,
});

/**
 * History of an entity (and, if requested, of a single system): the detail that the
 * interactive panel's drawer opens when clicking an entity × system cell.
 *
 * A rejected parameter comes back on the FIELD (`errors: [{ path, message }]`), because the
 * filter bar needs to know where to mark the error.
 */
export async function findHistoricoDeBackups(
  workspaceId: string,
  consulta: { entidade?: unknown; sistema?: unknown; dias?: unknown },
  deps: Partial<BackupsDeps> = {}
) {
  const { fonte = padrao.fonte, now = padrao.now } = deps;
  const entidadeId = String(consulta.entidade ?? "").trim();
  const sistema = readSistemaDoHistorico(consulta.sistema);

  const erros = [
    ...(UUID.test(entidadeId) ? [] : [{ path: "entidade", message: "Enter the backup entity." }]),
    ...(sistema === "invalido" ? [{ path: "sistema", message: "Choose one of the panel systems." }] : []),
  ];
  if (erros.length) throw new ValidacaoDoHistoricoError(erros);

  const entidade = await findEntidadeDoEspaco(workspaceId, entidadeId);
  if (!entidade) throw new EntidadeDoBackupNaoEncontradaError();

  const agora = now();
  const dias = readDiasDoHistorico(consulta.dias);
  const paraFonte: EntidadeParaBackup = {
    id: entidade.id,
    nome: entidade.name,
    legacyId: entidade.legacyId,
    sacCode: entidade.sacCode,
  };
  const envios = await fonte.findHistorico({
    entidade: paraFonte,
    sistema: sistema === "invalido" ? null : sistema,
    agora,
    dias,
  });

  return {
    gerado_em: agora.toISOString(),
    dias,
    sistema: sistema === "invalido" ? null : sistema,
    entidade: {
      id: entidade.id,
      codigo: entidade.sacCode,
      nome: entidade.name,
      cidade: entidade.city,
      uf: entidade.state,
    },
    envios: envios.map(serializeEnvioDetalhado),
    total: envios.length,
  };
}
