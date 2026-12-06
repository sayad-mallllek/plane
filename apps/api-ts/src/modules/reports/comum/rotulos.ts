/** Priority and stage group labels used by the reports. */
import { ROTULO_DE_PRIORIDADE } from "@utils/prioridade";

// The labels are the same as in the rest of the system (@utils/prioridade); only the
// absence changes its name: in a report legend "No priority" says more
// than the picker "None".
export const PRIORITY_LABELS: Record<string, string> = { ...ROTULO_DE_PRIORIDADE, none: "No priority" };

export const GROUP_LABELS: Record<string, string> = {
  triage: "Triage",
  backlog: "Backlog",
  unstarted: "Not started",
  started: "In progress",
  completed: "Completed",
  cancelled: "Canceled",
};
