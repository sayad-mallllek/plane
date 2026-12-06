/**
 * What the screen shows after opening the request: the number the service agent
 * copies and gives to the customer (the annual one, N-YYYY, as in the legacy system) and the system one.
 * Before, the notice was a small toast, without a number, the same for a blocked customer.
 */

import { formatNumeroNoSistema } from "@/helpers/numero-no-sistema.helper";

export type SolicitacaoAberta = {
  ticket_number?: string | null;
  label?: string | null;
  project_name?: string | null;
};

export type ConfirmacaoDaSolicitacao = {
  numeroParaOCliente: string;
  numeroNoSistema: string | null;
  aviso: string;
};

const AVISO_NORMAL = "It is in the system's triage.";
const AVISO_CLIENTE_PARADO =
  "Customer blocked. The Quality Department has been notified of the situation, with urgent priority.";

export const buildConfirmacaoDaSolicitacao = (
  aberta: SolicitacaoAberta,
  isClienteParado: boolean
): ConfirmacaoDaSolicitacao => ({
  numeroParaOCliente: aberta.ticket_number || aberta.label || "",
  numeroNoSistema: aberta.ticket_number ? formatNumeroNoSistema({ name: aberta.project_name }, aberta.label) : null,
  aviso: isClienteParado ? AVISO_CLIENTE_PARADO : AVISO_NORMAL,
});
