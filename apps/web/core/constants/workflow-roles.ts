/**
 * Shared vocabulary for the roles and permissions screens.
 *
 * Only labels and the stage catalog used in the selectors. Who can do what
 * and which transitions each role performs always come from `GET /roles/` — never
 * from here.
 */

/** Labels for the stage groups used by the backend. */
export const STATE_GROUP_LABELS: Record<string, string> = {
  triage: "Triage",
  backlog: "Backlog",
  unstarted: "Not started",
  started: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

export type TWorkflowStateOption = {
  group: string;
  name: string;
};

/**
 * Default workflow stages (mirrors DEFAULT_STATES from the backend migration).
 * Only used to populate the "from → to" selectors when assembling a new
 * transition; already configured transitions always come from the API.
 */
export const WORKFLOW_STATE_TEMPLATE: TWorkflowStateOption[] = [
  { group: "triage", name: "Triagem" },
  { group: "backlog", name: "Pendências" },
  { group: "unstarted", name: "A Fazer" },
  { group: "started", name: "Em Análise" },
  { group: "started", name: "Em Desenvolvimento" },
  { group: "started", name: "Em Teste" },
  { group: "completed", name: "Concluído" },
  { group: "cancelled", name: "Cancelado" },
];

/** Readable label for one side of the transition (`state_name` null = the whole group). */
export const describeTransitionSide = (group: string, stateName: string | null): string =>
  stateName ?? `Any stage in ${STATE_GROUP_LABELS[group] ?? group}`;
