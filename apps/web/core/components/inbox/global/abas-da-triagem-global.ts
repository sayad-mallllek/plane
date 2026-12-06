/**
 * Tabs of the global Requests and the status of each request in the list.
 *
 * The key of each tab is the value that goes in the `status` filter of
 * `GET /workspaces/:slug/global-intake-issues/`: the status number,
 * `concluido` or `todos` (see `apps/api-ts/src/utils/situacao-da-solicitacao.ts`).
 * The API returns in `situacao` the label of each item: an accepted one of a completed
 * ticket appears in Pending with the Completed label, until service
 * says whether the client was served.
 */

export type AbaDaTriagemGlobal = { chave: string; rotulo: string; cor: string };

const ABA_TODOS = "todos";

export const ABAS_DA_TRIAGEM_GLOBAL: readonly AbaDaTriagemGlobal[] = [
  { chave: ABA_TODOS, rotulo: "All", cor: "bg-layer-1 text-primary" },
  // Portal and ombudsman are born with Service, before triage (status -3).
  { chave: "-3", rotulo: "In service", cor: "bg-layer-1 text-primary" },
  { chave: "-2", rotulo: "Pending", cor: "bg-yellow-100 text-yellow-800" },
  { chave: "-1", rotulo: "Refused", cor: "bg-red-100 text-red-800" },
  { chave: "0", rotulo: "Postponed", cor: "bg-gray-100 text-gray-700" },
  { chave: "1", rotulo: "Accepted", cor: "bg-green-100 text-green-800" },
  { chave: "concluido", rotulo: "Completed", cor: "bg-emerald-100 text-emerald-800" },
  { chave: "2", rotulo: "Duplicate", cor: "bg-blue-100 text-blue-800" },
];

/**
 * The tab that opens with the screen: Pending, for every role (owner's request,
 * 11/23/2026). Before, Service entered Completed; what it needs to
 * confirm (Served or Not served) is now also in Pending.
 */
const ABA_PADRAO = "-2";

export const readAbaPadraoDaTriagemGlobal = (): string => ABA_PADRAO;

const ABA_POR_CHAVE = new Map(ABAS_DA_TRIAGEM_GLOBAL.map((aba) => [aba.chave, aba]));

export const readAba = (chave: string): AbaDaTriagemGlobal | undefined => ABA_POR_CHAVE.get(chave);

/** The empty-list notice: cites the tab, except in All. */
export const readMensagemDaListaVazia = (chave: string): string =>
  chave === ABA_TODOS ? "No requests." : `No requests with status "${readAba(chave)?.rotulo ?? ""}".`;

/** The tab of a request in the list: by the API's `situacao` and, without it, by the status. */
export const readAbaDaSolicitacao = (item: { situacao?: string; status: number }): AbaDaTriagemGlobal | undefined =>
  readAba(item.situacao ?? String(item.status));
