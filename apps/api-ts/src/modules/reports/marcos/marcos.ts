/**
 * Per-stage milestone engine: reads a ticket's stage change history
 * (`issue_activities` with field=state, which stores the NAME of the source and
 * destination stage) and returns the dates the SAC reports used.
 *
 *  - assigned: first assignment of a responsible person;
 *  - IT start: first entry into "Em Desenvolvimento";
 *  - IT finished: LAST exit from "Em Desenvolvimento" that is not a cancellation
 *    (the legacy also read the last "finished");
 *  - approved: last exit from "Em Teste" to a stage of the completed group;
 *  - closed: last entry into a closed stage, only while the ticket REMAINS
 *    closed. Without history (migrated ticket), `completed_at` applies;
 *  - returns: each return from "Em Teste" to "Em Desenvolvimento".
 *
 * Pure: `marcos.dao.ts` fetches the data.
 */
import { STATE } from "@utils/permissions";

export type TransicaoDeEtapa = { de: string | null; para: string | null; em: Date; por: string | null };
export type Atribuicao = { usuarioId: string; em: Date };

export type ChamadoParaMarcos = {
  criadoEm: Date;
  concluidoEm: Date | null;
  etapaAtual: string | null;
  transicoes: TransicaoDeEtapa[];
  atribuicoes: Atribuicao[];
};

export type Devolucao = { em: Date; por: string | null };

export type Marcos = {
  abertoEm: Date;
  atribuidoEm: Date | null;
  inicioTiEm: Date | null;
  finalizadoTiEm: Date | null;
  finalizadoTiPor: string | null;
  homologadoEm: Date | null;
  homologadoPor: string | null;
  encerradoEm: Date | null;
  encerradoPor: string | null;
  devolucoes: Devolucao[];
};

/** Group (triage, backlog, unstarted, started, completed, cancelled) of a stage by name. */
export type GrupoDaEtapa = (nome: string | null) => string | null;

export const GRUPOS_ENCERRADOS: readonly string[] = ["completed", "cancelled"];

export const isEtapaEncerrada = (grupoDaEtapa: GrupoDaEtapa, nome: string | null) =>
  GRUPOS_ENCERRADOS.includes(grupoDaEtapa(nome) ?? "");

const byData = (a: { em: Date }, b: { em: Date }) => a.em.getTime() - b.em.getTime();

const primeiraData = (datas: Date[]) =>
  datas.reduce<Date | null>((menor, d) => (menor && menor <= d ? menor : d), null);

const isFinalizacaoTi = (grupoDaEtapa: GrupoDaEtapa) => (tr: TransicaoDeEtapa) =>
  tr.de === STATE.EM_DESENVOLVIMENTO && grupoDaEtapa(tr.para) !== "cancelled";

const isHomologacao = (grupoDaEtapa: GrupoDaEtapa) => (tr: TransicaoDeEtapa) =>
  tr.de === STATE.EM_TESTE && grupoDaEtapa(tr.para) === "completed";

const isDevolucao = (tr: TransicaoDeEtapa) => tr.de === STATE.EM_TESTE && tr.para === STATE.EM_DESENVOLVIMENTO;

/** Closing: the last entry into a closed stage, or completed_at when there is no history. */
function readEncerramento(chamado: ChamadoParaMarcos, ordenadas: TransicaoDeEtapa[], grupoDaEtapa: GrupoDaEtapa) {
  if (!isEtapaEncerrada(grupoDaEtapa, chamado.etapaAtual)) return { em: null, por: null };
  const ultima = ordenadas.findLast((tr) => isEtapaEncerrada(grupoDaEtapa, tr.para));
  if (ultima) return { em: ultima.em, por: ultima.por };
  return { em: chamado.concluidoEm, por: null };
}

export function buildMarcos(chamado: ChamadoParaMarcos, grupoDaEtapa: GrupoDaEtapa): Marcos {
  const ordenadas = chamado.transicoes.toSorted(byData);
  const finalizacao = ordenadas.findLast(isFinalizacaoTi(grupoDaEtapa));
  const homologacao = ordenadas.findLast(isHomologacao(grupoDaEtapa));
  const encerramento = readEncerramento(chamado, ordenadas, grupoDaEtapa);

  return {
    abertoEm: chamado.criadoEm,
    atribuidoEm: primeiraData(chamado.atribuicoes.map((a) => a.em)),
    inicioTiEm: ordenadas.find((tr) => tr.para === STATE.EM_DESENVOLVIMENTO)?.em ?? null,
    finalizadoTiEm: finalizacao?.em ?? null,
    finalizadoTiPor: finalizacao?.por ?? null,
    homologadoEm: homologacao?.em ?? null,
    homologadoPor: homologacao?.por ?? null,
    encerradoEm: encerramento.em,
    encerradoPor: encerramento.por,
    devolucoes: ordenadas.filter(isDevolucao).map((tr) => ({ em: tr.em, por: tr.por })),
  };
}
