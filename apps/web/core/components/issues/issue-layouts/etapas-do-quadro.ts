import { sortBy } from "lodash-es";

/**
 * The "All tickets" board by stage (`state_detail.name`, 11/23/2026).
 *
 * By state group, Em Análise, Em Desenvolvimento and Em Teste were mixed
 * into "Em andamento", and Triagem had no column. Each system has its own id
 * for the same stage, so the column is the NAME (the backend groups by
 * `state__name`). Dragging writes the state of the same name in the ticket's system.
 */

type EstadoDaEtapa = { id: string; name: string; group: string; sequence: number; project_id: string };

export type EtapaDoQuadro<E extends EstadoDaEtapa = EstadoDaEtapa> = { nome: string; estado: E };

/** One column per name, in stage order (lowest `sequence`): Triagem comes first. */
export const buildEtapasDoQuadro = <E extends EstadoDaEtapa>(estados: E[]): EtapaDoQuadro<E>[] => {
  const porNome = new Map<string, E>();
  for (const estado of sortBy(estados, (item) => item.sequence)) {
    if (!porNome.has(estado.name)) porNome.set(estado.name, estado);
  }
  return [...porNome.entries()].map(([nome, estado]) => ({ nome, estado }));
};

/** The state with the same name in the ticket's system: it is what dragging writes. */
export const findEstadoDaEtapa = (estados: EstadoDaEtapa[], projectId: string, nome: string): string | undefined =>
  estados.find((estado) => estado.project_id === projectId && estado.name === nome)?.id;

/** The stages the state filter lets through, by name; with no filter, all of them. */
export const readEtapasPermitidas = (
  idsDoFiltro: string[] | undefined,
  readNome: (id: string) => string | undefined
): string[] | undefined => {
  if (!idsDoFiltro?.length) return undefined;
  return [...new Set(idsDoFiltro.map(readNome).filter((nome): nome is string => !!nome))];
};

/** The board columns by state group: Triagem too, first. */
export const readChavesDosGruposDoQuadro = <G extends string>(grupos: G[]): (G | "triage")[] => ["triage", ...grupos];
