/**
 * What the customer can do with their request, no database.
 *
 * Parity with the old `suporte/` Service Desk: reply while the
 * ticket is moving, close once it is resolved, rate on completion and reopen with a
 * reason. The decision lives here, once: the route checks against it before
 * saving and the page draws the buttons from the same result (`acoes`).
 */

import type { FieldErrorItem, HttpError } from "@utils/field-error";
import { STATE } from "@utils/permissions";
import { limparTextoDoCliente, textoSemMarcacao } from "@modules/portal/texto-rico";

/** `intake_issues.status` values that end the conversation: triage refused it or found it duplicate. */
const DECIDIDA_NA_TRIAGEM: ReadonlySet<number> = new Set([-1, 2]);

export type AcoesDoCliente = { responder: boolean; reabrir: boolean; encerrar: boolean; avaliar: boolean };

const NENHUMA: AcoesDoCliente = { responder: false, reabrir: false, encerrar: false, avaliar: false };

/** By ticket state group. A group not listed here is work in progress. */
const ACOES_POR_GRUPO: Record<string, (avaliada: boolean) => AcoesDoCliente> = {
  completed: (avaliada) => ({ ...NENHUMA, reabrir: true, avaliar: !avaliada }),
  cancelled: () => NENHUMA,
};

const EM_ANDAMENTO = (): AcoesDoCliente => ({ ...NENHUMA, responder: true, encerrar: true });

export function readAcoesDoCliente(entrada: {
  intakeStatus: number;
  grupo: string;
  avaliada: boolean;
}): AcoesDoCliente {
  if (DECIDIDA_NA_TRIAGEM.has(entrada.intakeStatus)) return NENHUMA;
  return (ACOES_POR_GRUPO[entrada.grupo] ?? EM_ANDAMENTO)(entrada.avaliada);
}

export type EstadoDoProjeto = { id: string; name: string; group: string; sequence: number; default: boolean };

const porSequencia = (a: EstadoDoProjeto, b: EstadoDoProjeto) => a.sequence - b.sequence;

const primeiroDoGrupo = (estados: EstadoDoProjeto[], grupo: string) =>
  estados.filter((e) => e.group === grupo).toSorted(porSequencia)[0] ?? null;

/**
 * Where the ticket goes back to when the customer reopens.
 *
 * "Em Análise" (In Analysis) is the stage where triage puts what it accepted: reopening is asking the
 * team to look again, not restarting triage. Without it, the first in-progress
 * state; with none, the project default.
 */
export function pickEstadoDeReabertura(estados: EstadoDoProjeto[]): EstadoDoProjeto | null {
  return (
    estados.find((e) => e.name === STATE.EM_ANALISE) ??
    primeiroDoGrupo(estados, "started") ??
    estados.find((e) => e.default && e.group !== "completed" && e.group !== "cancelled") ??
    null
  );
}

/** Where the ticket goes when the customer says it is resolved. */
export function pickEstadoDeEncerramento(estados: EstadoDoProjeto[]): EstadoDoProjeto | null {
  return estados.find((e) => e.name === STATE.CONCLUIDO) ?? primeiroDoGrupo(estados, "completed");
}

// ── Rating ────────────────────────────────────────────────────────────────

/** The two questions from the old support, with the same values stored there. */
export const NOTAS_DE_ATENDIMENTO: Record<number, string> = { 1: "Poor", 2: "Good", 3: "Great" };
export const EXPECTATIVAS: Record<number, string> = {
  1: "Not what I needed",
  2: "No",
  3: "Partially",
  4: "Yes",
};

const LIMITE_DO_COMENTARIO = 2000;

export type Avaliacao = { notaAtendimento: number; expectativa: number; comentario: string | null };

function readOpcao(valor: unknown, escala: Record<number, string>): number | null {
  const numero = Number(valor);
  return escala[numero] ? numero : null;
}

/** Validation error with one item per field, in the format the global handler returns. */
export function buildErrosDeCampo(errors: FieldErrorItem[]): HttpError {
  return { status: 400, message: errors[0]?.message ?? "Check the fields.", errors };
}

export function readAvaliacao(corpo: Record<string, unknown>): Avaliacao {
  const notaAtendimento = readOpcao(corpo.nota_atendimento, NOTAS_DE_ATENDIMENTO);
  const expectativa = readOpcao(corpo.expectativa, EXPECTATIVAS);
  const errors: FieldErrorItem[] = [
    ...(notaAtendimento ? [] : [{ path: "nota_atendimento", message: "Choose how the service was." }]),
    ...(expectativa ? [] : [{ path: "expectativa", message: "Say whether the service resolved what you needed." }]),
  ];
  if (errors.length) throw buildErrosDeCampo(errors);
  const comentario = String(corpo.comentario ?? "")
    .trim()
    .slice(0, LIMITE_DO_COMENTARIO);
  return {
    notaAtendimento: notaAtendimento as number,
    expectativa: expectativa as number,
    comentario: comentario || null,
  };
}

// ── Interaction text ───────────────────────────────────────────────────────

/**
 * The HTML the customer wrote, sanitized, and its plain text.
 * `null` when no text remains: an empty paragraph is not a reply.
 */
export function readTextoDaInteracao(bruto: unknown): { html: string; texto: string } | null {
  const html = limparTextoDoCliente(bruto);
  const texto = textoSemMarcacao(html);
  if (!texto) return null;
  return { html, texto };
}
