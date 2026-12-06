/**
 * Number beside the Request/Triage menu item (client's request,
 * 10/23/2026): how many requests the person themselves opened are already
 * resolved and they have not seen yet. The calculation lives in api-ts
 * (`FILTRO_RESOLVIDA_NAO_VISTA`); here we only read the response, decide when to
 * fetch again and when the screen marks the request as seen.
 */
import type { RealtimeEvent } from "@/hooks/use-realtime";

export type TResumoDaTriagem = { resolvidas_nao_vistas: number };

export const readResolvidasNaoVistas = (resumo: TResumoDaTriagem | undefined): number =>
  resumo?.resolvidas_nao_vistas ?? 0;

// Touching the request (serve, accept) or the ticket (complete, reopen) changes the count.
const ENTIDADES_DO_RESUMO: ReadonlySet<string> = new Set(["intake", "issue"]);

export const isEventoDoResumoDaTriagem = (evento: Pick<RealtimeEvent, "entity" | "action">): boolean =>
  ENTIDADES_DO_RESUMO.has(evento.entity);

const ACEITA = 1;
const ATENDIDA = 3;

/** Same cut as the Completed tab (`readSituacao` in api-ts): served, or accepted with a completed ticket. */
export const isSolicitacaoResolvida = (status: number | undefined, grupoDaEtapa: string | undefined | null): boolean =>
  status === ATENDIDA || (status === ACEITA && grupoDaEtapa === "completed");

type TQuemVe = { autorId: string | null | undefined; userId: string | undefined; isResolvida: boolean };

/** Only whoever opened the request, and only once resolved, marks it as seen on opening. */
export const isMarcarComoVisto = ({ autorId, userId, isResolvida }: TQuemVe): boolean =>
  isResolvida && !!userId && autorId === userId;
