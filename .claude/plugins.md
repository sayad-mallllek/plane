# Plugins: where they live and how they are managed

A plugin is a `.zip` package with `manifest.json` + an ESM bundle. It adds
pages and menu items to the product, runs inside the host's React tree
(`apps/web/core/lib/plugin-module-runtime.ts`) and talks to the API through the
SDK gateway. The reference plugin is **backup-manager**, which lives in a separate
repository (`~/dev/backup-manager-plugin`).

## The screen

**Workspace settings > Administration > Plugins** — `/<slug>/settings/plugins`.

What it does:

- **lists** what is installed (name, slug, version, description, on/off,
  date of the last upload);
- **uploads** a new `.zip` package. The registry rejects a version equal to or lower than the
  installed one, and that error comes back on the file field (`errors: [{path: "file"}]`);
- **turns the plugin on and off** (when off, it disappears from the menu and the routes);
- **removes** it (soft delete; re-uploading the same slug reactivates the SAME record,
  with the configuration and permissions it already had);
- per plugin, opens two panels:
  - **Permissions**: role × permission grid declared in the manifest
    (`definedPermissions`), saved to `plugin_permission_grants`;
  - **Configuration**: the key/value fields the manifest declares in
    `configSchema`, through the gateway's configuration route.

Files:

| Where | What |
|---|---|
| `apps/web/app/(all)/[workspaceSlug]/(settings)/settings/(workspace)/plugins/` | page and header |
| `apps/web/core/components/plugins/gestao/` | upload, list, permissions, configuration and the pure rules |
| `apps/web/core/services/plugins.service.ts` | HTTP client |
| `apps/web/core/hooks/use-plugins-gestao.ts` | SWR |
| `apps/api-ts/src/modules/plugin-registry/gestao.ts` | workspace routes |
| `apps/api-ts/src/modules/plugin-registry/upload.ts` | `.zip` pipeline, shared with the global route |
| `apps/api-ts/src/modules/plugin-registry/grants.ts` | pure grid rules (validation and diff) |

### There is another screen, and it is not the same thing

`/settings/plugins` (without the workspace in the URL, in the "Extensions" menu of the profile
settings, next to Widgets) is the INSTANCE screen, for instance admins and the
IT group. It only uploads, turns on and turns off the package, because at that level there is no
workspace and, without a workspace, there is no role to grant permissions to nor
per-workspace configuration. For permissions and configuration, use the workspace screen.

## Permission

The action is `plugin.manage` (`ACTION_CATALOG` in
`apps/api-ts/src/utils/permissions.ts`, group "Cadastros e integrações"), by default
Administrator only. There is no mirrored catalog in the frontend: the screen asks the
backend via `GET /workspaces/:slug/roles/me/` (`useMyWorkspaceActions`).

It also applies outside the screen:

- `POST /api/v1/plugins/` (the global route, API key) now accepts anyone who
  has `plugin.manage` in some workspace, besides instance admins, superusers
  and the IT group (`apps/api-ts/src/utils/registry-access.ts`);
- `PUT /api/v1/plugin-sdk/config` accepts anyone with `plugin.manage` in the workspace, besides
  instance admins and anyone with the plugin's own `*.admin` permission.

## Routes

All require `plugin.manage` in the workspace.

| Method | Route | What |
|---|---|---|
| GET | `/api/v1/workspaces/:slug/plugins/` | lists the installed ones |
| POST | `/api/v1/workspaces/:slug/plugins/` | uploads the `.zip` (multipart `file`) |
| POST | `/api/v1/workspaces/:slug/plugins/:id/toggle/` | `{is_active}` turns on or off |
| DELETE | `/api/v1/workspaces/:slug/plugins/:id/` | removes |
| GET | `/api/v1/workspaces/:slug/plugins/:id/grants/` | roles, manifest permissions and the grid |
| PUT | `/api/v1/workspaces/:slug/plugins/:id/grants/` | saves the grid (idempotent) |

The registry's instance routes (`/api/v1/plugins/...`:
upload, `active`, versions, bundle files) and the SDK gateway routes
(`/api/v1/plugin-sdk/...`: data, configuration, effective permissions, proxy) still exist.

### The permission grid

The `PUT` body is `{"grants": {"<role id>": ["permission.key", ...]}}`.
Saving is a **diff**: repeating the same grid writes no rows.

What goes to the database is the role **level** (`subject_id`), not the id: it is the
level that the person's membership carries (`workspace_members.role`) and it is what
the gateway uses to resolve permissions at runtime
(`resolvePluginPermissions`).

A validation error comes back per grid row:
`errors: [{path: "grants.<role id>", message: "..."}]`.

## Tests

- `apps/api-ts/tests/contract/plugins-gestao.test.ts` — contract (list, upload,
  turn on/off, grid, configuration and the 403 for anyone without the action);
- `apps/api-ts/tests/unit/plugin-grants.test.ts` — pure grid rules;
- `apps/web/core/components/plugins/gestao/gestao-rules.test.ts` — grid and reading
  of field errors in the frontend.
