/**
 * Rules of the legacy backup report (`siteintranet/backup/relatorio_backup.php`),
 * the same ones the backup-manager plugin already implemented and tested. Pure: the
 * `backup.envio_autom` rows come in as text, the latest upload per pair comes out.
 *
 * Two traps the legacy table holds:
 *  - the DATETIME comes without a time zone; the legacy writes in `-04:00`, so the reading has
 *    to state the time zone, and not let the driver decide;
 *  - every system that uses the INTEGRATION database writes a single backup, with
 *    code 8. Without this, ten systems would appear with no backup.
 */

import type { BackupDaEntidade, EntidadeParaBackup, EnvioDeBackup } from "@modules/painel-tv/backups/fonte";

const SISTEMAS_DO_BANCO_INTEGRACAO = new Set(["8", "9", "10", "11", "12", "13", "15", "18", "21", "22", "23"]);
const SISTEMA_INTEGRACAO = "8";
/** The systems that make backups (already normalized): the rest of the legacy does not count. */
const SISTEMAS_ACOMPANHADOS = new Set(["1", "3", "4", SISTEMA_INTEGRACAO]);

/**
 * Service desk codes that the legacy report (`relatorio_backup.php`) leaves out:
 * Quality itself (79) and test or deactivated entities in the service desk.
 */
export const ENTIDADES_FORA_DO_BACKUP: ReadonlySet<string> = new Set([
  "79",
  "288",
  "291",
  "323",
  "356",
  "268",
  "358",
  "363",
  "239",
  "305",
  "361",
]);
export const ROTULO_INTEGRACAO = "Integração";

/**
 * Names of the tracked systems, without depending on the intranet's `sistemas`
 * table: in production the backups database and the intranet live on different
 * servers, and the list is closed (1, 3, 4 and the integration database group).
 */
export const NOMES_FIXOS_DOS_SISTEMAS: ReadonlyMap<string, string> = new Map([
  ["1", "Contabilidade"],
  ["3", "ARH"],
  ["4", "SIART"],
  [SISTEMA_INTEGRACAO, ROTULO_INTEGRACAO],
]);

/**
 * Without the intranet, the code `envio_autom` uses is the `sacCode` stored on the
 * entity (desktop service desk code, which the sync with the intranet maintains).
 * The `legacyId` is a DIFFERENT number (intranet id): only 41 of 269 coincide.
 */
export const buildCodigoPorSac = (entidades: EntidadeParaBackup[]): Map<number, string> =>
  new Map(
    entidades
      .filter(
        (e): e is EntidadeParaBackup & { legacyId: number; sacCode: number } =>
          e.legacyId !== null && e.sacCode !== null
      )
      .map((e) => [e.legacyId, String(e.sacCode)])
  );

const DATA_HORA_LEGADO = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;
const OFFSET = /^([+-])(\d{2}):(\d{2})$/;
const DIA_MS = 86_400_000;

export const normalizeSistemaBackup = (sistema: string): string => {
  const codigo = sistema.trim();
  return SISTEMAS_DO_BANCO_INTEGRACAO.has(codigo) ? SISTEMA_INTEGRACAO : codigo;
};

const parseOffsetMinutos = (tzOffset: string): number => {
  const partes = OFFSET.exec(tzOffset.trim());
  if (!partes) return 0;
  const minutos = Number(partes[2]) * 60 + Number(partes[3]);
  return partes[1] === "-" ? -minutos : minutos;
};

/** Legacy MySQL DATETIME (local time, no time zone) → ISO in UTC. */
export function parseDataHoraLegado(valor: string, tzOffset: string): string | null {
  const partes = DATA_HORA_LEGADO.exec(valor.trim());
  if (!partes) return null;
  const [ano = 0, mes = 0, dia = 0, hora = 0, minuto = 0, segundo = 0] = partes.slice(1).map(Number);
  if (!ano || !mes || !dia) return null;
  const utc = Date.UTC(ano, mes - 1, dia, hora, minuto, segundo) - parseOffsetMinutos(tzOffset) * 60_000;
  return new Date(utc).toISOString();
}

/** Local midnight of (today − N days): a backup from then on is up to date. */
export function buildStaleSince(agora: Date, dias: number, tzOffset: string): Date {
  const atraso = Math.max(1, Math.floor(dias) || 1);
  const offsetMs = parseOffsetMinutos(tzOffset) * 60_000;
  const local = new Date(agora.getTime() + offsetMs);
  const meiaNoiteLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  return new Date(meiaNoiteLocal - atraso * DIA_MS - offsetMs);
}

export type EnvioAutom = {
  id: string;
  id_entidade: string;
  id_sistema: string;
  datahora_envio: string;
  /** Only in the backups panel queries; the map's side list does not need it. */
  tamanho_banco?: string | number | null;
  corrompido?: string | number | null;
  envio_ftp?: string | number | null;
  erro_backup?: string | null;
  erro_restore?: string | null;
};

const isMaisRecente = (novo: EnvioAutom, atual: EnvioAutom | undefined) => {
  if (!atual) return true;
  if (novo.datahora_envio !== atual.datahora_envio) return novo.datahora_envio > atual.datahora_envio;
  return Number(novo.id) > Number(atual.id);
};

/** Key `<entity>|<already normalized system>` → latest upload. */
export function readUltimoEnvioPorPar(envios: EnvioAutom[]): Map<string, EnvioAutom> {
  return envios.reduce((mapa, envio) => {
    const chave = `${envio.id_entidade.trim()}|${normalizeSistemaBackup(envio.id_sistema)}`;
    if (isMaisRecente(envio, mapa.get(chave))) mapa.set(chave, envio);
    return mapa;
  }, new Map<string, EnvioAutom>());
}

const nomeDoSistema = (codigo: string, nomes: ReadonlyMap<string, string>): string => {
  if (codigo === SISTEMA_INTEGRACAO) return ROTULO_INTEGRACAO;
  return nomes.get(codigo) ?? `System ${codigo}`;
};

type EntradaDoLegado = {
  entidades: EntidadeParaBackup[];
  /** Legacy entity id in Plane (`entidades_id`) → desktop service desk code. */
  codigoPorLegado: Map<number, string>;
  envios: EnvioAutom[];
  nomes: ReadonlyMap<string, string>;
  staleSince: Date;
  tz: string;
};

/**
 * Overdue entities, as the legacy report counts them: the delay belongs to the ENTITY,
 * not to the entity × system pair. It is enough for one of the four systems to have uploaded
 * within the window for it to be up to date; stalled is whoever uploaded nothing. What
 * comes back is the entity's most recent upload, with its system. Whoever never
 * uploaded in the four systems does not make backups and is left out. Uploads from an entity
 * that was not migrated are ignored: the side list only speaks of customers that exist here.
 */
export function buildAtrasadosDoLegado(entrada: EntradaDoLegado): BackupDaEntidade[] {
  const porCodigo = indexEntidadesPorCodigo(entrada.entidades, entrada.codigoPorLegado);
  const ultimos = [...readUltimoEnvioPorPar(entrada.envios).values()].filter((envio) =>
    SISTEMAS_ACOMPANHADOS.has(normalizeSistemaBackup(envio.id_sistema))
  );
  const maisRecentePorEntidade = ultimos.reduce((mapa, envio) => {
    const codigo = envio.id_entidade.trim();
    if (isMaisRecente(envio, mapa.get(codigo))) mapa.set(codigo, envio);
    return mapa;
  }, new Map<string, EnvioAutom>());

  return [...maisRecentePorEntidade.entries()].flatMap(([codigo, envio]) => {
    const entidade = porCodigo.get(codigo);
    if (!entidade || ENTIDADES_FORA_DO_BACKUP.has(codigo)) return [];
    const ultimoEm = parseDataHoraLegado(envio.datahora_envio, entrada.tz);
    if (ultimoEm && new Date(ultimoEm) >= entrada.staleSince) return [];
    return [
      {
        entityId: entidade.id,
        entidade: entidade.nome,
        sistema: nomeDoSistema(normalizeSistemaBackup(envio.id_sistema), entrada.nomes),
        ultimoEm,
      },
    ];
  });
}

/**
 * Plane entity of each upload, by service desk code. Uploads from an entity that
 * was not migrated are ignored: the panels only speak of customers that exist here.
 */
export function indexEntidadesPorCodigo(
  entidades: EntidadeParaBackup[],
  codigoPorLegado: Map<number, string>
): Map<string, EntidadeParaBackup> {
  return new Map(
    entidades
      .map((e) => [e.legacyId === null ? undefined : codigoPorLegado.get(e.legacyId), e] as const)
      .filter((par): par is readonly [string, EntidadeParaBackup] => par[0] !== undefined)
  );
}

const isSim = (valor: unknown) =>
  String(valor ?? "")
    .trim()
    .toUpperCase() === "S";

/** The recent uploads with the legacy report flags. */
export function buildEnviosDoLegado(entrada: EntradaDoLegado): EnvioDeBackup[] {
  const porCodigo = indexEntidadesPorCodigo(entrada.entidades, entrada.codigoPorLegado);

  return [...readUltimoEnvioPorPar(entrada.envios).values()].flatMap((envio) => {
    const entidade = porCodigo.get(envio.id_entidade.trim());
    const enviadoEm = parseDataHoraLegado(envio.datahora_envio, entrada.tz);
    if (!entidade || !enviadoEm) return [];
    const sistema = normalizeSistemaBackup(envio.id_sistema);
    return [
      {
        entityId: entidade.id,
        sistema: Number(sistema),
        sistemaNome: nomeDoSistema(sistema, entrada.nomes),
        enviadoEm,
        tamanhoBytes: Number(envio.tamanho_banco ?? 0),
        corrompido: Number(envio.corrompido ?? 0),
        envioFtp: Number(envio.envio_ftp ?? 0) === 1,
        erroBackup: isSim(envio.erro_backup),
        erroRestore: isSim(envio.erro_restore),
      },
    ];
  });
}
