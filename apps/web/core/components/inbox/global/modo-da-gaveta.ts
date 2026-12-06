/**
 * The request opens in a drawer to the right of the global list, without leaving the screen
 * (11/23/2026); before, the click took you to the system's triage. The drawer
 * toggles to full screen and back.
 */
export type ModoDaGaveta = "lateral" | "tela-cheia";

const PROXIMO_MODO: Record<ModoDaGaveta, ModoDaGaveta> = { lateral: "tela-cheia", "tela-cheia": "lateral" };

export const CLASSE_DO_MODO: Record<ModoDaGaveta, string> = {
  lateral: "w-full md:w-[55%]",
  "tela-cheia": "w-full",
};

export const readProximoModo = (modo: ModoDaGaveta): ModoDaGaveta => PROXIMO_MODO[modo];

export type SolicitacaoAberta = { projectId: string; issueId: string };

type LinhaDaLista = { project: { id: string } | null; issue: { id: string } | null };

/** What the drawer opens from the clicked row; an incomplete row does not open. */
export const buildSolicitacaoAberta = (linha: LinhaDaLista): SolicitacaoAberta | null =>
  linha.project && linha.issue ? { projectId: linha.project.id, issueId: linha.issue.id } : null;
