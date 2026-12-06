/**
 * Technical visits as the CUSTOMER sees them in the portal. Pure, no database.
 *
 * Parity with the old Service Desk (`service-desk-lista-visitas-tecnicas` and
 * `service-desk-visita-tecnica-relatorio`): three statuses, and the report in
 * read mode. Database reading lives in `visitas-do-cliente.ts`.
 *
 * The starting point is the SAME serializer as the internal screen (`serializeVisit`):
 * here we only choose what goes out. Anything internal (report
 * attachments, contact note, user ids) does not appear.
 */

import { inicioDeHoje } from "@utils/prazo";
import { VISIT_STATUS } from "@modules/technical-visit/visit-status";

export const SITUACOES_DE_VISITA = ["abertas", "efetivadas", "vencidas"] as const;
export type SituacaoDeVisita = (typeof SITUACOES_DE_VISITA)[number];

export function readSituacaoDeVisita(valor: unknown): SituacaoDeVisita {
  return SITUACOES_DE_VISITA.find((s) => s === valor) ?? "abertas";
}

/** Cancelled never shows to the customer; completed is "completed" (efetivada). */
const ENCERRADAS = [VISIT_STATUS.CONCLUIDA, VISIT_STATUS.CANCELADA];

const FILTRO_POR_SITUACAO: Record<SituacaoDeVisita, (hoje: Date) => Record<string, unknown>> = {
  efetivadas: () => ({ status: VISIT_STATUS.CONCLUIDA }),
  vencidas: (hoje) => ({ status: { notIn: ENCERRADAS }, scheduledDate: { lt: hoje } }),
  abertas: (hoje) => ({
    status: { notIn: ENCERRADAS },
    OR: [{ scheduledDate: null }, { scheduledDate: { gte: hoje } }],
  }),
};

/** Always by the account's entity: it is the only key linking the customer to the visit. */
export function buildWhereDasVisitasDoCliente(
  workspaceId: string,
  entityId: string,
  situacao: SituacaoDeVisita,
  agora: Date
) {
  return { workspaceId, entityId, deletedAt: null, ...FILTRO_POR_SITUACAO[situacao](inicioDeHoje(0, agora)) };
}

/**
 * The report only goes out when the visit is closed. "Relatório em Elaboração" (report in progress) is
 * a team draft, and the customer would read text that is still going to change.
 */
const COM_RELATORIO: ReadonlySet<number> = new Set([VISIT_STATUS.AGUARDANDO_ASSINATURA, VISIT_STATUS.CONCLUIDA]);

/** Same labels and order as the internal screen (`VISIT_MOTIVOS` in the web). */
const MOTIVOS = [
  { campo: "mot_commercial", rotulo: "Commercial" },
  { campo: "mot_update", rotulo: "Update" },
  { campo: "mot_bug_fix", rotulo: "Bug fix" },
  { campo: "mot_training", rotulo: "Follow-up or training" },
  { campo: "mot_improvement", rotulo: "Improvement request" },
  { campo: "mot_other", rotulo: "Other" },
] as const;

type Tecnico = { display_name?: string; first_name?: string; last_name?: string } | null | undefined;

const nomeDoTecnico = (t: Tecnico) => `${t?.first_name ?? ""} ${t?.last_name ?? ""}`.trim() || t?.display_name || "";

function buildMotivos(v: Record<string, any>): string[] {
  return MOTIVOS.filter((m) => v[m.campo]).map((m) =>
    m.campo === "mot_other" && v.mot_other_description ? `${m.rotulo}: ${v.mot_other_description}` : m.rotulo
  );
}

/** The visit serialized by the internal screen, reduced to what the customer can read. */
export function buildVisitaDoCliente(v: Record<string, any>) {
  const comRelatorio = COM_RELATORIO.has(v.status);
  return {
    id: v.id,
    numero: v.visit_number ?? null,
    situacao: v.status_label,
    vencida: Boolean(v.is_overdue),
    data_programada: v.scheduled_date ?? null,
    inicio: v.started_at ?? null,
    fim: v.finished_at ?? null,
    periodo: v.period ?? null,
    cidade: v.city ?? null,
    entidade: v.entity?.name ?? null,
    tecnicos: [v.technician, v.technician2].map(nomeDoTecnico).filter(Boolean),
    motivos: buildMotivos(v),
    sistemas: (v.projects ?? []).map((p: { name: string }) => p.name),
    funcionalidades: (v.modules ?? []).map((m: { name: string }) => m.name),
    chamados: (v.issues ?? []).map((i: any) => ({ codigo: i.code, titulo: i.name, situacao: i.state?.name ?? "" })),
    resumo_html: comRelatorio ? (v.summary ?? null) : null,
    conclusao_html: comRelatorio ? (v.conclusion ?? null) : null,
  };
}

export type VisitaDoCliente = ReturnType<typeof buildVisitaDoCliente>;
