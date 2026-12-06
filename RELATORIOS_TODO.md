# Action Plan — Managerial Reports Module (Service Desk / Plane TS)

> Goal: deliver a rich set of **managerial reports** on tickets, technical visits, systems,
> entities, users, time spent, priority and interactions — all **visible on screen** in the
> application, with an option to **generate a PDF for printing**.
>
> Stack: Backend `apps/api-ts` (Bun + Elysia + Prisma 7). Frontend `apps/web` (React Router + MobX).
> All new features are **TypeScript only** (Django in `api/` is read-only).

---

## 0. Domain context (service desk → Plane mapping)

| Service desk concept  | Plane model         | Note |
|-----------------------|---------------------|------|
| Ticket                | `Issue`             | `priority`, `stateId` (group), `entityId`, `legacyTicketNumber`, `completedAt`, `createdAt` |
| System                | `Project`           | 1 system = 1 project |
| Entity / Client       | `Entity`            | workspace-scoped (`name`, `city`, `state`, `entityType`) |
| Subject / Type        | `Label`             | used for the activity type (fix/improvement/project/question) |
| Message / Interaction | `IssueComment`      | count per ticket/user |
| Time spent            | `IssueTimeLog`      | `durationMinutes`, `loggedDate`, `memberId` |
| Technician / Agent    | `User` / `IssueAssignee` | |
| Technical visit       | `TechnicalVisit`    | `status` 0-5, reasons `mot_*`, `technicianId`, `entityId`, `city`, dates |
| Ticket status         | `State.group`       | backlog / unstarted / started / completed / cancelled |
| Priority              | `Issue.priority`    | urgent / high / medium / low / none |

---

## 1. Report catalog

Each report has: an **on-screen view** (KPI cards + tables + bars) and **PDF/print export**.
All of them accept period filters (`date_from`, `date_to`), project(s) and entity where applicable.

### A. Tickets
1. **Tickets Overview** (`tickets-overview`)
   - KPIs: total, open, in progress, completed, cancelled, completion rate, average resolution time (days), average first response time.
   - Distributions: by priority, by status (group), by activity type (label).
2. **Tickets by System** (`by-system`)
   - Ranking of systems (projects) with the most tickets, % of total, open vs completed, average resolution time per system, predominant priority.
3. **Tickets by Entity** (`by-entity`)
   - Ranking of entities/clients, total tickets, open/closed, average time, priority distribution, city/state.
4. **Tickets by Priority / Urgency** (`by-priority`)
   - Distribution by priority, average resolution time by priority, urgent/high tickets **open the longest** (critical list with age in days).
5. **Tickets by Activity Type** (`by-type`)
   - Fix / Improvement / Project / Question (via labels), volume and average time per type.

### B. Productivity & People
6. **Productivity per User/Technician** (`productivity`)
   - Per assignee: tickets assigned, resolved, resolution rate, average resolution time, total time logged (h), number of interactions.
7. **Time Spent (Time Tracking)** (`time-tracking`)
   - Hours logged per user, per system and per entity in the period; grand total; average per ticket; ranking of the tickets that consumed the most time.
8. **Interactions / Messages** (`interactions`)
   - Total interactions, average per ticket, tickets with the most interactions (possible bottleneck), interactions per user, per system.

### C. Technical Visits
9. **Visits Overview** (`visits-overview`)
   - Total and distribution by status, by reason (update/fix/training/improvement/sales/other), by technician, by entity, by city; average duration (start→end); visits scheduled in the period.

### D. Managerial / Temporal
10. **Time Trend** (`trends`)
    - Monthly/weekly series: tickets created vs completed; backlog evolution; seasonality.
11. **Backlog Aging** (`backlog-aging`)
    - Open tickets by age bracket: 0-7d, 8-30d, 31-90d, 90+d; by system/entity; critical "aged" tickets.
12. **SLA / Resolution Time** (`sla`)
    - Distribution of resolution times (brackets), % resolved in ≤24h / ≤72h / ≤7d / >7d, by priority.
13. **Executive Dashboard** (`executive`)
    - Consolidation of the main KPIs on a single screen for management (overall health, top systems, top entities, urgent/backlog alerts).

---

## 2. Backend — `apps/api-ts/src/modules/reports/index.ts`

- Prefix: `/workspaces/:slug/reports`.
- Pattern of the existing modules: `new Elysia({ prefix }).use(authPlugin)`, `getWorkspaceOrFail`, `requireWorkspaceMember`.
- Common filters parsed in the helper `buildBaseWhere(query, wsId)`: `project_ids`, `entity_id`, `date_from`, `date_to`.
- Use `prisma.groupBy`, `count`, and `$queryRaw` for time averages (EXTRACT EPOCH) as already done in `analytics`.
- Endpoints (GET):
  - [ ] `/tickets-overview/`
  - [ ] `/by-system/`
  - [ ] `/by-entity/`
  - [ ] `/by-priority/`
  - [ ] `/by-type/`
  - [ ] `/productivity/`
  - [ ] `/time-tracking/`
  - [ ] `/interactions/`
  - [ ] `/visits-overview/`
  - [ ] `/trends/`
  - [ ] `/backlog-aging/`
  - [ ] `/sla/`
  - [ ] `/executive/`
  - New (W14): `/milestones-by-user/`, `/returned/`, `/weekly-summary/`, `/balance/`,
    `/ticket-log/`, `/tv-panel/` in `rotas-de-chamados.ts` (one service and one DAO per report).
- [ ] Register `reportsModule` in `apps/api-ts/src/index.ts`.

## 3. Frontend — `apps/web`

- [ ] Service `reports.service.ts` (extends `APIService`) with 1 method per endpoint.
- [ ] Route `:workspaceSlug/reports` and `:workspaceSlug/reports/:reportId` in `app/routes/core.ts`.
- [ ] Pages in `app/(all)/[workspaceSlug]/(projects)/reports/`.
- [ ] Sidebar entry: `reports` item in `packages/constants/src/workspace.ts` + icon in `ce/.../sidebar/helper.tsx` + i18n label `sidebar.reports`.
- [ ] Reports landing: grid of cards per category with description and link.
- [ ] Reusable components: `ReportShell` (header + filters + "Generate PDF / Print" button), `KpiCard`, `BarList`, `ReportTable`.
- [ ] Period/project/entity filters in each report's bar.

## 4. PDF / Print export

- [ ] Approach: **native browser printing** (`window.print()`) with an `@media print` stylesheet
      that hides the sidebar/chrome and formats the report (header with logo + period + generation date).
      It allows a reliable "Save as PDF" for any report (long tables, multiple pages).
- [ ] `PrintableReport` component that wraps the content, injects the print header/footer and triggers `print()`.
- [ ] (Optional, future) branded export via `@react-pdf/renderer` (already a dependency) for a direct `.pdf` download.

## 5. Validation

- [ ] `pnpm --filter web typecheck` / `api-ts` build.
- [ ] Test each endpoint with a sample workspace.
- [ ] Check printing (A4 layout, page breaks).

---

## Progress

- [x] Architecture exploration
- [x] Plan written (this file)
- [x] Backend: reports module — 13 endpoints (`apps/api-ts/src/modules/reports/index.ts`)
- [x] Backend: registration in the index (`apps/api-ts/src/index.ts`)
- [x] Frontend: service (`reports.service.ts`) + routes (`app/routes/core.ts`) + sidebar (`constants/workspace.ts`, `helper.tsx`, `sidebar-item.tsx`) + i18n
- [x] Frontend: landing (`reports/page.tsx`) + 13 reports (`components/reports/{catalog,ui,renderers}`) + detail (`reports/[reportId]/page.tsx`)
- [x] Frontend: PDF/print (button "Generate PDF / Print" + `@media print` on the detail page)
- [x] Validation: typecheck of the new files with no errors (backend and frontend)

### Suggested next steps
- [ ] Test endpoints with a real workspace and tune performance (indexes) for large volumes.
- [ ] (Optional) Branded `.pdf` export via `@react-pdf/renderer` in addition to native print.
- [x] Multi-system filter on screen (`project_ids` as csv; multiple `ProjectDropdownBase`).
- [ ] (Optional) Charts (lines/pie) with a chart library in place of the bars.
- [x] Tests for the `reports` module: `tests/unit/relatorio-*.test.ts` and
      `tests/contract/relatorios-de-chamados.test.ts` (the 14 old ones still have no contract of their own).

## 6. Intranet gaps (W14, 2026-09-22)

Details, milestone rules and decisions: `.claude/relatorios.md`.

- [x] Stage milestone engine over `issue_activities` (assigned, IT finished, approved,
      closed, returned), reused by `time-in-state`.
- [x] Tickets per user with the milestones (`milestones-by-user`): by assignee or by who approved.
- [x] Tickets returned per period (`returned`).
- [x] Weekly summary assignee × system × type (`weekly-summary`).
- [x] By system with pending / in progress / awaiting approval / completed and cross-tab with type;
      by type with the system × type matrix.
- [x] Monthly and yearly balance with running total and free period (`balance`); `trends` respects the period.
- [x] Visits: `by_system`, state, city and system filters (screen and print).
- [x] Consolidated ticket log (`ticket-log`) with stage, role, person, period and system.
- [x] Print of the audit filtered by user (Settings > Audit).
- [x] Ticket print with annual number, closing and history.
- [x] Analytical hours per analyst, with the entries (`time-tracking.by_analyst`).
- [x] IT and Quality TV panel (`/:workspace/painel/:setor`, `tv-panel`): SSE and urgent alert.
- [x] `completed_at` written by a trigger on every stage-change path, with backfill from the history
      (the resolution averages of the old reports now count tickets completed through the UI).
