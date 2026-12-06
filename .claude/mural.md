# Message board (homepage)

Date: 2026-09-22 · Worker W13. Replaces the legacy intranet's `intra_mural*.php`
(`envia_msg_mural.php`, `atualizaMural.php`, table `mural_lido`). User decision: the message board
lives on each person's HOME, and only people with permission can publish.

## 1. Who can do what

- **Action `mural.publish`** ("Publish notes on the message board"), scope `workspace`, group
  Workspace. Default: **Manager and admin**. Others get it as a per-person exception (Roles screen).
- With the action: publish, edit, deactivate/reactivate, see inactive notes in the history and see who read.
- Without the action: every active workspace member READS (including Viewer).
- Checked on the server with `requireWorkspaceAction` (writes and `/readers/`) and
  `hasWorkspaceAction` (decides whether inactive notes exist for the asker). On the front end, the buttons
  disappear via `useMyWorkspaceActions(slug).can("mural.publish")`.

## 2. Model (migration `20260922140000_mural_de_recados`)

- `mural_recados` (`MuralRecado`): title (up to 200), `description_html` + `description_stripped`,
  `author_id`, `published_at`, `expires_at` (validity), `is_pinned`, `is_required`
  (mandatory reading), `is_active`, `attachment_id` (a workspace `file_assets`).
  FK only to `workspaces` (cascade). Author and attachment have NO FK on purpose: the note survives
  a deactivated account and a deleted attachment (same pattern as `issue_unreads`, and it avoids
  touching the `User` model, which every worker edits).
- `mural_leituras` (`MuralLeitura`): `(recado_id, user_id)` + `read_at`. Exists = read. The first
  read is the one that counts (reopening does not change the date).

## 3. API (`apps/api-ts/src/modules/mural`)

Layers: `index.ts` (thin routes) → `mural.service.ts` (rules, injected dependencies) →
`mural.dao.ts` (Prisma). Pure rules in `mural.rules.ts`, typed errors in `mural.errors.ts`,
snake_case contract in `mural.serialize.ts`.

| Route (`/api/v1/workspaces/:slug/mural`) | Who | What it does |
| --- | --- | --- |
| `GET /` | member | Paginated history (`per_page`, `cursor`), `desde`/`ate` (plain date = whole day in the office time zone), `inactive=true` only applies to whoever publishes |
| `GET /home/` | member | Current: ALL unread, ALL pinned and the 3 newest ordinary read ones. Order: unread, pinned, newest |
| `GET /pending-required/` | member | Current mandatory notes not yet read, oldest to newest |
| `GET /:id/` | member | One note (inactive = 404 for whoever does not publish). Does not record a read |
| `POST /` | `mural.publish` | Creates (201). Field error returns 400 with `errors: [{path, message}]` |
| `PATCH /:id/` | `mural.publish` | Edits any field, including `is_active` (deactivate/reactivate) |
| `POST /:id/read/` | member | Records the read (204, idempotent) |
| `GET /:id/readers/` | `mural.publish` | `{read: [person + read_at], unread: [person]}` over the active members (no bot) |

- Current = active and not past its validity. Expired notes leave the home and the alert, but stay
  in the history with `is_expired: true`.
- Validity as a plain date (`2026-09-30`) lasts until the END of the day (`vencimentoRecebido` from
  `@utils/prazo`). A validity in the past is refused.
- Attachment: the front end uploads the file through the workspace assets route (`/assets/v2/workspaces/:slug/`) and
  sends the `attachment_id`; the API only accepts a file from the SAME workspace. Download uses the existing
  assets route (which already audits access).
- Rich text: HTML from the project's editor. A note with only an image is accepted.

## 4. Real time and the bell

- Creating and editing publish `{entity: "mural", action}` over SSE (`@utils/realtime`). The front end
  (`useMuralRealtime` in `core/hooks/use-mural.ts`) revalidates every `MURAL_*` SWR key.
- Creating writes one notification per active member (except the author) with `entity: "mural"`,
  `entity_id` = the note id, `triggered: "mural"`, and lights up everyone's bell
  (`notifyMuralPublished` in `@utils/notifications`). Editing does NOT notify again.
- The bell card is chosen by the entity (`ITEM_POR_ENTIDADE` in
  `notification-card/item.tsx`): `mural` → `NotificationMuralItem`, which opens
  `/:slug/mural/?recado=<id>`.

## 5. Screen (`apps/web`)

- `core/components/mural/`: `home-section` (section at the top of the home), `recado-card`,
  `recado-modal` (opening records the read; a mandatory note only with "Confirm reading"),
  `recado-form-modal` (rich editor, validity, attachment, pinned, mandatory; errors go back to the
  field), `leitores`, `aviso-obrigatorio`, `modais` (shared state) and `helpers` (pure,
  tested in `helpers.test.ts`).
- Page `/:slug/mural` (`app/(all)/[workspaceSlug]/(projects)/mural/page.tsx`): history,
  From/To filter, "Show inactive" for whoever publishes, pagination.
- Sidebar: item `mural` in `WORKSPACE_SIDEBAR_DYNAMIC_NAVIGATION_ITEMS` (`@plane/constants`),
  label `sidebar.mural` (`@plane/i18n`), icon `Megaphone`. Rebuild the dist of both packages.
- Entry alert: `MuralAvisoObrigatorio` mounted in `workspace-wrapper.tsx`, applies on any
  workspace screen. It does not close without confirmation.

## 5.1 Form: state and editor are born together (W17 fix, 2026-09-23)

`MuralRecadoFormModal` is only the frame; the body (`RecadoForm`) is mounted when the modal opens and
keeps its own state, seeded on mount by `toRecadoForm(recado)`.

Seeding by an effect AFTER mounting broke publishing: the rich editor did not remount (same
`key`) and kept the text from the previous opening, while the state was already empty. The POST
went with `description_html` `<p></p>` and the API refused "Write the note." with the text on screen. On
edit the effect arrived late in the same way and the editor opened blank.

Rule: the editor mounts with `editorInicial(form)`, the SAME state that becomes the payload. A field error
shows in red (`text-danger-primary`; `text-danger-text` does not exist in the theme) and the editor box
gets a red border.

## 6. Decisions (conservative) and limits

- `published_at` is the moment of creation, recorded by the server. There is no scheduling (the legacy
  let you type a date and time; nothing here depended on it).
- Editing a note does not reset the reads.
- A mandatory note counts as read only through explicit confirmation (in the alert or the note's
  button). The others count on opening.
- There is no deletion: deactivating is the legacy's "delete" (`atualizaMural.php`).
- An image pasted into the text uploads as `PAGE_DESCRIPTION` and the attachment as `WORKSPACE_LOGO`
  (`EFileAssetType` is an enum inherited from Plane, with no message board value). It only affects the
  `entity_type` recorded in `file_assets.attributes`.
- It does not migrate the notes from the legacy MySQL (out of the requested scope).
