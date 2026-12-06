/**
 * "Change system" for a ticket: pure rules, no database. The database lives in
 * `alterar-sistema.dao.ts` and the orchestration in `alterar-sistema.service.ts`.
 *
 * The ticket does not change system in place: the old one goes to the canceled
 * stage of the current system and a new one is created at the destination with everything the
 * old one had. Stages and labels belong to the system, so the new one gets those of the
 * destination, matched by name (and, for the stage, by group).
 */
import { DomainError } from "@utils/erro-de-dominio";
import { createFieldError } from "@utils/field-error";

export const MENSAGENS_DE_ALTERAR_SISTEMA = {
  destinoObrigatorio: "Choose the destination system.",
  mesmoSistema: "Choose a system different from the current one.",
  semCancelados: "The current system has no canceled stage. Create one in the system stages.",
  jaMovido: "This ticket has already been moved to another system.",
  naoEncontrado: "Ticket not found.",
} as const;

export const CAMPO_DO_DESTINO = "project_id_destino";

/** The relation type the product already uses for "relates to". */
export const RELACAO_DO_CHAMADO_MOVIDO = "relates_to";

export type EtapaDoSistema = { id: string; name: string; group: string; default: boolean; sequence: number };

type EtapaAtual = Pick<EtapaDoSistema, "name" | "group"> | null | undefined;

const normalizeNome = (nome: string) => nome.trim().toLocaleLowerCase("pt-BR");

const sortBySequence = (etapas: EtapaDoSistema[]) => etapas.toSorted((a, b) => a.sequence - b.sequence);

type CriterioDeEtapa = (etapas: EtapaDoSistema[], atual: EtapaAtual) => EtapaDoSistema | undefined;

/** In order: same name, same group, the destination default, the first by order. */
const CRITERIOS_DA_ETAPA_INICIAL: CriterioDeEtapa[] = [
  (etapas, atual) => (atual ? etapas.find((e) => normalizeNome(e.name) === normalizeNome(atual.name)) : undefined),
  (etapas, atual) => (atual ? etapas.find((e) => e.group === atual.group) : undefined),
  (etapas) => etapas.find((e) => e.default),
  (etapas) => etapas[0],
];

export function pickEtapaInicial(etapasDoDestino: EtapaDoSistema[], atual: EtapaAtual): EtapaDoSistema | null {
  const ordenadas = sortBySequence(etapasDoDestino);
  for (const criterio of CRITERIOS_DA_ETAPA_INICIAL) {
    const escolhida = criterio(ordenadas, atual);
    if (escolhida) return escolhida;
  }
  return null;
}

export const findEtapaCancelada = (etapas: EtapaDoSistema[]): EtapaDoSistema | null =>
  sortBySequence(etapas).find((e) => e.group === "cancelled") ?? null;

export type EtiquetaDaOrigem = { name: string; color: string };

export type PlanoDeEtiquetas = { existentes: string[]; criar: EtiquetaDaOrigem[] };

/** Matches labels by NAME: the destination one is reused, the missing one is created only once. */
export function buildPlanoDeEtiquetas(
  daOrigem: EtiquetaDaOrigem[],
  doDestino: Array<{ id: string; name: string }>
): PlanoDeEtiquetas {
  const destinoPorNome = new Map(doDestino.map((l) => [normalizeNome(l.name), l.id]));
  const vistos = new Set<string>();
  const plano: PlanoDeEtiquetas = { existentes: [], criar: [] };
  for (const etiqueta of daOrigem) {
    const nome = normalizeNome(etiqueta.name);
    if (vistos.has(nome)) continue;
    vistos.add(nome);
    const existente = destinoPorNome.get(nome);
    if (existente) {
      plano.existentes.push(existente);
      continue;
    }
    plano.criar.push({ name: etiqueta.name.trim(), color: etiqueta.color });
  }
  return plano;
}

export function requireDestinoValido(origemId: string, destino: unknown): string {
  const id = typeof destino === "string" ? destino.trim() : "";
  if (!id) throw createFieldError(CAMPO_DO_DESTINO, MENSAGENS_DE_ALTERAR_SISTEMA.destinoObrigatorio);
  if (id === origemId) throw createFieldError(CAMPO_DO_DESTINO, MENSAGENS_DE_ALTERAR_SISTEMA.mesmoSistema);
  return id;
}

export function requireNaoMovido(chamado: { movedToIssueId: string | null }): void {
  if (chamado.movedToIssueId) throw new DomainError(MENSAGENS_DE_ALTERAR_SISTEMA.jaMovido, 409);
}

export function requireEtapaCancelada(etapas: EtapaDoSistema[]): EtapaDoSistema {
  const cancelada = findEtapaCancelada(etapas);
  if (!cancelada) throw new DomainError(MENSAGENS_DE_ALTERAR_SISTEMA.semCancelados, 422);
  return cancelada;
}

export const buildIdentificador = (identifier: string, sequenceId: number) => `${identifier}-${sequenceId}`;
