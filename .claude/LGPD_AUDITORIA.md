# Audit trail (LGPD)

The LGPD (Brazilian data protection law) treats **access** to personal data as processing. That is why the trail records
both writes and reads: who accessed what, when and from where.

## Where it lives

- Table `audit_logs` (model `AuditLog` in `apps/api-ts/prisma/schema.prisma`).
- Service: `apps/api-ts/src/utils/audit.ts` — `recordAudit`, `recordView`,
  `auditDiff`, `clientIp`, `serializeAuditLog`, plus the closed vocabulary
  `AUDIT_ACTIONS` / `AUDIT_ENTITIES`.
- Routes: `apps/api-ts/src/modules/audit/index.ts`.
- Cited record (readable label + route): `apps/api-ts/src/modules/audit/registro.ts`.
- Chat: `apps/chat-backend/src/audit.ts` writes to the SAME table via direct SQL
  (the chat's Prisma schema does not know the `AuditLog` model, and duplicating it would make
  the two definitions diverge).

## Implementation principles

1. **Never break the user's operation.** `recordAudit` swallows its own
   errors and is not `await`ed on the request path.
2. **Never store the sensitive data itself.** We keep identifiers, the field diff
   (`{field: {from, to}}`) and short metadata — values are truncated at
   500 characters. The source remains the original record.
3. **Actor always from the token.** On the endpoint the browser uses to record
   print/export, `actor_id`/`actor_email` come from the authenticated user;
   whatever the client sends in the body is ignored.
4. **Real IP behind the proxy**: first address in `x-forwarded-for`, with
   `x-real-ip` as a fallback.

## What is already recorded

| Action | Where |
|---|---|
| Opened ticket (`create`) | `POST .../issues/` |
| Viewed ticket (`view`) | `GET .../issues/:id/` |
| Changed / changed state (`update`, `state_change`) | `PATCH .../issues/:id/` |
| **Closed** ticket (`close`) | `PATCH` with a completed/cancelled group state |
| Deleted ticket (`delete`) | `DELETE .../issues/:id/` |
| Interacted (`comment`, `update`, `delete`) | ticket comments |
| Opened/triaged/deleted request | `.../inbox-issues/` (create, view, update, delete) |
| Downloaded attachment (`download`) | the three download routes in `modules/asset` |
| Changed permission (`permission_change`) | `POST .../projects/:id/members/` |
| Signed in / login failure / signed out | `/auth/sign-in/`, `/auth/sign-out/` |
| Printed / exported screen (`print`, `export`) | `POST .../audit-logs/` called by the front end |
| | The record comes from `<PrintButton>` itself (`auditEntity` + `auditEntityId`), so that no screen forgets it |
| Exported the trail itself (`export`) | `GET .../audit-logs/export/` |
| Service: took over, viewed transcript, closed | `apps/chat-backend` |

## Querying

| Route | Who can |
|---|---|
| `GET /workspaces/:slug/audit-logs/` | workspace administrator |
| `GET /workspaces/:slug/audit-logs/me/` | any member — **data subject's right of access** (art. 18) |
| `GET /workspaces/:slug/audit-logs/export/` | administrator; returns CSV |
| `POST /workspaces/:slug/audit-logs/` | any member; only `print`/`export`/`download`/`view` |

Accepted filters: `entity`, `entity_id`, `actor_id`, `action` (accepts a comma-separated
list), `date_from`, `date_to`, `cursor`.

## The record cited by each row

The trail stores only `entity` + `entity_id`. On screen this showed up as "Ticket b9cc59d1" and
nobody knew WHICH ticket the person had viewed or changed. Every row of the listing
(and of `/me/`) now carries:

```json
"registro": { "tipo": "issue", "id": "<uuid>", "rotulo": "Ticket QLT-12 (34-2026) Error in IPTU", "caminho": "/<slug>/projects/<id>/issues/<id>" }
```

- `rotulo` is what the person reads; `caminho` is the route in the web app, or `null` when the type
  has no screen of its own (attachment) or the record was deleted.
- A deleted record (or one with `deleted_at` set) gets the suffix **"(removed)"** and loses its
  link; the name comes from `metadata`/`changes` when it was stored there.
- Resolution is **batched**: one query per TYPE per page, never one per row.
- The export CSV gained a `registro` column with that same label.

Each type is an entry in the strategy map in `modules/audit/registro.ts`
(`titulo`, `load`, `describe`, `caminho`); a new type goes in there, without touching the rest.

| Type | Label | Opens at |
|---|---|---|
| `issue` | `QLT-12 (34-2026)` + title | `/<slug>/projects/<projectId>/issues/<id>` |
| `intake` | title + entity | the system's triage, with `currentTab` and `inboxIssueId` |
| `comment` | "on QLT-12" + ticket title | the commented ticket |
| `attachment` | file name | no screen (`null`) |
| `project` | name + identifier | `/<slug>/projects/<id>/issues` |
| `workspace` | name | `/<slug>/settings` |
| `member`, `user`, `chat_attendant` | name + e-mail | workspace members (agent: `/<slug>/chat`) |
| `entity` | name | `/<slug>/settings/entities` |
| `entity_contact`, `entity_contact_type` | name (+ entity) | `/<slug>/contatos` |
| `technical_visit` | number + entity | `/<slug>/visits/<id>` |
| `page` | name | the system's page or `/<slug>/wiki/<id>` |
| `cycle`, `module` | name | the system's cycle/module |
| `curriculo` | candidate + position | `/<slug>/curriculos` |
| `ouvidoria` | type of submission + sender | `/<slug>/ouvidoria` |
| `panel_key` | name + end of the key | `/<slug>/settings/paineis-tv` |
| `chat_session` | protocol (from `metadata`) | `/<slug>/chat-view/<protocolo>` |
| `chat_disparo` | bulk messaging title | `/<slug>/chat/disparo` |
| `report` | report name | `/<slug>/reports` |
| `audit_log` | "Audit trail" | `/<slug>/settings/auditoria` |
| unknown | type + start of the id | no screen (`null`) |

On screen, the **Record** column becomes a link that opens in another tab (the administrator does not lose
the trail's filters) and the `title` shows the full id. Front end:
`apps/web/core/components/audit/registro.ts`.

**Screen:** Workspace settings → **Audit (LGPD)**
(`/settings/auditoria`), with filters, pagination and CSV export.
Front end: `apps/web/core/services/audit.service.ts` + `core/hooks/use-audit-logs.ts`.

## Tests

- `apps/api-ts/tests/unit/audit.test.ts` (14) — pure functions: IP behind a proxy,
  diff, truncation, serialization, vocabulary.
- `apps/api-ts/tests/unit/audit-registro.test.ts` (24) — label and route per record
  type, removed record, long title, unknown type.
- `apps/api-ts/tests/contract/audit.test.ts` (25) — the ticket's full cycle
  becomes records; the record resolved on each row; access rules; filters; CSV;
  isolation between workspaces.
- `apps/web/core/components/audit/registro.test.ts` (5) — column safety net
  when the response does not carry `registro`.
- `apps/chat-backend/tests/audit.e2e.test.ts` (4) — take over/view transcript/close
  service, and no orphan record when the workspace does not exist.

## Known pending items

- **Retention**: there is no automatic purge. Define a retention period and an
  anonymization/removal routine (the LGPD requires that data not be kept beyond what is
  necessary).
- **Volume**: `view` on a ticket generates one row per open. There is an index
  `(workspace_id, created_at)` and `(entity, entity_id)`; if volume grows,
  consider partitioning by date.
- The old read endpoint that existed in `modules/premium` was removed in
  favor of the dedicated module (it returned 200 with `{detail}` instead of 403).
