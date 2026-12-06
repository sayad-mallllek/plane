# Technical visits (W08)

Date: 2026-09-22 · Worker W08. Base `preview` at `73034d4ca` (after W01 and W02).
Reference legacy: `intranet/sac_visitas*.php`, `sac_chamadoNovoVisita.php`,
`criaRelatorioVisita.php`, `popImprimeVisita.php`, `popImprimeTreinamento.php`,
`includes/funcoesAjax.php` (cases 25 to 29) and `includes/funcoesAjaxVisitas.php`.

## 1. Where it lives

### Backend (`apps/api-ts/src/modules/technical-visit/`)

| File | Role |
| --- | --- |
| `index.ts` | Thin routes: require the matrix action and call the service. The `/report/` route stayed as it was (W14 owns the aggregated reports). |
| `visit.service.ts` | Rules: create (including from a ticket), edit, closing lock, links, attachments. |
| `visit.dao.ts` | Prisma only: visit include, references, N-YYYY counter, attachments. |
| `visit-serializer.ts` | JSON contract (snake_case). |
| `visit-access.ts` | Pure: who can touch what (owner technician × `visit.manage.all`). |
| `visit-closing.ts` | Pure: closing lock and "open ticket". |
| `visit-filters.ts` | Pure: list filters and "overdue". |
| `visit-number.ts` | Pure: `N-YYYY` format, year in the office time zone, highest N already used. |
| `visit-error.ts` | Typed errors with status (`VisitError`, `VisitReferenceError`, `VisitClosingError`). |
| `visit-status.ts` | `VISIT_STATUS` (W01). |

`src/index.ts` (`errorHandler`) now returns `errors: [{path, message}]` when the thrown error
carries that field. It applies to any module that throws an error with `status` + `errors`.

### Frontend (`apps/web`)

| File | Role |
| --- | --- |
| `core/services/technical-visit.service.ts` | The visit's APIService (includes multipart and blob download). |
| `core/hooks/use-technical-visits.ts` | SWR: `useTechnicalVisits`, `useTechnicalVisit`, `useVisitPermissions`. |
| `core/components/technical-visits/types.ts` | Single `TTechnicalVisit` type (screen, service, print). |
| `core/components/technical-visits/visit-rules.ts` | Pure and tested: per-field error, attendance list sheets, list parameters, edit mode. |
| `core/components/technical-visits/visit-detail.tsx` | Detail screen. |
| `create-visit-modal.tsx`, `create-visit-from-issue-button.tsx` | New visit (list and ticket detail). |
| `visit-linked-issues.tsx`, `visit-attachments.tsx`, `visit-modules-picker.tsx`, `visit-report-editors.tsx` | Detail blocks. |
| `core/components/print/documents/technical-visits-print-document.tsx` | List, report (with signature) and attendance list. |
| `app/(all)/[workspaceSlug]/(projects)/visits/` | List and detail pages. |

## 2. Rules

### Permissions (action matrix, no role number)

| Action | Default | What it allows |
| --- | --- | --- |
| `visit.manage` (already existed) | Service, Quality, IT, Member, Manager, admin | Create a visit (choosing the technician), and, **if you are the visit's technician**, fill in the report, link tickets, attach. |
| `visit.manage.all` (new) | Manager and admin | Change technician and date, cancel, delete, edit any visit's report and touch a closed visit. |

- "Owner technician" is `technician_id`. The 2nd technician does not edit (in the service desk only `visita_usuarios_id` edited).
- Resending the technician and date that are already saved does not count as a change: the screen sends the
  whole form.
- Completed or Cancelled visit: 409 for anyone without `visit.manage.all`.
- The frontend decides what to enable via `getVisitEditMode` (`tudo`, `relatorio`, `leitura`); the API
  checks again in `visit-access.ts`.

### Number `N-YYYY`

- Generated on the server at creation; the `visit_number` the client sends is ignored.
- Per workspace and per year (year in the `APP_TIMEZONE` time zone, default `America/Campo_Grande`).
- Table `technical_visit_counters (workspace_id, year, last_number)`. The increment is an
  `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` (hand-written SQL on purpose: Prisma's `upsert`
  does not always become ON CONFLICT). The counter starts from the highest N already saved in the year, so the visits
  imported from the service desk (`41-2026`) are respected: the next one is `42-2026`.
- The visit's OWN generator. The ticket numbering (W03) is not touched.

### Creation

- `technician_id` defaults to whoever creates. Technician and 2nd technician must be active workspace members;
  the 2nd cannot be the same. The error comes back with `errors[].path`.
- Empty city = the entity's `entities.city`. On screen, choosing the entity fills in the city and
  it stays editable. On PATCH, changing the entity without sending `city` also pulls the city.
- **From a ticket** (`issue_ids`): born linked; without `entity_id`, uses the ticket's entity;
  without `project_ids`, uses its system. A ticket from another workspace: 400 on `issue_ids`.
  On screen: "Create technical visit" button (marker icon) in the ticket detail header.

### Linked tickets

- `issues: [{id, name, code, sequence_id, project_id, project_identifier, state, is_open}]` and
  `issue_ids` in every visit response (list included).
- `POST /:visit_id/issues/` now checks the workspace (before, it linked any id) and returns the whole
  visit. Linking again: 409. `DELETE` without a link: 404.
- The screen's search uses `/workspaces/:slug/search/` (the same as the palette).

### Lock on closing

Applies when entering **Concluída** (Completed) and **Aguardando Assinatura** (Awaiting Signature) (the report that goes
for signature is the one that closes). Refuses with 422 and each field:

| `path` | Rule |
| --- | --- |
| `started_at` / `finished_at` | Start and end date and time; end after start. |
| `summary`, `conclusion` | Non-empty editor text (`<p></p>` counts as empty). |
| `motivos` | At least one of the 6 reasons. |
| `issues` | No linked ticket still open (stage outside `completed`/`cancelled`; no stage = open). The message cites the codes. |

- The refusal does not write anything from the PATCH.
- **Changed**: completing no longer fills `finished_at` with "now" (it would make the lock always pass).
  `started_at` is still filled when entering Em Andamento (In Progress), if empty.

### Features

The service desk's "system menu" = Plane modules. New column `technical_visits.module_ids` (JSONB).
Each module must belong to the workspace and to one of the visit's `project_ids` (400 on `module_ids`). The
detail response carries `projects` and `modules` with names.

### List

- Filters: `technician_id`, `entity_id`, `date_from`/`date_to` (a pure date = start/end of day in the
  office time zone), `status`, `overdue=true`. Pagination via the `limit:page:0` cursor
  (`per_page` also works). A status that is not a number is ignored (before, it became a 500).
- `is_overdue`: scheduled date on a day before today and visit not closed (the service desk's rule,
  `visita_dataprogramada < CURDATE()`).

### Report attachment

- `POST /:visit_id/attachments/` (multipart, field `file`, up to 25 MB), `GET .../:id/` (download
  with `Content-Disposition`, records `download` in the LGPD audit), `DELETE .../:id/`.
- Saved in `file_assets` in the SAME format as the importer (`migrate-sac-files.ts`): `entityId` =
  visit, `attributes.category = "visita"`, storage key in `asset`. The files migrated from the
  service desk show up on the screen with nothing else needed.
- **Aguardando Assinatura**: attaching completes the visit. If the lock refuses (e.g. open ticket),
  the file is NOT saved.

### Printing

- "Report": trip report with technicians, systems, features, contacts, reasons,
  summary, conclusion, linked tickets and signature lines (technician and department head).
- "Attendance list": one sheet per visit system (or a single sheet without a system), with that system's
  features, a training declaration and lines for name, position and
  signature, already filled with the visit's responsible people.
- Both documents are mounted; the unchosen one carries `skip` (`data-print-skip` in
  `styles/print.css`). Switching which one is mounted on click would race with the print dialog.

## 3. Tests

- `apps/api-ts/tests/unit/visita-regras.test.ts`: number, lock, access, overdue, filters.
- `apps/api-ts/tests/unit/catalogo-de-acoes.test.ts`: who gets `visit.manage.all`.
- `apps/api-ts/tests/contract/visitas-tecnicas.test.ts`: 29 cases through the real API (technicians,
  N-YYYY including concurrency, city, from the ticket, links, lock, permissions with
  per-person grants, modules, attachments, list).
- `apps/web/core/components/technical-visits/visit-rules.test.ts` (`bun test core/components/technical-visits`).

## 4. Out of scope / open items

- Visit follow-up (after-service): W12.
- Aggregated visit reports (`/report/`): W14. The route was not touched.
- `migrate-sac.ts`: no change needed. The counter starts from the highest imported number and
  `module_ids` defaults to `[]`. The service desk's "subject" (`visita_assuntos_id`) is not mapped to
  a module: there is no subject × module correspondence in Plane.
- The list is not scoped by technician (in the service desk, the technician only saw their own). Kept: the project's
  visibility rule is "whoever takes part sees everything". For "my visits" use the Technician filter.
- The 2nd technician does not edit the report. If the team wants it, swap `isVisitOwner` in `visit-access.ts`.
- Reopening a closed visit: only whoever manages, via the `status` PATCH; the screen has no button.
- Swagger: the routes appear in the Elysia-generated `/api/v1/schema`, with no description of their own (like
  the module's others).
