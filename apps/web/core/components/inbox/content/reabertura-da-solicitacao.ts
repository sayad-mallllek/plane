/**
 * Reopen the declined request: the customer did not accept the refusal and it goes back
 * to triage with the reason. The one who says whether the request was fulfilled reopens
 * (quem abriu, o Atendimento ou quem tria). Mesma regra do servidor:
 * `apps/api-ts/src/modules/solicitacao/reabertura-da-solicitacao.rules.ts`.
 */
const STATUS_RECUSADA = -1;

type TReabertura = {
  status: number | undefined;
  isQuemAbriu: boolean;
  can: (acao: string) => boolean;
};

export const isReaberturaPermitida = ({ status, isQuemAbriu, can }: TReabertura): boolean =>
  status === STATUS_RECUSADA && (isQuemAbriu || can("intake.create") || can("intake.review"));
