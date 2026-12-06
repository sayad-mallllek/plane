# Workspace wiki

Date: 2026-09-22 · Worker W11. Replaces the paid-plan "Wiki" teaser (removed from
`apps/web/core/constants/plans.tsx`) and the legacy intranet's "virtual disk".

## 1. The model

**Wiki page = `pages` with no rows in `project_pages`.** There is no new table or
migration: the hierarchy already existed (`pages.parent_id`, `pages.sort_order`), as did labels and
versions.

```
/workspaces/:slug/pages/...             ← the WIKI (same handlers as system pages)
/workspaces/:slug/projects/:id/pages/...← SYSTEM pages
/workspaces/:slug/wiki/pages/           ← wiki tree as a flat list (parent_id, sort_order)
/workspaces/:slug/wiki/search/?search=  ← wiki search (title + text)
```

`apps/api-ts/src/modules/page/index.ts` picks the scope by **strategy** (`ESCOPO_DO_SISTEMA`
/ `ESCOPO_DA_WIKI`, in `resolveScope`), by the presence of `project_id` in the URL:

| | system | wiki |
| --- | --- | --- |
| who can | take part in the system | `wiki.view` (read) / `wiki.edit` (write) |
| what they see | pages linked to the system | pages without a system, public or the person's own |
| new page link | the URL's system | none |

Consequences that apply to BOTH scopes (fixed along the way):

- `loadPageOrFail` receives the scope filter: a page from another system does not open via this one's URL, and
  a system page does not open via the workspace tree (before, any member read/edited any
  workspace page via `/workspaces/:slug/pages/:id/`).
- The link comes only from the URL: `project_ids` in the POST body is ignored (before, it linked the page to
  any system, without checking participation).

## 2. Permissions

New catalog actions (`apps/api-ts/src/utils/permissions.ts`, group "Wiki", scope `workspace`):

- `wiki.view` "Read the wiki": all system roles (`TODOS`).
- `wiki.edit` "Write and organize wiki pages": `ESCREVEM` (Quality, IT, Member, Manager).
  Service and Viewer only read; the per-person exception grants.

Locking, archiving, deleting and changing access remain "owner or `page.manage.all`" (`canManage`).
Moving in the tree and reordering only require `wiki.edit` (organization is collective; it is reversible).

On the web, `useWikiAcoes` (in `core/components/wiki/use-wiki.ts`) reads `/roles/me/` and takes the actions to
`WorkspacePageStore` (`setMinhasAcoes`); `WorkspacePage` decides what to show. The "Wiki" item in the
sidebar uses the new `action` field of `IWorkspaceSidebarNavigationItem`: `SidebarItemBase` hides the
item without the action.

## 3. Tree

Server rules in `apps/api-ts/src/utils/arvore-de-paginas.ts`:

- the parent must exist **in the same scope**; the page itself or a descendant as parent is 400
  (a cycle would take the whole subtree off the screen);
- a new page goes after its siblings (`getNextSortOrder`, step 10,000);
- archiving/restoring carries the subtree (like Django); restoring the child of a still-archived
  parent detaches it from the parent;
- deleting detaches the children to the root.

Screen rules in `packages/utils/src/wiki.ts` (single source, tested in
`packages/utils/tests/wiki.test.ts`): `buildWikiTree` (missing parent or cycle goes up to the root),
`getSortOrderBetween` (up/down/move), `getWikiMoveTargets`, `getWikiPageAncestors`
(header breadcrumb) and `getPaginaPath` (address of any page: with a system it opens in the
system, without a system it opens at `/wiki/:id`). Palette, global search, recents and favorites use
`getPaginaPath`.

Moving/reordering on the web uses `movePageInTree`, which sends **only** `{parent_id, sort_order}`:
`BasePage.update` sends the whole page (inherited from Plane) and would change the rest.

## 4. Editor, versions and live

- The wiki page uses the same `PageRoot` (`app/(all)/[workspaceSlug]/(projects)/wiki/[pageId]`),
  with `EPageStoreType.WORKSPACE` (now an `as const` object) and `documentType: "workspace_page"`.
- `apps/live`: `WorkspacePageService` (base `/api/workspaces/:slug`) and a per-type map in
  `services/page/handler.ts`; the PDF export decides the type by the presence of the system.
- **Versions**: `live` saves the content via `/description/`, which before did not version anything. Now
  `savePageVersion` (`@utils/versoes-da-pagina`) stores the previous HTML per **editing session**
  (same window as the ticket body, `isMesmaSessao`), prunes at 20 and ignores equal or
  empty content. The page PATCH (title, move, reorder) does not create a version without changing the content.
  Restoring is still on the client (`PageRoot` swaps the content in the editor and `live` saves).

## 5. Attachment block

`packages/editor/src/core/extensions/attachment/`: node `attachmentComponent`
(`<attachment-component src name size mimetype>`), only in the **document editor** (pages and
wiki), can be turned off via `"attachment"` in `disabledExtensions`.

- Enters through the "/" menu ("Attachment", opens the picker once, only in the tab of whoever inserted it) or by dropping a
  file of an accepted type into the editor.
- Uploads via `fileHandler.upload` (the same as images): in the wiki it becomes a workspace asset, in a system
  a system asset. The card downloads via `getAssetDownloadSrc` (download route with LGPD audit).
- The node is in `DocumentEditorExtensionsWithoutProps`: without that, `live` would lose the attachment when
  converting HTML to Yjs (test `apps/live/tests/editor/attachment-roundtrip.test.ts`).
- Exported PDF: "Attachment: file name".

## 6. Search

`findPaginas` (`@utils/search`) is the single source: FTS `pt_unaccent` over title + text
(`idx_pages_fts`) and trigram/ILIKE on the title (`idx_pages_name_trgm`), only active and
visible pages. `findPaginasDaPessoa` scopes by what the person sees (`wiki.view` + systems they
take part in) and feeds `/search/` (palette, `page` field) and `/global-search/` (Ctrl+G modal, which
gained the "Pages" section). The Portuguese stemmer does not match plurals in "-ões" with "-ão"
("certidao" does not find "certidões"); it is a stemmer limit, the same as in ticket search.

`buscarChamados` became `findChamados` (English verb).

## 7. Legacy import

`apps/api-ts/scripts/import-wiki-legado.ts` (idempotent, `DRY_RUN`), HTML in
`@utils/wiki-legado` (tests in `tests/unit/wiki-legado.test.ts`):

- `DISCO_DIR` (default: the intranet's `arquivos_disco` folder) becomes the **Processos** (Processes) page, one
  title + attachment block per file; title from the MySQL `arquivos` registry when the name
  matches, otherwise from the file name.
- FAQ (`faq_categorias` > `faq_subcategorias` > `faq_questoes`): an "FAQ" page with one child per
  category that has a question. **In the dev MySQL the FAQ has 1 category "teste" and 0 questions**:
  nothing is created.
- Owner of the pages: `IMPORT_OWNER_EMAIL` or the workspace's oldest admin.

```
DATABASE_URL=... WORKSPACE_SLUG=quality bun run scripts/import-wiki-legado.ts
```

## 8. Tests

- `apps/api-ts/tests/contract/wiki.test.ts` (22): tree, move/cycle, archive/restore/delete,
  private, permissions with per-person exception, per-session versions, search, palette.
- `apps/api-ts/tests/contract/pages.test.ts`: + system scope and link only via the URL.
- `apps/api-ts/tests/unit/catalogo-de-acoes.test.ts`: owners of `wiki.view`/`wiki.edit`.
- `packages/utils/tests/wiki.test.ts`, `apps/live/tests/services/page/handler.test.ts`,
  `apps/live/tests/editor/attachment-roundtrip.test.ts`, PDF in `pdf-rendering.test.ts`.

## 9. Open items

1. Drag and drop in the tree: today it is "Move up", "Move down" and "Move to" from the row menu.
2. Moving a wiki page to a system (and vice versa) from the screen: the API accepts it
   (`POST /pages/:id/move/`), but CE's `MovePageModal` is a stub (`return null`).
3. Page labels in the wiki: the model has `PageLabel`, the screen does not show it.
4. An attachment removed from the text does not delete the file from storage (images have that control).
5. The editor `enum`s (`CORE_EXTENSIONS`, `ECustomImage*`) and `EPageAccess` are still inherited from
   Plane; converting them touches dozens of files.
6. The rest of the pages still lack a private-page filter in the system scope (the wiki
   filters); the screen hides it, the API does not block it.
