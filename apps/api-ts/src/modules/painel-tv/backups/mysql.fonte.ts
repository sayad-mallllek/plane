/**
 * Backup source from the legacy MySQL (database `backup`, table `envio_autom`), the
 * same one the intranet report reads. READ ONLY.
 *
 * Links, because none is obvious:
 *  - `envio_autom.id_entidade` is the entity code in the DESKTOP SAC
 *    (`entidades.entidades_sac_desktop_id`), which is NOT the legacy id that Plane
 *    stores (`entities.legacy_id` = `entidades.entidades_id`). The translation comes from the
 *    intranet database, which is why both databases appear here.
 *  - the system name comes from `sistemas.sistemas_nome` through
 *    `sistemas_cod_sac_desktop`; code 8 is always "Integração".
 *
 * Without `LEGACY_BACKUP_DB_URL` the factory returns the empty source: the screens show
 * "No backup data" and nothing tries to connect. The password lives only in the environment.
 *
 * The legacy MySQL does not accept TLS, so `ssl` is off on purpose.
 */

import mysql from "mysql2/promise";
import {
  buildAtrasadosDoLegado,
  buildCodigoPorSac,
  buildEnviosDoLegado,
  buildStaleSince,
  NOMES_FIXOS_DOS_SISTEMAS,
  type EnvioAutom,
} from "@modules/painel-tv/backups/legado";
import {
  FONTE_VAZIA,
  type BackupDaEntidade,
  type ConsultaDoHistorico,
  type EntidadeParaBackup,
  type EnvioDeBackup,
  type FonteDeBackups,
} from "@modules/painel-tv/backups/fonte";
import {
  buildHistoricoDoLegado,
  type EnvioDetalhado,
  type LinhaDoHistorico,
} from "@modules/painel-tv/backups/historico";

/** Time zone in which the legacy stored the DATETIME values (Campo Grande, no daylight saving time). */
const TZ_PADRAO = "-04:00";
const DIAS_DE_TOLERANCIA = 1;
const CACHE_MS = 5 * 60_000;
/** Cap of the history drawer: nobody reads more than this on a screen. */
const LIMITE_DO_HISTORICO = 300;
const NOME_DE_BASE = /^[A-Za-z0-9_]+$/;

type Opcoes = {
  url: string;
  /**
   * Intranet database on the SAME server, where `entidades` and `sistemas` are.
   * `null` (production): the code is `id_entidade` itself and the system
   * names are the fixed ones.
   */
  intranetDb: string | null;
  tz?: string;
  agora?: () => Date;
};

type Linha = Record<string, string | number | bigint | null>;

const texto = (valor: string | number | bigint | null): string => (valor === null ? "" : String(valor));

const toLinhaDoHistorico = (linha: Linha): LinhaDoHistorico => ({
  id: texto(linha.id),
  id_entidade: texto(linha.id_entidade),
  id_sistema: texto(linha.id_sistema),
  datahora_envio: texto(linha.datahora_envio),
  tamanho_banco: linha.tamanho_banco as number | null,
  nome_arquivo: linha.nome_arquivo as string | null,
  host: linha.host as string | null,
  ip_externo: linha.ip_externo as string | null,
  versao_backup: linha.versao_backup as string | null,
  corrompido: linha.corrompido as number | null,
  envio_ftp: linha.envio_ftp as number | null,
  erro_backup: linha.erro_backup as string | null,
  erro_restore: linha.erro_restore as string | null,
});

const toEnvio = (linha: Linha): EnvioAutom => ({
  id: texto(linha.id),
  id_entidade: texto(linha.id_entidade),
  id_sistema: texto(linha.id_sistema),
  datahora_envio: texto(linha.datahora_envio),
  tamanho_banco: linha.tamanho_banco as number | null,
  corrompido: linha.corrompido as number | null,
  envio_ftp: linha.envio_ftp as number | null,
  erro_backup: linha.erro_backup as string | null,
  erro_restore: linha.erro_restore as string | null,
});

/**
 * One MySQL read per key every `CACHE_MS`: the panels reload every
 * minute and on every ticket change, and a backup does not change minute by minute.
 */
function createCache<T>(agora: () => Date) {
  const guardadas = new Map<string, { em: number; dados: Promise<T> }>();
  return (chave: string, carregar: () => Promise<T>): Promise<T> => {
    const instante = agora().getTime();
    const atual = guardadas.get(chave);
    if (atual && instante - atual.em <= CACHE_MS) return atual.dados;
    const dados = carregar();
    guardadas.set(chave, { em: instante, dados });
    return dados;
  };
}

/** `2026-09-21 00:00:00` in the legacy time zone, as the column is stored. */
const comoDataDoLegado = (instante: Date, tz: string): string => {
  const offsetMinutos = Number(tz.slice(1, 3)) * 60 + Number(tz.slice(4, 6));
  const sinal = tz.startsWith("-") ? -1 : 1;
  const local = new Date(instante.getTime() + sinal * offsetMinutos * 60_000);
  return local.toISOString().slice(0, 19).replace("T", " ");
};

export function createFonteMysqlDeBackups({
  url,
  intranetDb,
  tz = TZ_PADRAO,
  agora = () => new Date(),
}: Opcoes): FonteDeBackups {
  if (intranetDb !== null && !NOME_DE_BASE.test(intranetDb)) {
    throw new Error(`Invalid intranet database: ${intranetDb}`);
  }
  const pool = mysql.createPool({ uri: url, connectionLimit: 2, ssl: undefined });
  const cache = createCache<unknown>(agora);

  const consulta = async (sql: string, params: unknown[] = []): Promise<Linha[]> => {
    const [linhas] = await pool.query(sql, params);
    return linhas as Linha[];
  };

  // `tamanho_banco > 100`: the legacy report discards uploads of that size
  // (empty database or broken file); they do not count as a backup made. The
  // date comes formatted by MySQL so the driver does not pick a time zone for us.
  const COLUNAS = `e.id, e.id_entidade, e.id_sistema,
             DATE_FORMAT(e.datahora_envio, '%Y-%m-%d %H:%i:%s') AS datahora_envio,
             e.tamanho_banco, e.corrompido, e.envio_ftp, e.erro_backup, e.erro_restore`;

  const lerUltimos = () =>
    cache("ultimos", async () => {
      const linhas = await consulta(`
        SELECT ${COLUNAS}
          FROM envio_autom e
          JOIN (SELECT u.id_entidade, u.id_sistema, MAX(u.datahora_envio) AS ultimo
                  FROM envio_autom u
                 WHERE u.tamanho_banco > 100
                 GROUP BY u.id_entidade, u.id_sistema) m
            ON m.id_entidade = e.id_entidade
           AND m.id_sistema = e.id_sistema
           AND m.ultimo = e.datahora_envio
         WHERE e.tamanho_banco > 100`);
      return linhas.map(toEnvio);
    }) as Promise<EnvioAutom[]>;

  const lerDesde = (desde: string) =>
    cache(`desde:${desde}`, async () => {
      const linhas = await consulta(
        `SELECT ${COLUNAS}
           FROM envio_autom e
          WHERE e.datahora_envio >= ? AND e.tamanho_banco > 100
          ORDER BY e.id DESC`,
        [desde]
      );
      return linhas.map(toEnvio);
    }) as Promise<EnvioAutom[]>;

  // The history shows the BROKEN upload too (it is what infra checks), so
  // no `tamanho_banco > 100` here, and it brings the columns only it uses:
  // file name, the computer it came from and the backup app version.
  const COLUNAS_DO_HISTORICO = `e.id, e.id_entidade, e.id_sistema,
             DATE_FORMAT(e.datahora_envio, '%Y-%m-%d %H:%i:%s') AS datahora_envio,
             e.tamanho_banco, e.nome_arquivo, e.host, e.ip_externo, e.versao_backup,
             e.corrompido, e.envio_ftp, e.erro_backup, e.erro_restore`;

  const lerCodigoPorLegado = (entidades: EntidadeParaBackup[]) =>
    intranetDb === null ? Promise.resolve(buildCodigoPorSac(entidades)) : lerCodigoDaIntranet();

  const lerCodigoDaIntranet = () =>
    cache("codigos", async () => {
      const linhas = await consulta(`
        SELECT entidades_id, entidades_sac_desktop_id
          FROM ${intranetDb}.entidades
         WHERE entidades_sac_desktop_id > 0`);
      return new Map(linhas.map((l) => [Number(l.entidades_id), texto(l.entidades_sac_desktop_id)]));
    }) as Promise<Map<number, string>>;

  const lerNomes = () => (intranetDb === null ? Promise.resolve(NOMES_FIXOS_DOS_SISTEMAS) : lerNomesDaIntranet());

  const lerNomesDaIntranet = () =>
    cache("nomes", async () => {
      const linhas = await consulta(`
        SELECT sistemas_cod_sac_desktop, sistemas_nome
          FROM ${intranetDb}.sistemas
         WHERE sistemas_cod_sac_desktop > 0 AND categoria = 0`);
      return new Map(linhas.map((l) => [texto(l.sistemas_cod_sac_desktop), texto(l.sistemas_nome)]));
    }) as Promise<ReadonlyMap<string, string>>;

  return {
    async findAtrasados(entidades, instante, dias = DIAS_DE_TOLERANCIA): Promise<BackupDaEntidade[]> {
      const [envios, codigoPorLegado, nomes] = await Promise.all([
        lerUltimos(),
        lerCodigoPorLegado(entidades),
        lerNomes(),
      ]);
      return buildAtrasadosDoLegado({
        entidades,
        codigoPorLegado,
        envios,
        nomes,
        staleSince: buildStaleSince(instante, dias, tz),
        tz,
      });
    },

    async findEnviosRecentes(entidades, instante, dias = DIAS_DE_TOLERANCIA): Promise<EnvioDeBackup[]> {
      const staleSince = buildStaleSince(instante, dias, tz);
      const [envios, codigoPorLegado, nomes] = await Promise.all([
        lerDesde(comoDataDoLegado(staleSince, tz)),
        lerCodigoPorLegado(entidades),
        lerNomes(),
      ]);
      return buildEnviosDoLegado({ entidades, codigoPorLegado, envios, nomes, staleSince, tz });
    },

    async findHistorico({ entidade, sistema, agora: instante, dias }: ConsultaDoHistorico): Promise<EnvioDetalhado[]> {
      const codigoPorLegado = await lerCodigoPorLegado([entidade]);
      const codigo = entidade.legacyId === null ? undefined : codigoPorLegado.get(entidade.legacyId);
      // An entity that does not exist in the desktop SAC never sent any backup.
      if (!codigo) return [];

      const desde = comoDataDoLegado(buildStaleSince(instante, dias, tz), tz);
      const [linhas, nomes] = await Promise.all([
        cache(`historico:${codigo}:${desde}`, async () =>
          consulta(
            `SELECT ${COLUNAS_DO_HISTORICO}
               FROM envio_autom e
              WHERE e.id_entidade = ? AND e.datahora_envio >= ?
              ORDER BY e.datahora_envio DESC, e.id DESC
              LIMIT ${LIMITE_DO_HISTORICO}`,
            [codigo, desde]
          )
        ) as Promise<Linha[]>,
        lerNomes(),
      ]);

      return buildHistoricoDoLegado({ linhas: linhas.map(toLinhaDoHistorico), nomes, sistema, tz });
    },
  };
}

/** A backup source being down cannot take the panel down: the list comes back empty. */
const semQuebrar = <T>(promessa: Promise<T[]>): Promise<T[]> =>
  promessa.catch((erro) => {
    console.error("[painel-tv] legacy backups unavailable:", erro?.message ?? erro);
    return [];
  });

/**
 * Which source applies in this environment. Without `LEGACY_BACKUP_DB_URL`, the empty one; a
 * connection failure also falls back to the empty one, because an overdue backup cannot take the map down.
 */
export function createFonteDeBackups(env: Record<string, string | undefined> = process.env): FonteDeBackups {
  const url = env.LEGACY_BACKUP_DB_URL?.trim();
  if (!url) return FONTE_VAZIA;
  // Only the DEV database has the intranet on the same server; in production it stays empty.
  const intranetDb = env.LEGACY_INTRANET_DB?.trim() || null;
  const fonte = createFonteMysqlDeBackups({ url, intranetDb, tz: env.LEGACY_BACKUP_TZ?.trim() || TZ_PADRAO });
  return {
    findAtrasados: (entidades, instante, dias) => semQuebrar(fonte.findAtrasados(entidades, instante, dias)),
    findEnviosRecentes: (entidades, instante, dias) => semQuebrar(fonte.findEnviosRecentes(entidades, instante, dias)),
    findHistorico: (consulta) => semQuebrar(fonte.findHistorico(consulta)),
  };
}
