/**
 * The request created from an ombudsman case, as the ombudsman screen
 * shows it: the process (created, forwarded, steps, handled) or the
 * create button. Server rules in
 * `apps/api-ts/src/modules/ouvidoria/solicitacao-da-ouvidoria.rules.ts`.
 */
export type TEventoDoProcesso = { evento: string; em: string };

export type TSolicitacaoDaOuvidoria = {
  issue_id: string;
  project_id: string;
  numero: string;
  titulo: string;
  situacao: string;
  etapa: string | null;
  atendente: string | null;
  processo: TEventoDoProcesso[];
};

export type TBlocoDaSolicitacao = "processo" | "criar" | "nada";

export const readBlocoDaSolicitacao = ({
  solicitacao,
  canCriar,
}: {
  solicitacao: TSolicitacaoDaOuvidoria | null | undefined;
  canCriar: boolean;
}): TBlocoDaSolicitacao => {
  if (solicitacao) return "processo";
  return canCriar ? "criar" : "nada";
};
