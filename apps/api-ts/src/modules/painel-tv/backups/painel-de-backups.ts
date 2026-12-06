/**
 * Backups TV panel, in the format of the legacy report
 * (`siteintranet/backup/relatorio_backup.php`): who has had no backup for more than
 * N days and, for those who sent one, each backup with the database, FTP,
 * backup error and restore error flags.
 *
 * Only the four systems that make backups in the report: Contabilidade (1), ARH
 * (3), SIART (4) and Integração (8); the integration database group already arrives
 * normalized as 8 (`legado.ts`).
 *
 * Pure: entities, uploads and overdue items come in ready.
 */

import { ENTIDADES_FORA_DO_BACKUP } from "@modules/painel-tv/backups/legado";
import type { BackupDaEntidade, EnvioDeBackup } from "@modules/painel-tv/backups/fonte";

export const SISTEMAS_DO_PAINEL = [1, 3, 4, 8] as const;
const DO_PAINEL = new Set<number>(SISTEMAS_DO_PAINEL);

const DIA_MS = 86_400_000;

export type EntidadeDoBackup = {
  id: string;
  /** Code in the desktop SAC; without it the entity does not exist for backups. */
  codigo: number | null;
  nome: string;
  cidade: string | null;
  uf: string | null;
  /** SAC release/expiry date; still no source here (see .claude/paineis-tv.md). */
  expiraEm: string | null;
};

type Entrada = {
  entidades: EntidadeDoBackup[];
  envios: EnvioDeBackup[];
  atrasados: BackupDaEntidade[];
  agora: Date;
  dias: number;
  uf?: string | null;
};

const UNIDADES: { limite: number; divisor: number; sufixo: string }[] = [
  { limite: 1024, divisor: 1, sufixo: "B" },
  { limite: 1_048_576, divisor: 1024, sufixo: "KB" },
  { limite: 1_073_741_824, divisor: 1_048_576, sufixo: "MB" },
  { limite: Number.MAX_SAFE_INTEGER, divisor: 1_073_741_824, sufixo: "GB" },
];

/** "5 MB", as the legacy report writes it. */
export function formatTamanho(bytes: number): string {
  const unidade = UNIDADES.find((u) => bytes < u.limite) ?? UNIDADES[UNIDADES.length - 1]!;
  const valor = Math.round((bytes / unidade.divisor) * 100) / 100;
  return `${valor} ${unidade.sufixo}`;
}

const diasDesde = (instante: string | null, agora: Date): number | null =>
  instante === null ? null : Math.max(0, Math.floor((agora.getTime() - new Date(instante).getTime()) / DIA_MS));

/** Green in the legacy: database intact, FTP sent and no error. */
const isEnvioOk = (envio: EnvioDeBackup) =>
  envio.corrompido === 0 && envio.envioFtp && !envio.erroBackup && !envio.erroRestore;

const serializeEnvio = (envio: EnvioDeBackup) => ({
  sistema: envio.sistema,
  sistema_nome: envio.sistemaNome,
  enviado_em: envio.enviadoEm,
  tamanho_bytes: envio.tamanhoBytes,
  tamanho: formatTamanho(envio.tamanhoBytes),
  corrompido: envio.corrompido,
  envio_ftp: envio.envioFtp,
  erro_backup: envio.erroBackup,
  erro_restore: envio.erroRestore,
  ok: isEnvioOk(envio),
});

const readUf = (entidade: EntidadeDoBackup) => (entidade.uf ?? "").trim().toUpperCase();

export function buildPainelDeBackups({ entidades, envios, atrasados, agora, dias, uf }: Entrada) {
  // Without a SAC code there is no backup; and the fixed list of the legacy report
  // (Quality, test entities) stays out of the whole panel.
  const doSac = entidades.filter((e) => e.codigo !== null && !ENTIDADES_FORA_DO_BACKUP.has(String(e.codigo)));
  const ufs = [...new Set(doSac.map(readUf).filter(Boolean))].toSorted();
  const filtro = (uf ?? "").trim().toUpperCase();
  const escolhidas = filtro ? doSac.filter((e) => readUf(e) === filtro) : doSac;

  const doPainel = envios.filter((e) => DO_PAINEL.has(e.sistema));
  const porEntidade = new Map<string, EnvioDeBackup[]>();
  for (const envio of doPainel) porEntidade.set(envio.entityId, [...(porEntidade.get(envio.entityId) ?? []), envio]);

  // The "last backup" of whoever was left out is the most recent among the systems.
  const ultimoPorEntidade = new Map<string, string | null>();
  for (const atrasado of atrasados) {
    const atual = ultimoPorEntidade.get(atrasado.entityId) ?? null;
    if (!atual || (atrasado.ultimoEm && atrasado.ultimoEm > atual)) {
      ultimoPorEntidade.set(atrasado.entityId, atrasado.ultimoEm);
    }
  }

  // Whoever never sent anything in the four systems does not make backups (a council with no
  // system, a contract-only entity): it is not overdue, it only enters the count.
  const naoFazemBackup = escolhidas.filter((e) => !porEntidade.has(e.id) && !ultimoPorEntidade.has(e.id));

  const semBackup = escolhidas
    .filter((entidade) => !porEntidade.has(entidade.id) && ultimoPorEntidade.has(entidade.id))
    .map((entidade) => {
      const ultimo = ultimoPorEntidade.get(entidade.id) ?? null;
      return {
        id: entidade.id,
        codigo: entidade.codigo,
        nome: entidade.nome,
        cidade: entidade.cidade,
        uf: entidade.uf,
        expira_em: entidade.expiraEm,
        ultimo_em: ultimo,
        dias: diasDesde(ultimo, agora),
      };
    })
    .toSorted((a, b) => (b.dias ?? Number.MAX_SAFE_INTEGER) - (a.dias ?? Number.MAX_SAFE_INTEGER));

  const enviados = escolhidas
    .filter((entidade) => porEntidade.has(entidade.id))
    .map((entidade) => {
      const backups = (porEntidade.get(entidade.id) ?? [])
        .toSorted((a, b) => a.sistema - b.sistema)
        .map(serializeEnvio);
      return {
        id: entidade.id,
        codigo: entidade.codigo,
        nome: entidade.nome,
        cidade: entidade.cidade,
        uf: entidade.uf,
        expira_em: entidade.expiraEm,
        backups,
        com_problema: backups.filter((b) => !b.ok).length,
      };
    })
    .toSorted((a, b) => b.com_problema - a.com_problema || a.nome.localeCompare(b.nome, "pt-BR"));

  const recebidos = enviados.flatMap((e) => e.backups);

  return {
    uf: filtro || null,
    ufs,
    dias,
    sem_backup: semBackup,
    enviados,
    contadores: {
      entidades_atrasadas: semBackup.length,
      entidades_com_backup: enviados.length,
      backups_recebidos: recebidos.length,
      maior_atraso_dias: semBackup.reduce<number>((maior, e) => Math.max(maior, e.dias ?? 0), 0),
      com_problema: recebidos.filter((b) => !b.ok).length,
      nao_fazem_backup: naoFazemBackup.length,
    },
  };
}
