/**
 * A request that originated with Service (portal, ombudsman) waits for it to
 * forward it to triage or close it there. Same rule as the server:
 * `apps/api-ts/src/modules/solicitacao/no-atendimento.rules.ts`.
 */
export const STATUS_NO_ATENDIMENTO = -3;

type TDecisao = { status: number | undefined; can: (acao: string) => boolean };

export const isDecisaoNoAtendimento = ({ status, can }: TDecisao): boolean =>
  status === STATUS_NO_ATENDIMENTO && (can("intake.create") || can("intake.review"));
