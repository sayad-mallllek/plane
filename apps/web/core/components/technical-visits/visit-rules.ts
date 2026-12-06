/**
 * Screen rules of the technical visit. Pure, tested in `visit-rules.test.ts`.
 *
 * `getVisitEditMode` only decides what to SHOW enabled. Who really decides is
 * the API (`visit-access.ts`), by the action matrix and the visit's technician.
 */
import type { TTechnicalVisit, TVisitApiError, TVisitAttachment, TVisitListFilters } from "./types";

export const VISIT_STATUS = {
  AGENDADA: 0,
  EM_ANDAMENTO: 1,
  RELATORIO: 2,
  AGUARDANDO_ASSINATURA: 3,
  CONCLUIDA: 4,
  CANCELADA: 5,
} as const;

const ENCERRADAS: ReadonlySet<number> = new Set([VISIT_STATUS.CONCLUIDA, VISIT_STATUS.CANCELADA]);

export const isVisitaEncerrada = (status: number): boolean => ENCERRADAS.has(status);

/** Each API `errors[i]` on the field of the same name. The first message of the field wins. */
export function mapVisitErrors(payload: unknown): Record<string, string> {
  const porCampo: Record<string, string> = {};
  for (const erro of (payload as TVisitApiError | undefined)?.errors ?? []) porCampo[erro.path] ??= erro.message;
  return porCampo;
}

export type TTrainingSheet = {
  /** `null` when the visit has no system selected. */
  sistema: string | null;
  funcionalidades: string[];
  /** Names of who received the technician, padded with blank lines. */
  participantes: string[];
};

type TSheetSource = { contact_records?: { name: string }[] } & Pick<Partial<TTechnicalVisit>, "projects" | "modules">;

/** Training attendance list: one sheet per system of the visit. */
export function buildTrainingSheets(visita: TSheetSource, linhasMinimas = 12): TTrainingSheet[] {
  const nomes = (visita.contact_records ?? []).map((c) => c.name);
  const participantes = [...nomes, ...Array<string>(Math.max(0, linhasMinimas - nomes.length)).fill("")];
  const projetos = visita.projects ?? [];
  if (!projetos.length) return [{ sistema: null, funcionalidades: [], participantes }];
  return projetos.map((projeto) => ({
    sistema: projeto.name,
    funcionalidades: (visita.modules ?? []).filter((m) => m.project_id === projeto.id).map((m) => m.name),
    participantes,
  }));
}

/** List filters in the API format. Page counts from zero. */
export function buildVisitListParams(filtros: TVisitListFilters, pagina: number, porPagina: number) {
  const params: Record<string, string> = {
    status: filtros.status === null || filtros.status === undefined ? "" : String(filtros.status),
    technician_id: filtros.technicianId ?? "",
    entity_id: filtros.entityId ?? "",
    date_from: filtros.dateFrom ?? "",
    date_to: filtros.dateTo ?? "",
    overdue: filtros.overdue ? "true" : "",
  };
  const preenchidos = Object.fromEntries(Object.entries(params).filter(([, valor]) => valor !== ""));
  return { ...preenchidos, cursor: `${porPagina}:${pagina}:0` };
}

/** `tudo`: schedule and report. `relatorio`: only the report. `leitura`: nothing. */
export type TVisitEditMode = "tudo" | "relatorio" | "leitura";

type TPermissoes = { canRegister: boolean; canManageAll: boolean };

export function getVisitEditMode(
  visita: Pick<TTechnicalVisit, "technician_id" | "status">,
  userId: string | undefined,
  permissoes: TPermissoes
): TVisitEditMode {
  if (permissoes.canRegister && permissoes.canManageAll) return "tudo";
  const isDono = !!userId && visita.technician_id === userId;
  if (!permissoes.canRegister || !isDono || isVisitaEncerrada(visita.status)) return "leitura";
  return "relatorio";
}

export const buildTechnicianNames = (visita: Pick<TTechnicalVisit, "technician" | "technician2">): string =>
  [visita.technician?.display_name, visita.technician2?.display_name].filter(Boolean).join(" and ");

const EXTENSAO_DE_IMAGEM = /\.(jpe?g|png|gif|webp|bmp)$/i;

const isImagem = (anexo: TVisitAttachment) =>
  anexo.mime_type ? anexo.mime_type.startsWith("image/") : EXTENSAO_DE_IMAGEM.test(anexo.name);

/** Attachments that go to the printed report as a photo. */
export const findFotosDaVisita = (anexos: TVisitAttachment[] | undefined): TVisitAttachment[] =>
  (anexos ?? []).filter(isImagem);
