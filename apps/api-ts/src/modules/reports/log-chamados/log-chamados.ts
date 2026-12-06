/**
 * Consolidated ticket log (`relatorioLogChamados*.php` of the service desk): the history
 * of all tickets in one place, merging the activities (`issue_activities`)
 * and the comments. Pure.
 */

/** English label for each field of the activity trail. */
const ROTULO_DO_CAMPO: Record<string, string> = {
  issue: "Created the ticket",
  state: "Changed the stage",
  priority: "Changed the priority",
  assignees: "Changed the assignees",
  labels: "Changed the labels",
  name: "Changed the title",
  description: "Changed the description",
  target_date: "Changed the due date",
  start_date: "Changed the start date",
  parent: "Changed the parent ticket",
  estimate_point: "Changed the estimate",
  intake_replica: "Replicated the request",
  comment: "Commented",
};

export function describeAtividade({ field }: { verb: string; field: string | null }): string {
  return ROTULO_DO_CAMPO[field ?? ""] ?? `Changed ${field ?? "the ticket"}`;
}

export function mergeLogDeChamados<T extends { em: Date }>(atividades: T[], comentarios: T[]): T[] {
  return [...atividades, ...comentarios].toSorted((a, b) => b.em.getTime() - a.em.getTime());
}
