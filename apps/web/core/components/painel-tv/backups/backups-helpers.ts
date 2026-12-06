/**
 * Backups panel rules: the types the route returns and everything the filter
 * bar does with them (search by entity, system, status and sorting).
 *
 * Pure on purpose: no React and no network, so the test runs without a
 * browser. The screen only assembles the result.
 *
 * The filters live in the URL because the panel is shared by link: whoever opens
 * the address sees exactly the same list as whoever sent it.
 */

export type TBackupEnviado = {
  sistema: number;
  sistema_nome: string;
  enviado_em: string;
  tamanho: string;
  corrompido: number;
  envio_ftp: boolean;
  erro_backup: boolean;
  erro_restore: boolean;
  ok: boolean;
};

export type TEntidadeSemBackup = {
  id: string;
  codigo: number | null;
  nome: string;
  cidade: string | null;
  uf: string | null;
  expira_em: string | null;
  ultimo_em: string | null;
  dias: number | null;
};

export type TEntidadeComBackup = {
  id: string;
  codigo: number | null;
  nome: string;
  cidade: string | null;
  uf: string | null;
  expira_em: string | null;
  backups: TBackupEnviado[];
  com_problema: number;
};

export type TContadoresDoBackup = {
  entidades_atrasadas: number;
  entidades_com_backup: number;
  backups_recebidos: number;
  maior_atraso_dias: number;
  com_problema: number;
  /** Active entities that never sent a backup: it is not a delay, it is who does not do it. */
  nao_fazem_backup: number;
};

export type TPainelDeBackups = {
  gerado_em: string;
  uf: string | null;
  ufs: string[];
  dias: number;
  sem_backup: TEntidadeSemBackup[];
  enviados: TEntidadeComBackup[];
  contadores: TContadoresDoBackup;
};

/** A submission in the history of an entity × system (route `/backups/historico/`). */
export type TEnvioDoHistorico = {
  id: string;
  sistema: number;
  sistema_nome: string;
  enviado_em: string;
  tamanho_bytes: number;
  tamanho: string;
  arquivo: string | null;
  origem: string | null;
  ip_externo: string | null;
  versao: string | null;
  corrompido: number;
  envio_ftp: boolean;
  erro_backup: boolean;
  erro_restore: boolean;
  ok: boolean;
};

export type THistoricoDeBackups = {
  gerado_em: string;
  dias: number;
  sistema: number | null;
  entidade: { id: string; codigo: number | null; nome: string; cidade: string | null; uf: string | null };
  envios: TEnvioDoHistorico[];
  total: number;
};

/** The four systems that back up in the legacy report. */
export const SISTEMAS_DO_BACKUP = [
  { codigo: 1, nome: "Contabilidade" },
  { codigo: 3, nome: "ARH" },
  { codigo: 4, nome: "SIART" },
  { codigo: 8, nome: "Integração" },
] as const;

const CODIGOS_DE_SISTEMA = new Set<number>(SISTEMAS_DO_BACKUP.map((s) => s.codigo));

export const SITUACOES_DO_BACKUP = ["em-dia", "atrasado", "nunca"] as const;
export type SituacaoDoBackup = (typeof SITUACOES_DO_BACKUP)[number];

export const ROTULO_DA_SITUACAO: Record<SituacaoDoBackup, string> = {
  "em-dia": "Up to date",
  atrasado: "Overdue",
  nunca: "Never sent",
};

export const isSituacaoDoBackup = (valor: unknown): valor is SituacaoDoBackup =>
  SITUACOES_DO_BACKUP.includes(valor as SituacaoDoBackup);

export const ORDENS_DO_BACKUP = ["atraso", "entidade", "problema"] as const;
export type OrdemDoBackup = (typeof ORDENS_DO_BACKUP)[number];

export const ROTULO_DA_ORDEM: Record<OrdemDoBackup, string> = {
  atraso: "Most overdue first",
  entidade: "Entity (A to Z)",
  problema: "With issues first",
};

const isOrdemDoBackup = (valor: unknown): valor is OrdemDoBackup => ORDENS_DO_BACKUP.includes(valor as OrdemDoBackup);

export type FiltrosDoBackup = {
  /** Quick search: matches the name or the code of the entity. */
  entidade: string;
  sistema: number | null;
  situacao: SituacaoDoBackup | null;
  ordem: OrdemDoBackup;
};

export const FILTROS_PADRAO: FiltrosDoBackup = { entidade: "", sistema: null, situacao: null, ordem: "atraso" };

const readSistema = (valor: string | null): number | null => {
  const codigo = Number(valor);
  return valor !== null && CODIGOS_DE_SISTEMA.has(codigo) ? codigo : null;
};

export function readFiltrosDaUrl(busca: string): FiltrosDoBackup {
  const parametros = new URLSearchParams(busca);
  const situacao = parametros.get("situacao");
  const ordem = parametros.get("ordem");
  return {
    entidade: parametros.get("entidade")?.trim() ?? "",
    sistema: readSistema(parametros.get("sistema")),
    situacao: isSituacaoDoBackup(situacao) ? situacao : null,
    ordem: isOrdemDoBackup(ordem) ? ordem : FILTROS_PADRAO.ordem,
  };
}

/**
 * The URL with the filters applied, keeping what was already there (the TV key,
 * the state, the sound). A filter at its default LEAVES the address: a short link is a link that can be read.
 */
export function buildBuscaDosFiltros(
  busca: string,
  filtros: Partial<FiltrosDoBackup>,
  dias: number | null,
  interativo = true
): string {
  const parametros = new URLSearchParams(busca);
  const completos = { ...readFiltrosDaUrl(busca), ...filtros };
  const escrever = (nome: string, valor: string | null) =>
    valor ? parametros.set(nome, valor) : parametros.delete(nome);

  escrever("entidade", completos.entidade.trim() || null);
  escrever("sistema", completos.sistema === null ? null : String(completos.sistema));
  escrever("situacao", completos.situacao);
  escrever("ordem", completos.ordem === FILTROS_PADRAO.ordem ? null : completos.ordem);
  escrever("dias", dias === null ? null : String(dias));
  escrever("interativo", interativo ? "1" : null);

  return parametros.toString();
}

/** Compares text without accents and case: whoever searches "navirai" wants Naviraí. */
export const normalizeTexto = (texto: string): string =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** No submission in the period: had a backup at some point, or never had any. */
export const readSituacaoDaEntidade = ({
  dias,
  enviou,
}: {
  dias: number | null;
  enviou: boolean;
}): SituacaoDoBackup => {
  if (enviou) return "em-dia";
  return dias === null ? "nunca" : "atrasado";
};

const casaComABusca = (entidade: { nome: string; codigo: number | null }, termo: string): boolean => {
  const procurado = normalizeTexto(termo);
  if (!procurado) return true;
  return normalizeTexto(entidade.nome).includes(procurado) || String(entidade.codigo ?? "").includes(procurado);
};

const ATRASO_DESCONHECIDO = Number.MAX_SAFE_INTEGER;

const porAtraso = (a: TEntidadeSemBackup, b: TEntidadeSemBackup) =>
  (b.dias ?? ATRASO_DESCONHECIDO) - (a.dias ?? ATRASO_DESCONHECIDO);

const porNome = (a: { nome: string }, b: { nome: string }) => a.nome.localeCompare(b.nome, "pt-BR");

const porProblema = (a: TEntidadeComBackup, b: TEntidadeComBackup) => b.com_problema - a.com_problema || porNome(a, b);

/** Each sort is an entry of the map, never an `if` per button. */
const ORDENACAO: Record<
  OrdemDoBackup,
  {
    semBackup: (a: TEntidadeSemBackup, b: TEntidadeSemBackup) => number;
    enviados: (a: TEntidadeComBackup, b: TEntidadeComBackup) => number;
  }
> = {
  atraso: { semBackup: porAtraso, enviados: porProblema },
  entidade: { semBackup: porNome, enviados: porNome },
  problema: { semBackup: porAtraso, enviados: porProblema },
};

/** The chosen status says which list survives; with no filter, both stay. */
const ACEITA_SEM_BACKUP: Record<SituacaoDoBackup, (entidade: TEntidadeSemBackup) => boolean> = {
  "em-dia": () => false,
  atrasado: (entidade) => entidade.dias !== null,
  nunca: (entidade) => entidade.dias === null,
};

const buildContadores = (
  semBackup: TEntidadeSemBackup[],
  enviados: TEntidadeComBackup[],
  naoFazemBackup: number
): TContadoresDoBackup => {
  const recebidos = enviados.flatMap((e) => e.backups);
  return {
    entidades_atrasadas: semBackup.length,
    entidades_com_backup: enviados.length,
    backups_recebidos: recebidos.length,
    maior_atraso_dias: semBackup.reduce<number>((maior, e) => Math.max(maior, e.dias ?? 0), 0),
    com_problema: recebidos.filter((b) => !b.ok).length,
    nao_fazem_backup: naoFazemBackup,
  };
};

/**
 * The panel already filtered and sorted, with the counters redone: the number at the
 * top must count what is on the screen, otherwise the filter becomes a lie.
 *
 * Whoever has no backup at all keeps showing with the system filter
 * on: the backup of the chosen system is missing too.
 */
export function filterPainelDeBackups(painel: TPainelDeBackups, filtros: FiltrosDoBackup): TPainelDeBackups {
  const aceitaSituacao = filtros.situacao ? ACEITA_SEM_BACKUP[filtros.situacao] : () => true;
  const ordenacao = ORDENACAO[filtros.ordem];

  const semBackup = painel.sem_backup
    .filter((entidade) => casaComABusca(entidade, filtros.entidade) && aceitaSituacao(entidade))
    // The web TypeScript lib has no `toSorted`; the array is new (came out of the filter).
    // oxlint-disable-next-line unicorn/no-array-sort
    .sort(ordenacao.semBackup);

  const enviados =
    filtros.situacao && filtros.situacao !== "em-dia"
      ? []
      : painel.enviados
          .filter((entidade) => casaComABusca(entidade, filtros.entidade))
          // Copy on purpose: the entity must keep the backups of the chosen system
          // without touching what SWR stored.
          // oxlint-disable-next-line oxc/no-map-spread
          .map((entidade) => {
            const backups =
              filtros.sistema === null
                ? entidade.backups
                : entidade.backups.filter((b) => b.sistema === filtros.sistema);
            return { ...entidade, backups, com_problema: backups.filter((b) => !b.ok).length };
          })
          .filter((entidade) => entidade.backups.length > 0)
          // oxlint-disable-next-line unicorn/no-array-sort
          .sort(ordenacao.enviados);

  return {
    ...painel,
    sem_backup: semBackup,
    enviados,
    contadores: buildContadores(semBackup, enviados, painel.contadores.nao_fazem_backup ?? 0),
  };
}
