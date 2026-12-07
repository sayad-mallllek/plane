/**
 * Database attached to the text (new intranet tests 3, 11/19/2026), without React:
 * what the block stores, what it shows and the wait for preparation. The backup
 * server link expires every hour; the block stores only WHICH backup it is, and the
 * link is born on each click (`POST .../bancos/:envio/preparar/`).
 */
import type { TBancoAnexoAttrs } from "@plane/editor";

export type TArquivoDeBanco = { id: string; file_name: string | null; received_at: string | null };

export type TPreparacao = { id: string; estado: string; url: string | null; mensagem: string | null };

export const buildAttrsDoBanco = (
  arquivo: TArquivoDeBanco,
  contexto: { entidade: string | null; sistema: string | null }
): TBancoAnexoAttrs => ({
  envio: arquivo.id,
  nome: arquivo.file_name,
  entidade: contexto.entidade,
  sistema: contexto.sistema,
  recebidoEm: arquivo.received_at,
});

const formatDia = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-US", { timeZone: "America/Campo_Grande" }).format(new Date(iso)) : null;

export const readRotuloDoBanco = (attrs: TBancoAnexoAttrs): string => {
  const partes = [attrs.nome, attrs.entidade, attrs.sistema, formatDia(attrs.recebidoEm)].filter(Boolean);
  return partes.length ? partes.join(" · ") : `Database ${attrs.envio ?? ""}`.trim();
};

const INTERVALO_MS = 2000;
/** A large database takes minutes to be copied on the server; after that it gives up. */
const LIMITE_DE_PERGUNTAS = 450;
const MENSAGEM_DEMOROU = "The backup server took too long. Try again in a moment.";
const MENSAGEM_ERRO = "Could not prepare the database.";

type TEstrategiaDaPreparacao = (p: TPreparacao) => { url: string } | { erro: string } | null;

/** What to do with each state; an unknown state keeps waiting. */
const POR_ESTADO: Record<string, TEstrategiaDaPreparacao> = {
  pronto: (p) => (p.url ? { url: p.url } : { erro: MENSAGEM_ERRO }),
  erro: (p) => ({ erro: p.mensagem ?? MENSAGEM_ERRO }),
};

const espera = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Asks about the preparation until it is ready and returns the file URL. */
export async function waitPreparacao(
  inicial: TPreparacao,
  ler: (id: string) => Promise<TPreparacao>,
  aguardar: (ms: number) => Promise<void> = espera
): Promise<string> {
  let atual = inicial;
  for (let pergunta = 0; pergunta <= LIMITE_DE_PERGUNTAS; pergunta++) {
    const desfecho = POR_ESTADO[atual.estado]?.(atual) ?? null;
    if (desfecho && "url" in desfecho) return desfecho.url;
    if (desfecho) throw new Error(desfecho.erro);
    // oxlint-disable-next-line no-await-in-loop -- one question at a time, on purpose.
    await aguardar(INTERVALO_MS);
    // oxlint-disable-next-line no-await-in-loop -- same.
    atual = await ler(atual.id);
  }
  throw new Error(MENSAGEM_DEMOROU);
}
