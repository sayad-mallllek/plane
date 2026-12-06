# After-service follow-up for tickets and visits (W12)

Date: 2026-09-22 · Worker W12. `preview` base at `d64d72d55` (after W08 and W13).
Legacy reference: `intranet/sac_posAtendimento.php` (Quality queue),
`sac_posAtendimento_at.php` (agent queue), `popFinalPos.php` (form) and
`concluiVisitaPos.php` / `concluiVisita.php` (saving).

## 1. What it is (and what it is not)

The TEAM calls the client after the ticket or visit has finished and records how it went.
Quality reviews it and marks it as verified.

**It is not the client portal rating.** That one is the score the client gives, through the
portal, about their own request (another worker). This one is the team's record of the contact
made after closing. The two coexist, with separate tables and screens; neither reads the
other.

## 2. Permissions (action matrix)

| Action | Default | What it unlocks |
| --- | --- | --- |
| `posatendimento.record` | Service, Quality, Manager, admin | See the queue, record the follow-up of a ticket and of a visit, "Complete and do after-service follow-up". |
| `posatendimento.verify` | Quality, Manager, admin | See the queue, verify (with a comment), use the "Internal messenger" channel. |
| `report.view` (already existed) | Member, Manager, admin | Satisfaction report. |

- New group on the Roles screen: "After-service follow-up". `workspace` scope.
- Queue: `requireWorkspaceAnyAction` (new helper in `@utils/permission-checks`, either
  of the two actions). Record: `requireWorkspaceAction(RECORD)`. Verify: `(VERIFY)`.
  Report: `(REPORT_VIEW)`. Detail panel: being a workspace member is enough.
- Tickets always restricted to the systems the person takes part in
  (`findMemberProjectIds`), like the workspace ticket list. A ticket from another system
  is 404. A visit belongs to the whole workspace (same rule as the visits screen).
- Sidebar: item `pos-atendimento` with `requiredActions` (new optional field in
  `IWorkspaceSidebarNavigationItem`, `@plane/constants`); `SidebarItemBase` hides the item
  when neither action is in `useMyWorkspaceActions().can`.

## 3. Model (migration `20260922195000_pos_atendimento`)

`pos_atendimentos` (`PosAtendimento`):

| Column | Note |
| --- | --- |
| `issue_id` / `visit_id` | Unique. CHECK `pos_atendimentos_um_alvo`: exactly one filled. FK with cascade. |
| `expectativa` | 4 yes, 3 partially, 2 no, 1 it was not what was needed (`posatendimento_solucao`). Null only in the history converted from comments. |
| `classificacao` | 3 excellent, 2 good, 1 poor (`posatendimento_satisfacao`). Null in history without a score (238 rows with 0 in the service desk). |
| `problema_resolvido` | `sim`, `parcial`, `nao`. NEW field, required only for visits. |
| `meio_contato` | 1 phone, 2 e-mail, 3 MSN (history only), 4 chat, 5 remote, 6 internal messenger. |
| `observacao`, `recorded_by_id`, `recorded_at` | Who called and when. No FK (survives a deactivated account). |
| `verified_by_id`, `verified_at`, `verification_comment` | Quality verification. |
| `legacy_id` | Unique: the service desk's `posatendimento_id` (idempotent import). |

`workspace_id` has no FK: the record cascades through the ticket or the visit (avoids touching the
`Workspace` model, which every worker edits). Code tables in
`modules/pos-atendimento/pos-atendimento.codes.ts` (`as const` objects, no `enum`).

## 4. API (`apps/api-ts/src/modules/pos-atendimento`)

`index.ts` (thin routes) → `pos-atendimento.service.ts` (rules, injected dependencies) →
`pos-atendimento.dao.ts` (Prisma). `pos-atendimento.query.ts` builds the `where` clauses in pieces
(status, system, entity, contact person, period) for ticket, visit and report.
`pos-atendimento.rules.ts` is pure (form, filters, interleaving, aggregation).
`pos-atendimento.legado.ts` is the service desk translation (pure). Typed errors in
`pos-atendimento.errors.ts` (the `errorHandler` returns `{detail, errors}`).

| Route (`/api/v1/workspaces/:slug/pos-atendimento`) | Who | What it does |
| --- | --- | --- |
| `GET /` | record or verify | Paginated queue (`per_page` up to 1000, `cursor` `limit:page:0`). `situacao` = `pending` (default), `to_verify`, `verified`; `origem` = `all`, `issue`, `visit`; `project_id`, `entity_id`, `responsavel_id`, `desde`, `ate` (a plain date = the whole day in the office time zone). |
| `GET /issues/:id/` · `GET /visits/:id/` | member | Panel: `{concluido, pos}`. |
| `POST /issues/:id/` · `POST /visits/:id/` | record | Records (201). 404 out of reach, 409 if it already exists, 422 if not completed, 400 with `errors[].path` (`expectativa`, `classificacao`, `problema_resolvido`, `meio_contato`, `observacao`). |
| `POST /:pos_id/verify/` | verify | `{comment?}`. 409 if already verified. |
| `GET /report/` | report.view | `{total, classificacao, expectativa, por_sistema, por_entidade}` with count and percentage. Filters: `origem`, `project_id`, `entity_id`, `desde`/`ate` (over the CONTACT date, `recorded_at`). |
| `GET /report/items/` | report.view | Paginated list in the queue format, most recent contact first; `classificacao` = 3, 2, 1 or `none`. |

### Rules

- **Completed**: a ticket in a state of the `completed` group; a visit with `status` Completed (4).
  In the queue, "completed on" = the ticket's `completed_at` (set by a trigger since migration
  `20260923090000_data_de_conclusao`; before it, only the importer set it, so the
  last change is used as a fallback) and the visit's `finished_at` (or the last change).
- **Tabs**: pending follow-up = completed and without a record; pending verification and verified
  = record without and with `verified_at`, even if the ticket was reopened afterwards.
- **Order**: most recent first (the legacy showed the oldest first, which with the migrated
  history would bury the day's work). Tickets and visits interleaved
  (`mergeByConcluidoEm`): each source brings `skip + take` and the page comes out of the interleaving.
- **Whoever verifies and records leaves it already verified** (legacy rule: `concluiVisitaPos.php`
  did this for the Quality department). No verification comment in that case.
- **Contact channel**: MSN refused on a new record; internal messenger only for those with
  `posatendimento.verify` (in the legacy, only Quality saw the option).
- All fields are required (legacy: "Fill in all fields."), except the
  verification comment.
- A malformed id in the URL becomes 404 before reaching Postgres.
- **Report**: a visit with two systems counts in both, so the sum per system can
  exceed the total. "No system" and "No entity" group what has none.

## 5. Screen (`apps/web`)

| File | Role |
| --- | --- |
| `core/services/pos-atendimento.service.ts` | APIService. |
| `core/hooks/use-pos-atendimento.ts` | SWR: `usePosFila`, `usePosPainel`, `useSatisfacao`, `useSatisfacaoItens`, `usePosPermissions`, `refreshPosAtendimento` (revalidates every `POS_ATENDIMENTO` key). |
| `core/components/pos-atendimento/helpers.ts` | Pure and tested (`bun test core/components/pos-atendimento`). |
| `pos-fila.tsx`, `pos-filtros.tsx` | Queue with the three tabs, filters and pagination. |
| `pos-atendimento-modal.tsx` | Form; API errors go back to the field (`mapVisitErrors`). |
| `verificar-modal.tsx` | Shows the record; with `verify` and pending, marks it verified. |
| `pos-atendimento-panel.tsx` | Panel in the ticket detail (`main-content.tsx`, above the activity) and the visit detail (top). |
| `concluir-com-pos-button.tsx` | Phone icon in the ticket header. |
| `satisfacao-relatorio.tsx`, `satisfacao-print-document.tsx` | Report and printing. |
| `app/(all)/[workspaceSlug]/(projects)/pos-atendimento/` | Pages `/pos-atendimento` and `/pos-atendimento/satisfacao`. |

- **Trigger on the ticket**: "Complete and do after-service follow-up" appears for those with `record`
  while the ticket is neither completed nor cancelled. It moves to the first state of the system's
  `completed` group (by order) with the store's `updateIssue`, which goes through the API's transition
  matrix; if the API refuses, the form does not open. Completed and without a follow-up, the panel
  offers "Do after-service follow-up".
- **Trigger on the visit**: "Complete and do after-service follow-up" button next to "Complete", in the
  same situations. The detail's `save` now returns whether it saved; the visit's closing lock
  still applies and, if it refuses, the form does not open.
- Sidebar: label `sidebar.pos_atendimento` (`@plane/i18n`, pt-BR and en), `PhoneCall` icon.
  Rebuild the dist of `@plane/constants` and `@plane/i18n` after touching them.

## 6. Legacy import (`apps/api-ts/scripts/import-pos-atendimento.ts`)

```
DATABASE_URL=... MYSQL_HOST=10.1.2.32 MYSQL_USER=developer MYSQL_PASS=... MYSQL_DB=quality_site_dev \
  bun run scripts/import-pos-atendimento.ts        # DRY_RUN=true only reports
DATABASE_URL=... bun run scripts/import-pos-atendimento.ts   # without MYSQL_HOST: pos-N comments
```

- **With MySQL**: rereads `posatendimento`. Migrated ticket = `issues.external_source =
  'sac_migration'` and `external_id = chamados_id`; person = `users.username = 'sac_<id>'`.
  The follow-up done BY THE VISIT (`visita.visita_posatendimento = 1`, linked by
  `visita_chamados_id`) goes to the migrated visit (`technical_visits.legacy_id`); the rest goes
  to the ticket. Upsert by `legacy_id`: completes what came from the comments (expectation),
  but does not undo a verification done in Plane afterwards.
- **Without MySQL** (or MySQL down): converts the `pos-N` comments from §12 of
  `migrate-sac.ts`: classification, contact channel and verified come from the `metadata`; the
  note and the Quality comment come from the text lines. **The expectation stays
  null**: the old importer wrote `solucao: Boolean(...)`. It never overwrites an existing
  record.
- The service desk has 220 repeated rows on the same ticket: the most recent one stays (highest id); the
  others are reported. A target that already has a follow-up done in Plane is not touched.
- The legacy does not record WHEN it was verified: an imported verified record gets the contact date.
- The `pos-N` comments stay on the ticket (history). Nothing is deleted.
- `migrate-sac.ts` (in `.gitignore`) was not changed: §12 still writes the comments;
  the new script runs after it.

Validation in `plane_w12` (seed + `migrate-sac.ts` with `CHAMADO_MIN_ID=28000
CHAMADO_MAX_ID=28904`: 900 tickets, 892 visits, 20 `pos-N` comments):

| Run | Result |
| --- | --- |
| comments, `DRY_RUN` | read 20, would write 20 |
| comments, 1st | 20 written (expectation null, classification and channel filled in) |
| comments, 2nd | 0 written (idempotent) |
| MySQL, 1st | 11,837 read, 271 written (all from visits: the 20 from comments were from visits and MOVED from the ticket to the visit, now with expectation), 11,557 without a migrated ticket in the slice, 9 repeated on the same target |
| MySQL, 2nd | 271 rewritten, total stays 271 (idempotent upsert); 147 verified |
| MySQL down | falls back to the comments, 0 written |

With this data, the queue answered in 25 to 75 ms (1,335 pending, 124 visits pending
verification, 147 verified) and the report gave 271 records (93.7% excellent, 6.3% good).

## 7. Tests

- `apps/api-ts/tests/unit/pos-atendimento-regras.test.ts`: form, filters, `where`,
  interleaving, aggregation.
- `apps/api-ts/tests/unit/pos-atendimento-service.test.ts`: service with a mocked DAO.
- `apps/api-ts/tests/unit/pos-atendimento-legado.test.ts`: translation of the service desk and the comments.
- `apps/api-ts/tests/unit/catalogo-de-acoes.test.ts`: who gets the two actions.
- `apps/api-ts/tests/unit/permission-checks.test.ts`: `requireWorkspaceAnyAction`.
- `apps/api-ts/tests/contract/pos-atendimento.test.ts`: 14 cases through the real API.
- `apps/web/core/components/pos-atendimento/helpers.test.ts`.

## 8. Conservative decisions and pending items

- The legacy visit follow-up goes to the VISIT only when `visita_posatendimento = 1`; the other
  follow-ups of visit tickets stay on the ticket.
- The pending queue shows every completed ticket without a follow-up, including migrated history (the
  service desk follow-up stopped in 2018): use the period filter. There is no automatic cut by date.
- A record is neither editable nor deletable (the legacy did not allow it either; the form opened
  locked after being filled in). If needed, it is a new route with its own action.
- No bell notification and no SSE: the queue revalidates when saving from its own screen.
- The report by period uses the contact date, not the closing date.
- Port 8112 was taken by W11's proxy; the contract tests ran on 8122.
- E-mail tests (`sessao-e-senha`, `portal-senha`) also need `SMTP_FROM` on the
  server and in `bun test` (with only `SMTP_HOST`, SMTP counts as not configured).
- `migrate-sac.ts` was COPIED from the main checkout only to generate the validation data and
  deleted afterwards (it is in `.gitignore`); the `migrate-sac-etapas` test only passes with it present.
