/**
 * Pause of the site chat (`popChatAt_pausachat.php` + rule 12 of
 * `sac_chat_regrasupdate.php`): the agent pauses because the customer needs
 * time; if they do not return within 3 days, it is abandonment of type 4.
 */

export const PRAZO_DA_PAUSA_MS = 3 * 24 * 60 * 60 * 1000;

export function isPausaVencida(s: { pausedAt: Date | null; lastClientMessageAt: Date | null }, agora: number): boolean {
  if (!s.pausedAt) return false;
  const referencia = Math.max(s.pausedAt.getTime(), s.lastClientMessageAt?.getTime() ?? 0);
  return agora - referencia > PRAZO_DA_PAUSA_MS;
}
