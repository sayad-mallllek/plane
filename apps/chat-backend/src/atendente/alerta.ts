/**
 * Unanswered-customer alert (SLA): the customer wrote last and has been
 * waiting for the agent for more than 10 minutes.
 *
 * The agent can pause the alert for a conversation (the customer said "I will
 * check and get right back"). The pause expires on its own after 40 minutes, as in the SAC
 * (`popChatAt_pausar_alerta_semresp.php` + the cleanup in
 * `popChatAt_clientes_semresp.php`): forgetting an active pause would leave the
 * customer unchased forever.
 */

export const ESPERA_PARA_ALERTAR_MS = 10 * 60 * 1000;
export const PAUSA_DO_ALERTA_MS = 40 * 60 * 1000;

type SessaoDoAlerta = {
  lastClientMessageAt: Date | null;
  lastAttendantMessageAt: Date | null;
  slaAlertPausedAt: Date | null;
};

/** End of the pause still in effect, or null when no pause is active. */
export function readAlertaPausadoAte(pausadoEm: Date | null, agora: Date): Date | null {
  if (!pausadoEm) return null;
  const ate = new Date(pausadoEm.getTime() + PAUSA_DO_ALERTA_MS);
  return ate.getTime() > agora.getTime() ? ate : null;
}

const isAguardandoAtendente = (s: SessaoDoAlerta, agora: Date): boolean => {
  if (!s.lastClientMessageAt) return false;
  const cliente = s.lastClientMessageAt.getTime();
  const atendente = s.lastAttendantMessageAt?.getTime() ?? 0;
  return cliente > atendente && agora.getTime() - cliente > ESPERA_PARA_ALERTAR_MS;
};

export const shouldAlertSla = (s: SessaoDoAlerta, agora: Date): boolean =>
  isAguardandoAtendente(s, agora) && !readAlertaPausadoAte(s.slaAlertPausedAt, agora);
