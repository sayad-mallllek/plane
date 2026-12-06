/**
 * Bulk messaging worker, inside the chat process. The queue is the table
 * `chat_disparo_itens`: restarting loses nothing, the next pass continues from
 * where it left off.
 *
 * Pace: one send per space every `60 / mensagens_por_minuto` seconds,
 * counted from the last recorded attempt (the SAC slept 15 s every 10 sends, and
 * Z-API blocks numbers that send too fast).
 *
 * A crash in the middle of a send: the item stays `processando` and there is no way to know whether
 * Z-API received it. On startup it becomes `falhou`, without resending: it is better for someone
 * to miss the message (and show up in the log) than to receive it twice.
 */

import * as dao from "@/disparo/dao";
import { DISPARO_ITEM_STATUS, isHoraDoProximoEnvio } from "@/disparo/regras";
import { buildMidiaDeSaida, getRitmo } from "@/disparo/service";
import { getProvider, type WhatsAppProvider } from "@/providers/provider";
import { runInSequence } from "@/sequencia";

const INTERROMPIDO = "Send interrupted by service restart. Not resent, to avoid duplication.";
const LIMITE_DO_ERRO = 500;
const PASSO_MS = 1000;

async function deliverItem(provider: WhatsAppProvider, item: dao.ItemWithExecucao): Promise<string | null> {
  const { execucao } = item;
  if (!execucao.mediaKey) return provider.sendText(item.telefone, execucao.texto ?? "");
  return provider.sendMedia(item.telefone, await buildMidiaDeSaida(execucao, execucao.texto));
}

async function sendItem(provider: WhatsAppProvider, itemId: string): Promise<void> {
  const item = await dao.findItemWithExecucao(itemId);
  try {
    const externalId = await deliverItem(provider, item);
    await dao.markItem(itemId, { status: DISPARO_ITEM_STATUS.ENVIADO, externalId, erro: null });
  } catch (e) {
    const motivo = (e instanceof Error ? e.message : String(e)).slice(0, LIMITE_DO_ERRO);
    await dao.markItem(itemId, { status: DISPARO_ITEM_STATUS.FALHOU, erro: motivo });
  }
}

/**
 * One pass over a space: at most ONE send, if the interval has passed. With no
 * active provider, the queue waits (items stay pending). `now` comes as an
 * argument so the test controls the clock.
 */
export async function processWorkspace(slug: string, agora: Date = new Date()): Promise<void> {
  await sendProximoWhenHora(slug, agora);
  await dao.finishExecucoesWithoutPendencia(slug, agora);
}

async function sendProximoWhenHora(slug: string, agora: Date): Promise<void> {
  const porMinuto = await getRitmo(slug);
  if (!isHoraDoProximoEnvio(await dao.findUltimaTentativa(slug), agora, porMinuto)) return;
  const resolvido = await getProvider(slug);
  if (!resolvido) return;
  const itemId = await dao.claimProximoItem(slug, agora);
  if (!itemId) return;
  await sendItem(resolvido.provider, itemId);
}

export async function runDisparoTick(agora: Date = new Date()): Promise<void> {
  const espacos = await dao.listWorkspacesWithEnvioAberto();
  await runInSequence(espacos, (slug) => processWorkspace(slug, agora), "disparo");
}

export async function recoverItensInterrompidos(): Promise<number> {
  return (await dao.failItensProcessando(INTERROMPIDO)).count;
}

let rodando = false;

const runPassada = () => {
  if (rodando) return;
  rodando = true;
  runDisparoTick()
    .catch((e) => console.error("[disparo] passada", e))
    .finally(() => {
      rodando = false;
    });
};

/**
 * Starts with the server: first marks what the crash left half-done, ONLY
 * AFTER that starts passing (every second). In reverse order, the first pass
 * could pick an item before the recovery and it would be given as a failure.
 */
export function startDisparoWorker(): void {
  recoverItensInterrompidos()
    .then((n) => n && console.warn(`[disparo] ${n} interrupted send(s) marked as failed`))
    .catch((e) => console.error("[disparo] recovery", e))
    .finally(() => setInterval(runPassada, PASSO_MS));
}
