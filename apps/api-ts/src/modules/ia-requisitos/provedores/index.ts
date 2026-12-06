/**
 * AI provider factory.
 *
 * The local model is the default provider, not the only one: Plane is not married to
 * it. Switching providers means changing `IA_REQUISITOS_FORMATO`, not touching code.
 *
 * **Adding a provider is a new file and one line in the map below.**
 * No `if/else` choosing the provider: the map resolves it.
 */

import type {ConfigIaRequisitos} from "@modules/ia-requisitos/config";
import {criarProvedorAviao} from "@modules/ia-requisitos/provedores/aviao";
import {criarProvedorLlamacpp} from "@modules/ia-requisitos/provedores/llamacpp";
import {criarProvedorOllama} from "@modules/ia-requisitos/provedores/ollama";
import {criarProvedorOpenai} from "@modules/ia-requisitos/provedores/openai";
import type {ProvedorDeIa} from "@modules/ia-requisitos/tipos";

export type FabricaDeProvedor = (cfg: ConfigIaRequisitos) => ProvedorDeIa;

const PROVEDORES: Record<string, FabricaDeProvedor> = {
  aviao: criarProvedorAviao,
  openai: criarProvedorOpenai,
  llamacpp: criarProvedorLlamacpp,
  ollama: criarProvedorOllama,
};

export const FORMATOS_SUPORTADOS = Object.keys(PROVEDORES);

/** One warning per invalid format: the log cannot become one line per keystroke. */
const jaAvisados = new Set<string>();

function avisarUmaVez(formato: string) {
  if (jaAvisados.has(formato)) return;
  jaAvisados.add(formato);
  console.warn(
    `[ia-requisitos] IA_REQUISITOS_FORMATO="${formato}" does not exist; ` +
      `the feature stays off. Formats: ${FORMATOS_SUPORTADOS.join(", ")}.`,
  );
}

/**
 * Returns the configured provider, or `null` when the format does not exist.
 *
 * An unknown format **does not bring down the server**: it falls back to the behavior of
 * a disabled feature (200 with an empty suggestion) and logs the warning — getting the
 * variable name wrong cannot stop anyone from writing a ticket.
 */
export function criarProvedor(cfg: ConfigIaRequisitos): ProvedorDeIa | null {
  const fabrica = PROVEDORES[cfg.formato];
  if (!fabrica) {
    avisarUmaVez(cfg.formato);
    return null;
  }
  return fabrica(cfg);
}
