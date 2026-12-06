/**
 * Columns of the IT and Quality TV panel (`intranet/painel/painel_ti*.php`
 * and `painel_qld.php` of the SAC).
 *
 * A column is DATA, not flow: each one says the stages it collects, whether it wants
 * tickets with or without an assignee and, when it is a delivery column, how many days
 * back it looks. Changing the panel mapping is editing this list, either in the
 * code (`COLUNAS_PADRAO`) or in the workspace configuration (`panel_settings`).
 *
 * Pure: the DAO fetches the tickets, the service saves the configuration.
 */

export const PAINEIS_DO_QUADRO = ["ti", "qualidade"] as const;
export type PainelDoQuadro = (typeof PAINEIS_DO_QUADRO)[number];

export const isPainelDoQuadro = (valor: unknown): valor is PainelDoQuadro =>
  PAINEIS_DO_QUADRO.includes(valor as PainelDoQuadro);

/**
 * Column color by NAME; the screen maps it to the dark theme's validated tones
 * (categorical palette from the dataviz reference, checked for color blindness).
 * "cinza" is the neutral one: a column with no identity of its own, like "Pending".
 */
export const CORES_DA_COLUNA = ["laranja", "ouro", "verde", "azul", "roxo", "rosa", "cinza"] as const;
export type CorDaColuna = (typeof CORES_DA_COLUNA)[number];

export type RegraDaColuna = {
  chave: string;
  rotulo: string;
  cor: CorDaColuna;
  /** Names of the stages the column collects. */
  etapas: string[];
  /** `com` only tickets with an assignee, `sem` only what nobody took. */
  responsavel?: "com" | "sem";
  /** Delivery column: only what was completed in the last N days. */
  concluidoEmDias?: number;
  /** `false` takes the column out of the total and the percentage (the legacy does not sum Validated). */
  noTotal?: boolean;
  /**
   * `false` leaves the urgent tickets of this column out of the alert ("customer down").
   * In IT, what is already in Concluído (validation) is Quality's problem.
   */
  alerta?: boolean;
};

export type ChamadoDoQuadro = {
  id: string;
  etapa: string | null;
  grupo: string | null;
  prioridade: string;
  temResponsavel: boolean;
  concluidoEm: Date | null;
};

const DIA_MS = 86_400_000;

/**
 * Default mapping. IT: without an assignee is Pending, with an assignee and not
 * yet started is Assigned, "Completed" is what IT finished and is in
 * validation, "Sent" is what was already delivered to the customer.
 */
export const COLUNAS_PADRAO: Record<PainelDoQuadro, RegraDaColuna[]> = {
  ti: [
    { chave: "pendente", rotulo: "Pending", cor: "cinza", etapas: ["Pendências", "A Fazer"], responsavel: "sem" },
    { chave: "atribuido", rotulo: "Assigned", cor: "azul", etapas: ["Pendências", "A Fazer"], responsavel: "com" },
    { chave: "em_desenvolvimento", rotulo: "In development", cor: "roxo", etapas: ["Em Desenvolvimento"] },
    { chave: "concluido", rotulo: "Completed", cor: "ouro", etapas: ["Em Teste"], alerta: false },
    { chave: "enviado", rotulo: "Sent", cor: "verde", etapas: ["Concluído"], concluidoEmDias: 30, noTotal: false },
  ],
  qualidade: [
    { chave: "verificar", rotulo: "Verify", cor: "laranja", etapas: ["Triagem"] },
    { chave: "analisar", rotulo: "Analyze", cor: "ouro", etapas: ["Em Análise"] },
    { chave: "homologar", rotulo: "Validate", cor: "verde", etapas: ["Em Teste"] },
    {
      chave: "homologado",
      rotulo: "Validated",
      cor: "azul",
      etapas: ["Concluído"],
      concluidoEmDias: 7,
      noTotal: false,
    },
  ],
};

const isDentroDaJanela = (concluidoEm: Date | null, dias: number, agora: Date) =>
  concluidoEm !== null && agora.getTime() - concluidoEm.getTime() <= dias * DIA_MS;

const isDaColuna = (regra: RegraDaColuna, chamado: ChamadoDoQuadro, agora: Date): boolean => {
  if (!regra.etapas.includes(chamado.etapa ?? "")) return false;
  if (regra.responsavel && (regra.responsavel === "com") !== chamado.temResponsavel) return false;
  if (regra.concluidoEmDias === undefined) return true;
  return isDentroDaJanela(chamado.concluidoEm, regra.concluidoEmDias, agora);
};

const isNoTotal = (regra: RegraDaColuna) => regra.noTotal !== false;
const isComAlerta = (regra: RegraDaColuna) => regra.alerta !== false;

const percentualDe = (parte: number, total: number) => (total ? Math.round((parte / total) * 1000) / 10 : 0);

/**
 * Each ticket goes into ONE column: the first that wants it. That way the panel
 * total is the sum of the columns, as the legacy "(11/134)" header promises.
 */
export function buildQuadro<T extends ChamadoDoQuadro>(colunas: RegraDaColuna[], chamados: T[], agora: Date) {
  const escolhidos = chamados.map((chamado) => ({
    chamado,
    regra: colunas.find((regra) => isDaColuna(regra, chamado, agora)),
  }));
  const daColuna = (regra: RegraDaColuna) => escolhidos.filter((e) => e.regra === regra).map((e) => e.chamado);
  const total = escolhidos.filter((e) => e.regra && isNoTotal(e.regra)).length;

  return {
    total,
    colunas: colunas.map((regra) => {
      const lista = daColuna(regra);
      return {
        chave: regra.chave,
        rotulo: regra.rotulo,
        cor: regra.cor,
        total: lista.length,
        percentual: isNoTotal(regra) ? percentualDe(lista.length, total) : null,
        chamados: lista,
      };
    }),
    urgentes: escolhidos
      .filter((e) => e.regra && isNoTotal(e.regra) && isComAlerta(e.regra) && e.chamado.prioridade === "urgent")
      .map((e) => e.chamado),
  };
}

/** What the DAO needs to fetch: the column stages and the cutoff date for completed tickets. */
export function buildFiltroDoQuadro(colunas: RegraDaColuna[], agora: Date) {
  const janelas = colunas.map((c) => c.concluidoEmDias).filter((d): d is number => d !== undefined);
  const maiorJanela = janelas.length ? Math.max(...janelas) : null;
  return {
    etapas: [...new Set(colunas.flatMap((c) => c.etapas))],
    concluidosDesde: maiorJanela === null ? null : new Date(agora.getTime() - maiorJanela * DIA_MS),
  };
}

export type ErroDeCampo = { path: string; message: string };

const CORES = new Set<string>(CORES_DA_COLUNA);

const readEtapas = (valor: unknown): string[] =>
  Array.isArray(valor) ? valor.map((v) => String(v).trim()).filter(Boolean) : [];

const readDias = (valor: unknown): number | undefined => {
  const dias = Number(valor);
  return Number.isFinite(dias) && dias > 0 ? Math.floor(dias) : undefined;
};

function parseColuna(bruta: Record<string, unknown>, indice: number): { coluna?: RegraDaColuna; erros: ErroDeCampo[] } {
  const prefixo = `columns[${indice}]`;
  const erros: ErroDeCampo[] = [];
  const chave = String(bruta.chave ?? "").trim();
  const rotulo = String(bruta.rotulo ?? "").trim();
  const cor = String(bruta.cor ?? "").trim();
  const etapas = readEtapas(bruta.etapas);
  const responsavel = bruta.responsavel === undefined || bruta.responsavel === null ? "" : String(bruta.responsavel);

  if (!chave) erros.push({ path: `${prefixo}.chave`, message: "Enter the column key." });
  if (!rotulo) erros.push({ path: `${prefixo}.rotulo`, message: "Enter the column name." });
  if (!CORES.has(cor)) erros.push({ path: `${prefixo}.cor`, message: `Unknown color: ${cor || "(empty)"}.` });
  if (!etapas.length) erros.push({ path: `${prefixo}.etapas`, message: "Choose at least one stage." });
  if (responsavel && responsavel !== "com" && responsavel !== "sem") {
    erros.push({ path: `${prefixo}.responsavel`, message: "Use com, sem or leave blank." });
  }
  if (erros.length) return { erros };

  const dias = readDias(bruta.concluido_em_dias ?? bruta.concluidoEmDias);
  return {
    erros,
    coluna: {
      chave,
      rotulo,
      cor: cor as CorDaColuna,
      etapas,
      ...(responsavel ? { responsavel: responsavel as "com" | "sem" } : {}),
      ...(dias === undefined ? {} : { concluidoEmDias: dias }),
      ...((bruta.no_total ?? bruta.noTotal) === false ? { noTotal: false } : {}),
      ...(bruta.alerta === false ? { alerta: false } : {}),
    },
  };
}

/** Configuration coming from the screen. One refusal per field, with the column index. */
export function parseColunasDoPainel(valor: unknown): { colunas: RegraDaColuna[]; erros: ErroDeCampo[] } {
  if (!Array.isArray(valor) || !valor.length) {
    return { colunas: [], erros: [{ path: "columns", message: "Choose at least one column." }] };
  }
  const analisadas = valor.map((bruta, i) => parseColuna((bruta ?? {}) as Record<string, unknown>, i));
  return {
    colunas: analisadas.map((a) => a.coluna).filter((c): c is RegraDaColuna => !!c),
    erros: analisadas.flatMap((a) => a.erros),
  };
}

/**
 * Columns that apply to the panel: those saved by the workspace or, without them (or with a
 * configuration that fails validation), the code default. The panel never
 * goes blank because of a broken configuration.
 */
export function readColunasDoPainel(painel: PainelDoQuadro, gravadas: unknown): RegraDaColuna[] {
  const { colunas, erros } = parseColunasDoPainel(gravadas);
  return erros.length ? COLUNAS_PADRAO[painel] : colunas;
}
