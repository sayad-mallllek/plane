# Ticket reports, stage milestones and TV panel

Date: 2026-09-22 · Worker W14. Reference legacy: `siteintranet/relatoriosmanuais/`,
`intranet/relatorio/` and `intranet/painel/`. Overall reports plan: `RELATORIOS_TODO.md`.

## 1. Where it lives

```
apps/api-ts/src/modules/reports/
  index.ts                 the 14 old reports (tickets-overview … time-in-state)
  rotas-de-chamados.ts     new routes, thin (report.view + service)
  comum/                   filters (parseFilters, issueWhere…), period in Brasília time,
                           type by label, serialized ticket, member roles, errors
  marcos/                  milestone engine (pure) + stage-history DAO + service
  analitico-por-usuario/   devolvidos/  sintetico-semanal/  balanco/  log-chamados/
  horas-analiticas/        visao-por-sistema/  visitas/  painel-tv/
```

Each report: `<name>.ts` pure (tested without a database), `<name>.dao.ts` query only,
`<name>.service.ts` orchestrates. A report that only reads through the milestones DAO has no DAO of its own.

Frontend (`apps/web`): `core/components/reports/{catalog.ts, filtros-do-relatorio.ts,
report-filters.tsx, renderers.tsx, renderers-chamados.tsx, painel-tv/}`, hook
`core/hooks/use-report.ts` (SWR), page `reports/[reportId]/page.tsx`, panel in
`app/(all)/[workspaceSlug]/(painel)/painel/[setor]/page.tsx`.

## 2. Milestone engine (`marcos/marcos.ts`)

Reads `issue_activities` with `field = "state"`. **The trail stores the stage NAME** (from/to),
not the id; the group comes from `findGrupoDaEtapa` (workspace stages, by name).

| Milestone | Rule |
| --- | --- |
| assigned | first row of `issue_assignees` (includes a removed link); in the per-user list, THAT person's assignment |
| IT start | first entry into "Em Desenvolvimento" (In Development) |
| IT finished | LAST exit from "Em Desenvolvimento" that is not to a cancelled stage (the legacy read the last "finished") |
| approved | last exit from "Em Teste" (In Testing) to a stage in the `completed` group, with who moved it |
| closed | last entry into a closed stage, only if the ticket is STILL closed; with no history, `completed_at` |
| return | each move back "Em Teste" → "Em Desenvolvimento" |

**`completed_at` is written by the database.** Trigger `issues_sync_completed_at` (migration
`20260923090000_data_de_conclusao`, helper `@utils/data-de-conclusao`): entering a stage in the
`completed` group writes now; leaving clears it; a date sent along with the write (importer) wins.
Same rule as the original Plane: **cancelled is not completion**. Applies to every path (PATCH,
bulk edit, triage, request, creation, draft, import). The backfill
(`backfill_issue_completed_at()`, `scripts/backfill-completed-at.ts`, runs in the migration) uses the
last entry into the current stage from the history, or `updated_at` with no history, and clears those that were
reopened. The milestone engine still treats cancelled as closed (it is the service desk's "closed").
Bulk edit now writes the stage change to the history.

"Time in each stage" (`time-in-state`) reads the same `findTransicoesDeEtapa`.

Stage names: `STATE` from `@utils/permissions` (single source, same as `DEFAULT_STATES`).
Ticket type: label Correção / Melhoria / Projeto (Fix / Improvement / Project) (`DEFAULT_LABELS`), otherwise Outros (Other);
with two, Correção > Melhoria > Projeto.

## 3. Routes (all GET, `report.view`)

| Route | What | Parameters beyond the common ones |
| --- | --- | --- |
| `milestones-by-user/` | totals per person + sample of the most recent tickets | `user_id`, `perfil` (responsavel, homologacao), `situacao` (todos, abertos, encerrados), `por_usuario` (sample size; default 25, max 200) |
| `milestones-by-user/:userId/` | one person's tickets, paginated | the same filters as the listing, plus `page` and `per_page` (default 50, max 200) |
| `returned/` | returned in the period, with who returned them | |
| `weekly-summary/` | owner × system × type: interactions, completed, pending | default period: current week (Monday to Sunday, Brasília) |
| `balance/` | balance with previous balance, opened, closed, difference and current balance | `granularidade` (mes, ano); default: current year / since the 1st ticket |
| `ticket-log/` | activities + comments, most recent first | `etapa` (the ticket's CURRENT stage), `funcao` (key of the actor's role), `user_id`, `limit` (default 500, max 2000); returns `funcoes` and `etapas` for the filters |
| `tv-panel/` | department panel | `setor` (ti, qualidade), 400 otherwise |

Common: `project_ids` (csv, several systems), `entity_id`, `date_from`, `date_to`.

Extended reports:
- `by-system/`: each row gains `situacoes` (pendente, em_andamento, a_homologar = "Em Teste",
  concluido, cancelado) and `por_tipo` (the same counts by type).
- `by-type/`: gains `by_system` (system × type matrix).
- `trends/`: respects `date_from/date_to` (before: fixed 12-month window); month in Brasília time.
- `visits-overview/`: filters `uf` (of the entity), `city` (of the visit, otherwise of the entity), `project_ids`
  (the visit's JSON `project_ids`); gains `by_system`.
- `time-tracking/`: gains `by_analyst` (each person's entries) and the `user_id` filter. The period
  now applies to the ENTRY DATE; before, it also required the ticket to be open in the period, and
  hours logged today on an old ticket disappeared.

## 4. TV panel (REPLACED — see `.claude/paineis-tv.md`)

> The panel described below was replaced by the **TV panels without login** (W18):
> the reports' `tv-panel/` route and the screen that required login are gone, the columns
> became configurable per workspace and three more panels were added
> (service, map and backups). What follows stands as history of what the service desk
> had and of how the mapping came about.

### How it was

`/:workspaceSlug/painel/ti` and `/qualidade`, outside the layout with a menu (full screen; button for
`requestFullscreen`). Entry from the Reports screen.

| Department | Columns (stage) | People | Sound alert |
| --- | --- | --- | --- |
| IT | To do, In development, In approval (Em Teste) | owners with role `ti` | urgent in To do (A Fazer) |
| Quality | Check (Triagem), Analyze (Em Análise), Approve (Em Teste), with % | owners with role `qualidade` | urgent in Triagem or Em Teste |

- The service desk's "Stalled client" = urgent priority.
- Refresh via SSE (`useRealtimeRefetch` on `issue`/`intake` events) and, as a safeguard, every 60 s.
- Sound: Web Audio (no file). The browser requires a click: "Enable sound" button. Plays when a
  new urgent appears and repeats every 5 min while there is one (like the service desk).
- New department = one entry in `PAINEIS` (`painel-tv/painel-tv.ts`).
- Each person's role comes from `comum/funcoes.dao.ts` (same resolution as `resolveRole`), only
  for grouping. Permission is still governed by the action matrix.

## 5. Decisions (conservative, recorded)

- Legacy "Assigned" (IT with an owner and not started) did not become a panel column: whoever moves the card
  becomes the owner automatically, so every ticket in To do would have an owner.
- Weekly summary: completed = "IT finished" in the period (IT view, like the legacy);
  pending = open and outside "Em Teste", a snapshot of now; interaction = the person's comment
  in the period. The Quality view is the analytic one with `perfil=homologacao`.
- The legacy counted a type 3 fix as both Improvement and Project at once (bug); here each
  ticket has a single type.
- Balance: cancelled also leaves the balance; "difference" = closed − opened (the service desk's monthly
  "balance"); "current balance" is the cumulative one (the annual one).
- Consolidated log: `etapa` filters the ticket's CURRENT stage; `funcao` filters who acted.
- Per-user analytic: the listing returned ALL tickets nested per person (46 thousand in
  production, ~35 MB in a single JSON) and froze the screen. Now it returns the totals (`chamados_total`, `abertos`,
  `encerrados`) and a sample of the most recent; one person's full list comes out paginated in
  `milestones-by-user/:userId/`. Since pagination would recompute the milestones of all tickets on
  every page, the aggregated result is cached for 60 s per filter, in the API process
  (`reports/comum/cache-em-memoria.ts`); the report accepts that delay.
- Ticket printing: history labels mirror `describeAtividade` of api-ts (api-ts
  does not depend on `@plane/*`); a new trail field goes into both maps.
- Audit: printing fetches up to 1000 records of the current filters; the CSV is still the
  full export. Printing is recorded in the trail itself (`print` in `audit_log`).
- Did not become reports: pending items for newsletter/quiz/oracle (`pendencias_qualidade.php`,
  newsletters became another system), business hours 07:30-17:45 with holidays
  (`listar_relatorio_semanal_horas.php`: here it is logged time), the panel's "outside business hours".

## 6. Open items

1. (Resolved) `completed_at` is now written by the trigger; the averages in the old reports
   count tickets completed via the UI. A ticket with no history gets `updated_at` in the
   backfill, which is an approximation.
2. The system × type matrix and the per-system view load the filter's tickets in memory
   (no relation `_count`). For very large databases, replace with `groupBy` by stage+label.
3. Panel: the service desk's "outside business hours" and the per-system icon were not brought over.
4. A ticket with a stage renamed outside the standard (`STATE`) does not enter the IT/approval milestones.
