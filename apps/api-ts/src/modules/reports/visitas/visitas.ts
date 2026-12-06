/**
 * Slices of the technical visit report (`relatorioVisita.php` and
 * `relatorioVisitaSistema.php` of the service desk): filter by state, city and system, and the
 * count per system served. Pure.
 *
 * The state is the entity's (the visit only stores the city). The city is the visit's and,
 * when it has none, the entity's.
 */
import { normalizeTexto } from "@modules/reports/comum/tipo-do-chamado";

export type VisitaDoRecorte = {
  city: string | null;
  entityCity: string | null;
  entityUf: string | null;
  projectIds: unknown;
};

export type FiltroDeVisitas = { uf?: string; cidade?: string; projetoIds?: string[] };

/** `technical_visits.project_ids` is JSON: only strings count. */
export const readProjetosDaVisita = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : [];

const readCidade = (v: VisitaDoRecorte) => normalizeTexto(v.city ?? v.entityCity ?? "");

const FILTROS: {
  [K in keyof FiltroDeVisitas]-?: (valor: NonNullable<FiltroDeVisitas[K]>) => (v: VisitaDoRecorte) => boolean;
} = {
  uf: (uf) => (v) => normalizeTexto(v.entityUf ?? "") === normalizeTexto(uf),
  cidade: (cidade) => (v) => readCidade(v) === normalizeTexto(cidade),
  projetoIds: (ids) => (v) => readProjetosDaVisita(v.projectIds).some((id) => ids.includes(id)),
};

export function filterVisitas<T extends VisitaDoRecorte>(visitas: T[], filtro: FiltroDeVisitas): T[] {
  const ativos = (Object.keys(FILTROS) as (keyof FiltroDeVisitas)[])
    .filter((chave) => filtro[chave]?.length)
    .map((chave) => (FILTROS[chave] as (valor: unknown) => (v: VisitaDoRecorte) => boolean)(filtro[chave]));
  return visitas.filter((v) => ativos.every((passa) => passa(v)));
}

export function countVisitasPorSistema(visitas: VisitaDoRecorte[]): Map<string, number> {
  const contagem = new Map<string, number>();
  for (const visita of visitas) {
    for (const id of new Set(readProjetosDaVisita(visita.projectIds))) contagem.set(id, (contagem.get(id) ?? 0) + 1);
  }
  return contagem;
}
