/**
 * Configuration of the requirements gathering AI ("ghost text").
 *
 * The credential NEVER goes to the browser: the frontend talks only to Plane and the
 * secret is read here, through the same path as the process's other secrets
 * (environment variable — see `.claude/DEPLOY.md`).
 *
 * Without `IA_REQUISITOS_URL` the feature stays OFF. That is the state of whoever
 * starts the application without configuring anything: the route keeps answering 200 with
 * an empty suggestion and nobody notices a difference when writing a ticket.
 *
 * Address, protocol format, credential and model are configuration because
 * the provider is swappable (contract, section "AI provider is swappable"): switching
 * providers means changing an environment variable, not touching code.
 *
 * The read happens on every call, not once at module load,
 * because turning on/off and switching providers must take effect without a rebuild — and it is
 * what lets tests change the configuration without starting another process.
 */

export type ConfigIaRequisitos = {
  ligada: boolean;
  /** Base address of the service, without a trailing slash. Each provider builds the path. */
  urlBase: string;
  /** Name of the protocol format (`aviao`, `openai`, `llamacpp`, `ollama`). */
  formato: string;
  chave: string;
  /** Model name, for the formats that ask for it. */
  modelo: string;
  tempoLimiteMs: number;
  /** Image text extraction endpoint (`POST …/ocr`). */
  urlOcr: string;
  tempoLimiteMelhoriaMs: number;
  tempoLimiteOcrMs: number;
  /** Service host, for the audit trail (no credential, no path). */
  destino: string;
};

/** Latency ceiling fixed in the contract: beyond it, the frontend discards. */
// The contract said 2 s, but measuring the local model disproved it: a description
// takes ~2.2 s and reaches 2.7 s. With 2 s the most valuable suggestion never arrived.
const TEMPO_LIMITE_PADRAO_MS = 5000;
/** OCR shares the same budget, so it has a lower ceiling than the suggestion. */
const TEMPO_LIMITE_OCR_PADRAO_MS = 1500;
/**
 * Improving is a different kind of wait. The suggestion appears on its own and vanishes without
 * anyone asking — 5 s there is already too much. Here the person CLICKED and is watching the
 * spinner, and the model writes the whole template: measured at ~3.7 s, exceeding
 * 5 s on large text. With the suggestion ceiling the button gave 502 precisely
 * on the texts that most needed help.
 *
 * It went from 30 s to 60 s when the service started rewriting whole documents:
 * a ticket of 3.9 thousand characters takes ~22 s measured, and the service has its own
 * budget (`melhoria.tempo_total_s`) that closes the round before this.
 * It is the one in charge of time, since it knows how many attempts it has spent; here it is just
 * the safety net for whoever is waiting on the other side.
 */
const TEMPO_LIMITE_MELHORIA_PADRAO_MS = 60000;
/** The local model is the default provider — not the only one. */
const FORMATO_PADRAO = "aviao";

function texto(valor: string | undefined): string {
  return (valor ?? "").trim();
}

function semBarraFinal(url: string): string {
  return url.replace(/\/+$/, "");
}

function inteiroPositivo(valor: string | undefined, padrao: number): number {
  const n = Number(texto(valor));
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : padrao;
}

/** `undefined`/empty returns the default; anything else is read as a boolean. */
function booleano(valor: string | undefined, padrao: boolean): boolean {
  const v = texto(valor).toLowerCase();
  if (!v) return padrao;
  return !["false", "0", "no", "nao", "não", "off"].includes(v);
}

function hostDe(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function configIaRequisitos(): ConfigIaRequisitos {
  const urlBase = semBarraFinal(texto(process.env.IA_REQUISITOS_URL));

  return {
    // Without an address there is nowhere to connect. The explicit switch turns it off
    // even with everything configured (a worker maintenance window, for example).
    ligada: Boolean(urlBase) && booleano(process.env.IA_REQUISITOS_ENABLED, true),
    urlBase,
    formato: texto(process.env.IA_REQUISITOS_FORMATO).toLowerCase() || FORMATO_PADRAO,
    chave: texto(process.env.IA_REQUISITOS_CHAVE),
    modelo: texto(process.env.IA_REQUISITOS_MODELO),
    tempoLimiteMs: inteiroPositivo(process.env.IA_REQUISITOS_TIMEOUT_MS, TEMPO_LIMITE_PADRAO_MS),
    tempoLimiteMelhoriaMs: inteiroPositivo(
      process.env.IA_REQUISITOS_MELHORIA_TIMEOUT_MS,
      TEMPO_LIMITE_MELHORIA_PADRAO_MS
    ),
    urlOcr: semBarraFinal(texto(process.env.IA_REQUISITOS_OCR_URL)) || (urlBase ? `${urlBase}/ocr` : ""),
    tempoLimiteOcrMs: inteiroPositivo(process.env.IA_REQUISITOS_OCR_TIMEOUT_MS, TEMPO_LIMITE_OCR_PADRAO_MS),
    destino: hostDe(urlBase),
  };
}
