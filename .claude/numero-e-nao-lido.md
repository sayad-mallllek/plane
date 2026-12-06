# Yearly ticket number (N-YYYY) and unread mark

## 1. Yearly number "12-2026"

Each ticket has a sequential number per year, as in the legacy service desk
(`criaChamado.php`: `N-AAAA`, restarts at 1 at the turn of the year). It lives alongside
`PROJ-123`, which stays the same.

### Where it is generated: in the database, by a trigger

Migration `apps/api-ts/prisma/migrations/20260922120000_numero_anual_e_nao_lido`.

- Columns `issues.ticket_sequence` and `issues.ticket_year` (Prisma: `ticketSequence`,
  `ticketYear`) and index `(workspace_id, ticket_year, ticket_sequence)`.
- Table `issue_ticket_counters (workspace_id, year, last_number)`.
- `BEFORE INSERT` trigger `issues_assign_ticket_number` fills in the number on EVERY
  insert into `issues`, whatever the path: direct creation, request
  (inbox-issues and premium intakes), portal, draft, service desk import and tests.
  **There is no helper to call**, unlike `nextSequenceId`: this was on purpose,
  because `sequence_id` already showed what happens when a path forgets
  (memory sequence-id-default-zero).
- Concurrency: `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` on the counter row.
  The row stays locked until the end of the transaction, so two simultaneous openings never
  get the same number (test with 25 parallel creations).
- The `MAX(ticket_sequence)` of `issues` enters the calculation as a floor: if the counter goes missing
  (partial restore), counting continues from where the tickets are.

### Rules (decisions)

- **Counter per workspace**, not global as in the legacy. The legacy only had
  one workspace; here a second workspace would start at the first one's number.
- **Year of opening in Brasília time** (`America/Sao_Paulo`). `created_at` is
  stored in UTC: a ticket from 10 pm on 12/31 still belongs to the year that is ending.
- **A migrated ticket** with `legacy_ticket_number` in the `N-AAAA` format keeps that
  number, and that year's counter rises up to it (new counting continues after it).
  A legacy number outside the pattern (e.g. `458325`) is not reused: the ticket gets a
  new number from its year of opening.
- **No unique index** on `(workspace_id, ticket_year, ticket_sequence)`.
  `criaChamado.php` did a SELECT and then an INSERT, with no lock, so the legacy may have
  repeated numbers; a unique index would break the migration. New numbers are
  unique thanks to the counter.
- A draft (`is_draft`) and a deleted ticket also consume a number. Numbers are not
  reused.

### Backfill (idempotent)

- SQL function `backfill_issue_ticket_numbers()`: first the migrated tickets with legacy
  `N-AAAA` (they take their positions), then the rest in `created_at` order.
  It only touches tickets with `ticket_sequence IS NULL`; the second run returns 0.
- The migration runs the backfill once. To run it again:
  `DATABASE_URL=... bun run scripts/backfill-ticket-number.ts`.
- **The service desk importer (`scripts/migrate-sac.ts`) did not need to change**: it already writes
  `legacyTicketNumber` and the trigger does the rest. That is why there is no
  `.claude/patches/w03-migrate-sac.patch`.

### Reading and search

- `@utils/numero-do-chamado`: `formatNumeroDoChamado` (Prisma -> "12-2026"),
  `parseNumeroDoChamado` ("12-2026", "12/2026", "12 2026", "12.2026", "#12-2026",
  "122026"), `backfillNumerosDosChamados`.
- `serializeIssue` returns `ticket_number`. The hand-built lists in
  `modules/project` (inbox-issues) do too.
- Search: `findChamados` (`@utils/search`, single source for `/search/` of ⌘K and
  `/global-search/` of Ctrl+G) gained a branch through the index
  `(workspace_id, ticket_year, ticket_sequence)` and weight 200 in the ranking. Both
  routes return `ticket_number`. In ⌘K the cmdk `value` includes the number, so the
  browser filter does not hide the result (see memory busca-e-live).

### Screen

- `@plane/utils` `getNumerosDoChamado`: the yearly number and, only when it is a DIFFERENT number,
  the legacy one (a migrated ticket would otherwise show the same number twice).
- Component `apps/web/core/components/issues/numeros-do-chamado.tsx` replaces the legacy
  badges that were copied into list, board, spreadsheet, ⌘K and Ctrl+G, and
  appears next to `PROJ-123` in the detail and the peek view (`IssueTypeSwitcher`).
- Printing: a "Number" column in the tickets table and "Number"/"Old number" in the
  header of the ticket document.

## 2. Unread mark

The ticket stays in bold for the ASSIGNEE until they open the detail after
the last relevant change made by SOMEONE ELSE.

- Table `issue_unreads (issue_id, user_id)`: the row exists while it is unread.
  Cascades when the ticket is deleted.
- `@utils/chamado-nao-lido`:
  - `markChamadoNaoLido({issueId, actorId})`: creates the mark for every current
    assignee except the actor, and deletes it for whoever stopped being an assignee.
  - `markChamadoLido`, `whereNaoLidoPor`, `withNaoLido` (one query per page).
- Relevant change = a new comment (`POST .../comments/`), a change of stage or
  of assignees (`PATCH .../issues/:id`), and the assignment at creation
  (`POST .../issues/` and `POST .../inbox-issues/`). Title, due date, priority and the rest
  do not mark.
- Opening the detail: `POST /workspaces/:slug/projects/:project_id/issues/:issue_id/read/`
  (204). It is an explicit call from the screen (`markAsRead` in the detail store, inside
  `fetchIssue` and `fetchIssueWithIdentifier`: page, peek view, `/browse/` and edit
  modal) and NOT an effect of the GET, because the GET also reloads tickets that nobody
  opened.
- `is_unread` comes out in `serializeIssue`, filled in only on the routes that know who is asking:
  project list (flat and grouped), detail and workspace lists
  (`/workspaces/:slug/issues/` and `/issues-detail/`). On the others it comes out `false`.
- Filter: `?unread=true` on those same lists. On screen it is the option
  "Unread only" in the Display menu (extra options), in the project's list, board and
  spreadsheet views and in My tickets.
- It does not reuse `notifications`: the bell is only written for a stage change, and
  marking a notification as read when opening the ticket would change the bell's behavior.
- Tickets that already existed before the migration start as read (no mark): lighting up
  50 thousand tickets at once would make the mark useless.
- Limitation: a new comment does not publish a ticket event over SSE, so the bold
  shows up on the next reload of the list, not instantly.

## Out of scope (user decision)

Priority, labels, modules and version did not change: "stalled client" is already the urgent
priority, "system menu" is the modules, "fix type" is the labels and the version
goes in the ticket text.
