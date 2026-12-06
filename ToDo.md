# Plane — Feature Backlog

> Updated: 2026-05-31 (granular permissions + entity visibility + states)
> Priority order set by the team. Items 1–4 are part of the first build cycle.

---

## ✅ Done

- **Global sidebar**: "All items" and "Global intake" entries always visible; LayersIcon/Intake icons; pt-BR + en translations.
- **`/global-intake/` route**: project selector + the selected project's InboxIssueRoot.
- **Entity selector in the Create Intake modal**: EntityDropdown plugged into the properties; `entity_id` sent to the backend on creation.
- **Bug: typeId crash on accept** — `type_id` field ignored in PATCH `/issues/:id` (it does not exist in the current Prisma client).
- **Bug: Decline/Duplicate disappeared from the list** — PATCH `/inbox-issues/:id` now only moves to the default state on accept (status=1); decline/duplicate stay in the triage state. Status persisted in `IntakeIssue`.
- **Bug: status lost between sessions** — POST creates an `IntakeIssue` record; LIST and GET read the status from `IntakeIssue` instead of deriving it from the state.
- **Bug: intake description never finished loading** — `fetchInboxIssueById` now always clears the loader via `runInAction` in the else branch and in the catch.
- **Bug: global-intake auto-selected the first project** — auto-select removed; all projects appear in the selector; a project is only activated when `?projectId` is in the URL.
- **Granular permissions (item 6)** — `EProjectAction` enum with 35 individual actions in `project-permissions.ts`; `ROLE_PERMISSIONS` maps each role to its exact set of actions; `useProjectRolePermissions` exposes all the checks; backend `stateTransitionAllowed` updated to reflect the same matrix.
- **Entity visible by default** — `getComputedDisplayProperties` includes `entity: true` for kanban, list and calendar; calendar now shows a Building2 badge just like kanban.
- **Default work structure (item 5)** — `DEFAULT_STATES` includes `Avaliando` (Evaluating; unstarted, purple) and `Em Teste` (In Testing; started, pink).
- **State backfill (item 10)** — `POST /workspaces/:slug/projects/backfill-states/` creates `Avaliando` + `Em Teste` in existing projects.
- **Role import by department (item 4)** — `migrate-sac.ts` uses `projectRoleForSetor()` to map service desk department → Plane role; stores it in `userProjectRoleMap` and uses it when creating `ProjectMember`.
- **Entities: edit (item 9)** — edit modal confirmed working (Pencil icon in the entities table → `setModal({open: true, entity})`).
- **Entity: null entity_type (item 11)** — fallback `?? 2` (Others) already implemented in migrate-sac.

---

## 🔁 In progress / Next cycle

### 1. Inactive members in the selectors *(done)*
- Backend: `GET /projects/:id/members/` cross-references `WorkspaceMember.isActive` — excludes suspended users.
- Frontend store: `getWorkspaceMemberIds` filters `is_active !== false`.

### 2. Intake persistence *(done)*
- Created the helper `findTriageState(projectId)`, which looks up `isTriage: true` and falls back to `group = "triage"` (automatic backfill).
- Fixes existing projects that had a triage state without the `isTriage = true` flag.

### 3. i18n: pt-BR as the default *(done)*
- `FALLBACK_LANGUAGE = "pt-BR"` — new users start in Portuguese.
- `fallbackLng: ["pt-BR", "en"]` — keys missing in pt-BR fall back to en without breaking the UI.
- New keys added: `sidebar.all_work_items`, `sidebar.global_intake`.

### 4. Import: roles by department *(done)*
- `projectRoleForSetor(setor)` maps the service desk department text to a Plane role (MANAGER=18, IT=12, QUALITY=8, SUPPORT=6, others=10).
- `userProjectRoleMap` stores the role per userId; used when creating `ProjectMember` for new projects.

---

## 📋 Backlog

### 5. Default work structure in new projects *(done)*
Default states created when a new project is created:
- `Backlog` (backlog) — default
- `Avaliando` (unstarted, #a855f7)
- `A Fazer` (unstarted)
- `Em Andamento` (started)
- `Em Teste` (started, #ec4899)
- `Concluído` (completed)
- `Cancelado` (cancelled)
- `Triagem` (triage, isTriage: true)

(State names are the stored Portuguese values: Evaluating, To Do, In Progress, In Testing, Completed, Cancelled, Triage.)

Backfill: `POST /workspaces/:slug/projects/backfill-states/` — adds `Avaliando` and `Em Teste` to existing projects.

### 6. Granular permissions *(done — full rewrite)*
35 individual actions in `EProjectAction` (viewing, work-item mutations, state transitions per step, comments, attachments, intake, project admin).

**Permissions per role:**

| Action | SUPPORT | QUALITY | IT | MEMBER | MANAGER | ADMIN |
|---|---|---|---|---|---|---|
| View WI | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Create WI | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Edit own | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Edit any | | ✓ | ✓ | ✓ | ✓ | ✓ |
| Delete WI | | | | ✓ (own) | ✓ (all) | ✓ |
| Triagem → Avaliando | | ✓ | | ✓ | ✓ | ✓ |
| Avaliando → A Fazer | | ✓ | | ✓ | ✓ | ✓ |
| A Fazer → Em Andamento | | | ✓ | ✓ | ✓ | ✓ |
| Em Andamento → Em Teste | | | ✓ | ✓ | ✓ | ✓ |
| Em Teste → Concluído | | | ✓ | ✓ | ✓ | ✓ |
| Em Teste → Em And. (return) | | ✓ | | ✓ | ✓ | ✓ |
| Any → Cancelado | | ✓ | ✓ | ✓ | ✓ | ✓ |
| Unrestricted move | | | | | ✓ | ✓ |
| Read comments | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Write comments | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Delete others' comments | | | | | ✓ | ✓ |
| Review intake | | ✓ | | ✓ | ✓ | ✓ |
| Manage members | | | | | ✓ | ✓ |
| Manage states | | | | | | ✓ |
| Project settings | | | | | | ✓ |

### 7. AI: text improvement *(done)*
- Backend: `POST /workspaces/:slug/ai-assistant/improve-text/` with a pt-BR prompt to improve spelling/clarity.
- Ollama provider supported without an API key.
- Frontend: `AiImproveButton` in `apps/web/core/components/editor/ai-improve-button.tsx` — injected into `DescriptionInput` and `CommentCreate`.
- `AIService.improveText()` added to `ai.service.ts`.

### 8. Comment editing: history *(done)*
- Backend: `IssueCommentVersion` added to the Prisma schema; PATCH saves a snapshot before overwriting.
- Endpoint `GET /:issue_id/comments/:comment_id/versions/` returns the history.
- Frontend: "(edited)" replaced by a clickable button → `CommentHistoryModal` shows previous versions.

### 9. Entities: edit *(done)*
- Edit modal confirmed working with the Pencil icon on the `/settings/entities/` page.

### 10. "Avaliando" state in the flow *(done — see item 5)*
- State created in new projects and via the backfill endpoint.
- The frontend loads states dynamically — no further change needed.

### 11. Entities: null entity_type on import *(done)*
- Fallback `?? 2` (Others) already implemented in migrate-sac.

### 12. Technical Visits screen *(done — base implemented)*
- The `TechnicalVisit` model already existed in the Prisma schema.
- Backend: `technicalVisitModule` module in `apps/api-ts/src/modules/technical-visit/index.ts`.
  - Full CRUD, issue linking, automatic status transitions.
- Frontend: `/visits/` page with listing, status filters, creation and quick transitions.
- Sidebar: "Technical Visits" item with a Wrench icon.
- pt-BR + en translations added.
- **Pending:** rich text report, digital signature, PDF.

### 14. Urgent tickets — Banner + Notifications + Home *(done)*
- **Backend:** `GET /workspaces/:slug/urgent-issues/` returns issues with `priority=urgent` that are not completed/cancelled.
- **Banner:** `CriticalIssuesBanner` appears at the top of every workspace page; 60s polling; shows the current state; dismissible per session.
- **Home widget:** `CriticalIssuesWidget` shows the full list of urgent items with state + due date on the home page.
- **Desktop notifications:** `useDesktopNotifications` hook asks for permission, watches unread notifications (30s) and fires a recurring 1h alarm for urgent items with no state change.

### 15. Legacy ticket number in ALL views *(done)*
- `legacy_ticket_number` field added to `TBaseIssue` (packages/types).
- Amber badge `#1234-2026` visible in: **kanban**, **list**, **calendar**, **spreadsheet**.
- The index already existed in `schema.prisma` (line 401).

### 16. Typo-tolerant Full-Text Global Search *(done)*
- **Backend:** `GET /workspaces/:slug/global-search/?q=term` — fuzzy search over: titles, descriptions, comments, `legacy_ticket_number`, project names. Returns `issues` and `intakes` separately.
- Algorithm: tokenization + removal of 1 char + transposition of adjacent chars → ~5 variations per term.
- Results ranked by score (legacy number > title > description).
- **Frontend:** `GlobalSearchModal` with `Ctrl+G`; shows an amber badge for the legacy number, current state, project; ↑↓↵ navigation; tells work items from intakes and navigates to the right place.
- `/search/` search (PowerK, `Ctrl+K`) kept with a backward-compatible format.

### 17. Widget System for Developers *(done)*
- **Backend:** `POST /workspaces/:slug/widget-data/` — accepts a Prisma select object + table + where + orderBy. Automatically scoped to the workspace; sensitive fields blocked; 11 whitelisted tables.
- **Guide:** `docs/widget-development-guide.md` with examples, design system, checklist and the full API.

### 13. Home: Useful widgets *(done — phase 1)*
- Three static widgets added to the top of the home:
  - **Open Intakes**: lists the latest PENDING intakes from all projects.
  - **My Work Items**: issues assigned to the user in an open state.
  - **Upcoming Due Dates**: issues with `target_date` in the next 7 days.
- Components in `apps/web/core/components/home/widgets/{open-intakes,my-work-items,upcoming-dates}.tsx`.
- **Pending:** scheduled-visits widget, integration with the enable/disable system.

---

## 🚧 New Features

### 12. Technical Visits screen
**Flow:**
1. Scheduling: entity + owner + date/time.
2. Status: `Scheduled → In Progress (left for the visit) → Report in progress → Awaiting signature → Completed`.
3. Report: rich text editor (same as work items).
4. "Send for digital signature" button:
   - Generates the report PDF.
   - Validates the phone number (area code + 9th digit, e.g. `(67) 99999-9999`).
   - Starts the signature process (future integration via webhook).
5. Return webhook marks the visit as `Completed`.
6. Home: "My scheduled visits" appears for whoever has a visit.

**Required data models:**
- `TechnicalVisit`: id, entityId, responsibleId, scheduledAt, status, reportHtml, reportPdf, signaturePhone, signatureRequestId, completedAt.
- Backend: Elysia module + Prisma migration.

### 13. Home: Useful widgets
**Planned widgets:**
- **Intakes in progress**: latest movements of the open intakes.
- **My scheduled visits**: visits of the signed-in user.
- **My work items**: all WIs the user is responsible for, across all projects.
- **Important dates**: work items with an upcoming `target_date` (next 7 days).
- **Work items with a due date expiring**: WIs with `target_date` <= today.
- **Recent notifications**: inbox activity shown as a feed.

**Infra:**
- Each widget is an isolated component with `workspaceSlug` + `userId` props.
- Support for enabling/disabling per widget (partially in the UI already, with "widgets turn on").
- In the future: a "widget store" for devs to create and publish new widgets.

---

## 📐 Architecture / Rules

- Backend: **TypeScript only** (`apps/api-ts/`). Django is reference only.
- Prisma schema in `apps/api-ts/prisma/schema.prisma`.
- Frontend: Next.js + MobX + React Router in `apps/web/`.
- Translations: `packages/i18n/src/locales/` — always update `en/` and `pt-BR/`.
- Frontend build: `pnpm build` at the root or `turbo build --filter=@plane/web`.
