/**
 * Ticket type (Correção, Melhoria, Projeto) read from the labels. In the service desk it was the
 * column `chamados_atividade`; here it is the default label of the same name
 * (`DEFAULT_LABELS` from @utils/project-defaults). A ticket with none of them is "Other".
 */
export const TIPOS_DE_CHAMADO = ["correcao", "melhoria", "projeto", "outros"] as const;
export type TipoDoChamado = (typeof TIPOS_DE_CHAMADO)[number];

export const ROTULO_DO_TIPO: Record<TipoDoChamado, string> = {
  correcao: "Fix",
  melhoria: "Improvement",
  projeto: "Project",
  outros: "Other",
};

/** Tie-break order when the ticket has more than one type label. */
const PRECEDENCIA: readonly TipoDoChamado[] = ["correcao", "melhoria", "projeto"];

export const normalizeTexto = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

export function resolveTipoDoChamado(etiquetas: string[]): TipoDoChamado {
  const normalizadas = new Set(etiquetas.map(normalizeTexto));
  return PRECEDENCIA.find((tipo) => normalizadas.has(tipo)) ?? "outros";
}

export type ContagemPorTipo = Record<TipoDoChamado, number> & { total: number };

export const createContagemPorTipo = (): ContagemPorTipo => ({
  correcao: 0,
  melhoria: 0,
  projeto: 0,
  outros: 0,
  total: 0,
});

export function addAoTipo(contagem: ContagemPorTipo, tipo: TipoDoChamado): void {
  contagem[tipo]++;
  contagem.total++;
}
