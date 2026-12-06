/**
 * Live support monitor (legacy `intranet/chatger/`): how long the customer
 * waited in the queue, how long the service lasted and how long the agent took to
 * reply, with minimum, average and maximum. Pure: the input is the day's conversations
 * and their messages, already loaded.
 *
 * Definitions (the chat does not record the instant the conversation left the queue):
 *  - queue:       from the conversation opening to the agent's FIRST message;
 *  - service:     from the agent's first message to closing, only for
 *                 finished ones (abandonment does not count);
 *  - reply:       after the first reply, from the first unanswered customer message
 *                 to the agent's next message.
 */

export type Resumo = { min: number | null; media: number | null; max: number | null; amostras: number };

export function summarize(segundos: number[]): Resumo {
  if (!segundos.length) return { min: null, media: null, max: null, amostras: 0 };
  const soma = segundos.reduce((total, s) => total + s, 0);
  return {
    min: Math.min(...segundos),
    media: Math.round(soma / segundos.length),
    max: Math.max(...segundos),
    amostras: segundos.length,
  };
}

export type SessaoDoMonitor = { id: string; createdAt: Date; closedAt: Date | null; abandonada: boolean };
export type MensagemDoMonitor = { sessionId: string; sender: string; createdAt: Date };

const segundosEntre = (de: Date, ate: Date) => Math.max(0, Math.round((ate.getTime() - de.getTime()) / 1000));

/** Customer waits for a reply, after the agent has already joined the conversation. */
function readRespostas(mensagens: MensagemDoMonitor[]): number[] {
  const respostas: number[] = [];
  let pendenteDesde: Date | null = null;
  for (const m of mensagens) {
    if (m.sender === "client" && !pendenteDesde) pendenteDesde = m.createdAt;
    if (m.sender === "attendant" && pendenteDesde) {
      respostas.push(segundosEntre(pendenteDesde, m.createdAt));
      pendenteDesde = null;
    }
  }
  return respostas;
}

function groupPorSessao(mensagens: MensagemDoMonitor[]): Map<string, MensagemDoMonitor[]> {
  const grupos = new Map<string, MensagemDoMonitor[]>();
  for (const m of mensagens) grupos.set(m.sessionId, [...(grupos.get(m.sessionId) ?? []), m]);
  return grupos;
}

export function computeTempos(sessoes: SessaoDoMonitor[], mensagens: MensagemDoMonitor[]) {
  const porSessao = groupPorSessao(mensagens.toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime()));
  const fila: number[] = [];
  const atendimento: number[] = [];
  const resposta: number[] = [];
  for (const s of sessoes) {
    const doChat = porSessao.get(s.id) ?? [];
    const primeira = doChat.findIndex((m) => m.sender === "attendant");
    if (primeira < 0) continue;
    const entrada = doChat[primeira]!.createdAt;
    fila.push(segundosEntre(s.createdAt, entrada));
    if (s.closedAt && !s.abandonada) atendimento.push(segundosEntre(entrada, s.closedAt));
    resposta.push(...readRespostas(doChat.slice(primeira + 1)));
  }
  return { fila: summarize(fila), atendimento: summarize(atendimento), resposta: summarize(resposta) };
}
