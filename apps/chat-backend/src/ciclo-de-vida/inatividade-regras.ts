/**
 * Inactivity in the ongoing conversation (`zapi/buscaCliAbandonouResp.php` and
 * `zapi/menuRetomarAtendimento.php` of the SAC): the agent wrote, the customer
 * went silent for 10 minutes, the bot asks whether to continue (1) or close (99).
 */

export const PRAZO_DE_INATIVIDADE_MS = 10 * 60 * 1000;

export const RESPOSTA_DE_INATIVIDADE = {
  CONTINUAR: "continuar",
  ENCERRAR: "encerrar",
  INVALIDA: "invalida",
} as const;
export type RespostaDeInatividade = (typeof RESPOSTA_DE_INATIVIDADE)[keyof typeof RESPOSTA_DE_INATIVIDADE];

const RESPOSTA_POR_TEXTO: Record<string, RespostaDeInatividade> = {
  "1": RESPOSTA_DE_INATIVIDADE.CONTINUAR,
  "99": RESPOSTA_DE_INATIVIDADE.ENCERRAR,
};

/** Accepts "*1*", " 99 " and the like: the customer copies the bold from the question. */
export const parseRespostaDeInatividade = (texto: string): RespostaDeInatividade =>
  RESPOSTA_POR_TEXTO[texto.replace(/[^\d]/g, "")] ?? RESPOSTA_DE_INATIVIDADE.INVALIDA;

type Marcas = { lastAttendantMessageAt: Date | null; lastClientMessageAt: Date | null };

/** The last word is the agent's, and it has been more than 10 minutes. */
export function isAguardandoCliente(s: Marcas, agora: number): boolean {
  if (!s.lastAttendantMessageAt) return false;
  const atendente = s.lastAttendantMessageAt.getTime();
  if ((s.lastClientMessageAt?.getTime() ?? 0) > atendente) return false;
  return agora - atendente > PRAZO_DE_INATIVIDADE_MS;
}

/** Asked and the customer did not answer within another 10 minutes. */
export function isPerguntaVencida(
  s: { idlePromptedAt: Date | null; lastClientMessageAt: Date | null },
  agora: number
): boolean {
  if (!s.idlePromptedAt) return false;
  const pergunta = s.idlePromptedAt.getTime();
  if ((s.lastClientMessageAt?.getTime() ?? 0) > pergunta) return false;
  return agora - pergunta > PRAZO_DE_INATIVIDADE_MS;
}
