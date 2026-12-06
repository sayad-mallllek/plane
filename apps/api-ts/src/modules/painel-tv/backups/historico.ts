/**
 * Backup history of ONE entity (and, when requested, of a single system).
 *
 * It is the detail the interactive panel opens when clicking an entity ×
 * system cell: each upload with date, size, file name, where it came from and the
 * four flags of the legacy report.
 *
 * Deliberate difference from the panel: here the BROKEN upload also shows up,
 * marked. The panel hides anything under 100 bytes because it does not count as a
 * backup made; whoever is checking the uploads needs precisely to see that.
 *
 * Pure: the `backup.envio_autom` rows come in as text, the finished list comes out.
 */

import { normalizeSistemaBackup, parseDataHoraLegado, ROTULO_INTEGRACAO } from "@modules/painel-tv/backups/legado";
import { SISTEMAS_DO_PAINEL } from "@modules/painel-tv/backups/painel-de-backups";

const DIAS_PADRAO = 30;
const DIAS_MAXIMO = 180;
/** Less than this is an empty database or a broken file (legacy report rule). */
const TAMANHO_MINIMO = 100;
/** The legacy stores `0` as text in place of empty; on screen that is not information. */
const VAZIO_DO_LEGADO = new Set(["", "0"]);

const SISTEMA_INTEGRACAO = 8;
const CODIGOS_DO_PAINEL = new Set<number>(SISTEMAS_DO_PAINEL);

/** A row of `envio_autom`, with the columns only the history uses. */
export type LinhaDoHistorico = {
  id: string;
  id_entidade: string;
  id_sistema: string;
  datahora_envio: string;
  tamanho_banco?: string | number | null;
  nome_arquivo?: string | null;
  host?: string | null;
  ip_externo?: string | null;
  versao_backup?: string | null;
  corrompido?: string | number | null;
  envio_ftp?: string | number | null;
  erro_backup?: string | null;
  erro_restore?: string | null;
};

export type EnvioDetalhado = {
  id: string;
  sistema: number;
  sistemaNome: string;
  enviadoEm: string;
  tamanhoBytes: number;
  arquivo: string | null;
  /** The computer that sent the backup (legacy `host`: name or IP and port). */
  origem: string | null;
  ipExterno: string | null;
  versao: string | null;
  corrompido: number;
  envioFtp: boolean;
  erroBackup: boolean;
  erroRestore: boolean;
  ok: boolean;
};

/** The history's `?dias=`: integer from 1 to 180; anything else is 30. */
export function readDiasDoHistorico(valor: unknown): number {
  const dias = Number(valor);
  if (!Number.isFinite(dias) || dias < 1) return DIAS_PADRAO;
  return Math.min(Math.floor(dias), DIAS_MAXIMO);
}

/**
 * `?sistema=`: one of the four in the panel, or none (the whole entity).
 * Returns `"invalido"` for what does not exist, because the route rejects on the FIELD.
 */
export function readSistemaDoHistorico(valor: unknown): number | null | "invalido" {
  if (valor === undefined || valor === null || String(valor).trim() === "") return null;
  const codigo = Number(valor);
  return CODIGOS_DO_PAINEL.has(codigo) ? codigo : "invalido";
}

const texto = (valor: string | null | undefined): string | null => {
  const limpo = String(valor ?? "").trim();
  return VAZIO_DO_LEGADO.has(limpo) ? null : limpo;
};

const isSim = (valor: unknown) =>
  String(valor ?? "")
    .trim()
    .toUpperCase() === "S";

const nomeDoSistema = (codigo: number, nomes: ReadonlyMap<string, string>): string =>
  codigo === SISTEMA_INTEGRACAO ? ROTULO_INTEGRACAO : (nomes.get(String(codigo)) ?? `System ${codigo}`);

type Entrada = {
  linhas: LinhaDoHistorico[];
  nomes: ReadonlyMap<string, string>;
  /**
   * Already normalized code (the integration group is 8). `null` brings the FOUR
   * of the panel: the legacy stores uploads of other systems, and showing them here
   * would make the drawer count more backups than the grid that opened it.
   */
  sistema: number | null;
  tz: string;
};

const isDoHistorico = (codigo: number, sistema: number | null) =>
  sistema === null ? CODIGOS_DO_PAINEL.has(codigo) : codigo === sistema;

export function buildHistoricoDoLegado({ linhas, nomes, sistema, tz }: Entrada): EnvioDetalhado[] {
  return linhas
    .flatMap((linha): EnvioDetalhado[] => {
      const codigo = Number(normalizeSistemaBackup(linha.id_sistema));
      if (!isDoHistorico(codigo, sistema)) return [];
      const enviadoEm = parseDataHoraLegado(linha.datahora_envio, tz);
      if (!enviadoEm) return [];

      const tamanhoBytes = Number(linha.tamanho_banco ?? 0);
      const corrompido = Number(linha.corrompido ?? 0);
      const envioFtp = Number(linha.envio_ftp ?? 0) === 1;
      const erroBackup = isSim(linha.erro_backup);
      const erroRestore = isSim(linha.erro_restore);

      return [
        {
          id: String(linha.id),
          sistema: codigo,
          sistemaNome: nomeDoSistema(codigo, nomes),
          enviadoEm,
          tamanhoBytes,
          arquivo: texto(linha.nome_arquivo),
          origem: texto(linha.host),
          ipExterno: texto(linha.ip_externo),
          versao: texto(linha.versao_backup),
          corrompido,
          envioFtp,
          erroBackup,
          erroRestore,
          ok: corrompido === 0 && envioFtp && !erroBackup && !erroRestore && tamanhoBytes > TAMANHO_MINIMO,
        },
      ];
    })
    .toSorted((a, b) => b.enviadoEm.localeCompare(a.enviadoEm) || Number(b.id) - Number(a.id));
}
