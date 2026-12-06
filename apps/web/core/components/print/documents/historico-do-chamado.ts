/**
 * History and closure for the ticket printout.
 *
 * The labels mirror `describeAtividade` in api-ts
 * (`apps/api-ts/src/modules/reports/log-chamados/log-chamados.ts`): api-ts does not
 * depend on the `@plane/*` packages, so there is nowhere to put a single source. Field
 * novo na trilha entra nos dois mapas.
 */
import type { TIssueActivity } from "@plane/types";

const ROTULO_DO_CAMPO: Record<string, string> = {
  issue: "Criou o chamado",
  state: "Mudou a etapa",
  priority: "Mudou a prioridade",
  assignees: "Changed the assignees",
  labels: "Mudou as etiquetas",
  name: "Changed the title",
  description: "Changed the description",
  target_date: "Mudou o prazo",
  start_date: "Changed the start date",
  parent: "Mudou o chamado pai",
  estimate_point: "Mudou a estimativa",
  intake_replica: "Replicated the request",
};

/** Fields whose value is short text that fits in the printout (description and dates are left out). */
const CAMPOS_COM_VALOR = new Set(["state", "priority", "name", "parent", "estimate_point"]);

type TAtividade = Pick<TIssueActivity, "id" | "verb" | "field" | "old_value" | "new_value" | "created_at"> & {
  actor_detail?: { display_name?: string } | null;
};

const byData = (a: TAtividade, b: TAtividade) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime();

const readDetalhe = (a: TAtividade) =>
  CAMPOS_COM_VALOR.has(a.field ?? "") ? `${a.old_value || "—"} → ${a.new_value || "—"}` : "";

export function buildHistoricoDoChamado(atividades: TAtividade[]) {
  return [...atividades].sort(byData).map((a) => ({
    id: a.id,
    em: a.created_at,
    autor: a.actor_detail?.display_name ?? "—",
    acao: ROTULO_DO_CAMPO[a.field ?? ""] ?? `Alterou ${a.field ?? "o chamado"}`,
    detalhe: readDetalhe(a),
  }));
}

const GRUPOS_ENCERRADOS = new Set(["completed", "cancelled"]);

/**
 * Closure: the last entry in the closed stage the ticket is in. The screen
 * does not write `completed_at` on completion; it only exists on migrated tickets.
 */
export function readEncerramento(
  atividades: TAtividade[],
  etapaAtual: { name: string; group: string } | undefined,
  concluidoEm: string | null | undefined
) {
  if (!etapaAtual || !GRUPOS_ENCERRADOS.has(etapaAtual.group)) return null;
  const entrada = atividades
    .filter((a) => a.field === "state" && a.new_value === etapaAtual.name)
    .sort(byData)
    .at(-1);
  if (entrada)
    return { em: entrada.created_at, por: entrada.actor_detail?.display_name ?? null, etapa: etapaAtual.name };
  return concluidoEm ? { em: concluidoEm, por: null, etapa: etapaAtual.name } : null;
}
