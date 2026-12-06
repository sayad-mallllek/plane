/**
 * Catalog of management reports.
 * Each item describes a report available at /:workspaceSlug/reports/:reportId.
 * `id` matches the route segment and the ReportsService method / backend endpoint.
 */

import type { TFiltroDoRelatorio } from "@/components/reports/filtros-do-relatorio";

export type ReportCategory = "chamados" | "pessoas" | "visitas" | "gerencial";

export type ReportMeta = {
  id: string;
  title: string;
  description: string;
  category: ReportCategory;
  /** lucide icon name (resolved in the component) */
  icon: string;
  /** filters applicable to this report (see filtros-do-relatorio.ts) */
  filters: TFiltroDoRelatorio[];
};

export const REPORT_CATEGORIES: { key: ReportCategory; label: string; description: string }[] = [
  { key: "chamados", label: "Tickets", description: "Volume, distribution and performance of tickets" },
  { key: "pessoas", label: "Productivity & People", description: "Technician performance, time spent and interactions" },
  { key: "visitas", label: "Technical Visits", description: "Visits by status, reason, technician and entity" },
  { key: "gerencial", label: "Management & Time", description: "Executive views, trends and SLA" },
];

export const REPORTS: ReportMeta[] = [
  {
    id: "tickets-overview",
    title: "Tickets Overview",
    description: "Overall KPIs, completion rate, average resolution time and distribution by priority and status.",
    category: "chamados",
    icon: "LayoutDashboard",
    filters: ["period", "project", "entity"],
  },
  {
    id: "by-system",
    title: "Tickets by System",
    description: "Ranking of systems with the most tickets, % of total, open vs completed and average time.",
    category: "chamados",
    icon: "MonitorSmartphone",
    filters: ["period", "entity"],
  },
  {
    id: "by-entity",
    title: "Tickets by Entity",
    description: "Ranking of clients/entities, volume, priority and average resolution time.",
    category: "chamados",
    icon: "Building2",
    filters: ["period", "project"],
  },
  {
    id: "by-priority",
    title: "Tickets by Priority",
    description: "Distribution by urgency, resolution time by priority and critical list of open urgent tickets.",
    category: "chamados",
    icon: "Flame",
    filters: ["period", "project", "entity"],
  },
  {
    id: "by-type",
    title: "Tickets by Activity Type",
    description: "Fix, improvement, project and question (via labels): volume and average time by type.",
    category: "chamados",
    icon: "Tags",
    filters: ["period", "project", "entity"],
  },
  {
    id: "productivity",
    title: "Productivity by Technician",
    description: "Assigned and resolved tickets, resolution rate, logged time and interactions per assignee.",
    category: "pessoas",
    icon: "Users",
    filters: ["period", "project", "entity"],
  },
  {
    id: "time-tracking",
    title: "Time Spent",
    description:
      "Hours logged by user and system, the tickets that consumed the most time and each analyst's entries.",
    category: "pessoas",
    icon: "Clock",
    filters: ["period", "project", "entity", "user"],
  },
  {
    id: "interactions",
    title: "Interactions / Messages",
    description: "Total interactions, average per ticket and tickets with the most messages (possible bottlenecks).",
    category: "pessoas",
    icon: "MessagesSquare",
    filters: ["period", "project", "entity"],
  },
  {
    id: "visits-overview",
    title: "Visits Overview",
    description: "Visits by status, reason, technician, entity, city and system, with average duration.",
    category: "visitas",
    icon: "Wrench",
    filters: ["period", "project", "entity", "location"],
  },
  {
    id: "trends",
    title: "Time Trend",
    description: "Tickets created vs completed per month in the period (default: last 12 months).",
    category: "gerencial",
    icon: "TrendingUp",
    filters: ["period", "project", "entity"],
  },
  {
    id: "backlog-aging",
    title: "Backlog Aging",
    description: "Open tickets by age band (0-7d, 8-30d, 31-90d, 90+) and the oldest ones.",
    category: "gerencial",
    icon: "Hourglass",
    filters: ["project", "entity"],
  },
  {
    id: "sla",
    title: "SLA / Resolution Time",
    description: "Distribution of resolution times, % within 24h/72h and average time by priority.",
    category: "gerencial",
    icon: "Timer",
    filters: ["period", "project", "entity"],
  },
  {
    id: "executive",
    title: "Executive Dashboard",
    description: "Consolidation of the main indicators for management: overall health, top systems and entities.",
    category: "gerencial",
    icon: "Gauge",
    filters: ["period", "project", "entity"],
  },
];

// ── Reports on the milestones per stage (assigned, IT, approval, closing) ──
REPORTS.push(
  {
    id: "milestones-by-user",
    title: "Tickets by User",
    description: "Analytical list of each person with the dates of assignment, IT, approval and closing.",
    category: "pessoas",
    icon: "ListChecks",
    filters: ["period", "project", "entity", "user", "perfil", "situacao"],
  },
  {
    id: "weekly-summary",
    title: "Weekly Summary",
    description: "Assignee by system and type: interactions, completed in IT and pending. Default: current week.",
    category: "pessoas",
    icon: "CalendarRange",
    filters: ["period", "project", "entity"],
  },
  {
    id: "returned",
    title: "Returned Tickets",
    description: "Tickets that went back from Em Teste to Em Desenvolvimento, with who returned them and when.",
    category: "chamados",
    icon: "Undo2",
    filters: ["period", "project", "entity"],
  },
  {
    id: "ticket-log",
    title: "Ticket Log",
    description: "Consolidated history of changes and comments, by stage, role, person, period and system.",
    category: "chamados",
    icon: "ScrollText",
    filters: ["period", "project", "entity", "etapa", "funcao", "user"],
  },
  {
    id: "balance",
    title: "Tickets Balance",
    description: "Opened, closed and accumulated balance per month or per year.",
    category: "gerencial",
    icon: "Scale",
    filters: ["period", "project", "entity", "granularidade"],
  }
);

export function getReportMeta(id: string): ReportMeta | undefined {
  return REPORTS.find((r) => r.id === id);
}
