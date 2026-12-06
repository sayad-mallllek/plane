/**
 * After Quality completes the ticket, service says whether the client was
 * served (Served) or not (Not served, goes back to triage). Same rule
 * as the server: `apps/api-ts/src/modules/solicitacao/atendimento-da-solicitacao.rules.ts`.
 */
const STATUS_ACEITA = 1;

type TConfirmacao = {
  status: number | undefined;
  grupo: string | undefined;
  isQuemAbriu: boolean;
  can: (acao: string) => boolean;
};

export const isConfirmacaoDoAtendimento = ({ status, grupo, isQuemAbriu, can }: TConfirmacao): boolean =>
  status === STATUS_ACEITA && grupo === "completed" && (isQuemAbriu || can("intake.create") || can("intake.review"));
