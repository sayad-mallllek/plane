/**
 * Ticket balance by month or by year (`balanco_mensal_chamados.php` and
 * `balanco_anual_chamados.php` of the SAC), with cumulative balance.
 *
 *  - previous balance: tickets opened before the period and not yet closed at its start;
 *  - opened / closed: within the period;
 *  - difference: closed minus opened (it was the "balance" of the SAC monthly balance);
 *  - current balance: previous balance + opened - closed (the "balance" of the annual one).
 *
 * Month and year in Brasília time. Cancelled also leaves the balance: the balance is what
 * remains open. Pure.
 */
import { fromBrasilia, toBrasilia } from "@modules/reports/comum/periodo";

export const GRANULARIDADES = ["mes", "ano"] as const;
export type Granularidade = (typeof GRANULARIDADES)[number];

export const isGranularidade = (valor: unknown): valor is Granularidade =>
  GRANULARIDADES.includes(valor as Granularidade);

export type ChamadoDoBalanco = { criadoEm: Date; encerradoEm: Date | null };

export type LinhaDoBalanco = {
  periodo: string;
  inicio: Date;
  saldo_anterior: number;
  abertos: number;
  encerrados: number;
  diferenca: number;
  saldo_atual: number;
};

type Balde = { chave: string; inicio: Date; fim: Date };

type EstrategiaDeBalde = {
  chave: (local: Date) => string;
  /** Start (Brasília clock) of the bucket that contains `local`. */
  inicioDoBalde: (local: Date) => Date;
  /** Start (Brasília clock) of the next bucket. */
  proximo: (inicioLocal: Date) => Date;
};

const ESTRATEGIAS: Record<Granularidade, EstrategiaDeBalde> = {
  mes: {
    chave: (local) => local.toISOString().slice(0, 7),
    inicioDoBalde: (local) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1)),
    proximo: (inicio) => new Date(Date.UTC(inicio.getUTCFullYear(), inicio.getUTCMonth() + 1, 1)),
  },
  ano: {
    chave: (local) => String(local.getUTCFullYear()),
    inicioDoBalde: (local) => new Date(Date.UTC(local.getUTCFullYear(), 0, 1)),
    proximo: (inicio) => new Date(Date.UTC(inicio.getUTCFullYear() + 1, 0, 1)),
  },
};

function buildBaldes(inicio: Date, fim: Date, estrategia: EstrategiaDeBalde): Balde[] {
  const baldes: Balde[] = [];
  const fimLocal = toBrasilia(fim);
  for (let local = estrategia.inicioDoBalde(toBrasilia(inicio)); local <= fimLocal; local = estrategia.proximo(local)) {
    baldes.push({
      chave: estrategia.chave(local),
      inicio: fromBrasilia(local),
      fim: fromBrasilia(estrategia.proximo(local)),
    });
  }
  return baldes;
}

const isEntre = (d: Date | null, inicio: Date, fim: Date) => !!d && d >= inicio && d < fim;

const isAbertoEm = (instante: Date) => (c: ChamadoDoBalanco) =>
  c.criadoEm < instante && (!c.encerradoEm || c.encerradoEm >= instante);

export function buildBalanco(params: {
  chamados: ChamadoDoBalanco[];
  inicio: Date;
  fim: Date;
  granularidade: Granularidade;
}) {
  const { chamados, inicio, fim, granularidade } = params;
  const baldes = buildBaldes(inicio, fim, ESTRATEGIAS[granularidade]);
  const saldoInicial = baldes.length ? chamados.filter(isAbertoEm(baldes[0].inicio)).length : 0;

  let saldo = saldoInicial;
  const linhas: LinhaDoBalanco[] = baldes.map((balde) => {
    const abertos = chamados.filter((c) => isEntre(c.criadoEm, balde.inicio, balde.fim)).length;
    const encerrados = chamados.filter((c) => isEntre(c.encerradoEm, balde.inicio, balde.fim)).length;
    const linha = {
      periodo: balde.chave,
      inicio: balde.inicio,
      saldo_anterior: saldo,
      abertos,
      encerrados,
      diferenca: encerrados - abertos,
      saldo_atual: saldo + abertos - encerrados,
    };
    saldo = linha.saldo_atual;
    return linha;
  });

  return {
    linhas,
    totais: {
      saldo_inicial: saldoInicial,
      abertos: linhas.reduce((s, l) => s + l.abertos, 0),
      encerrados: linhas.reduce((s, l) => s + l.encerrados, 0),
      saldo_final: saldo,
    },
  };
}
