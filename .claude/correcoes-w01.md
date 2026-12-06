# W01 fixes: service desk visits, visits report, plugins and extension gateways

Branch `worktree-agent-afd286d461e9dcff1` (base `preview` at `03b0244e7`).

## 1. Migrated visits with the wrong status

**Problem.** The importer (`scripts/migrate-sac.ts`, outside git) wrote
`visita_situacao === 1 ? 1 : 0`. In Plane, 1 is "In Progress", so every visit completed
in the service desk showed up as in progress. The `WHERE visita_status = 1` left out the cancelled ones.

**Mapping** (checked against the legacy PHP: `sac_visitas.php`, `criaRelatorioVisita.php`,
`includes/funcoesAjax.php` case 11):

| Legacy                          | Plane                                         |
| ------------------------------- | --------------------------------------------- |
| `visita_status = 0` (cancelled) | `CANCELADA` (5), whatever the situation       |
| `visita_situacao = 0`           | `AGENDADA` (0)                                |
| `visita_situacao = 1`           | `CONCLUIDA` (4)                               |
| unknown or null situation       | `AGENDADA` (0)                                |

- `src/modules/technical-visit/visit-status.ts`: `VISIT_STATUS` (`as const`), labels and
  `getVisitStatusLabel`. It is the single source for the route, the report and the importer.
- `src/modules/technical-visit/legacy-visit-status.ts`: `mapLegacyVisitStatus`,
  `getLegacyImportStatusV1` (what the old importer wrote), `planVisitStatusCorrections`
  and `LEGACY_VISITA_STATUS_SQL` (`v.visita_status IN (0, 1)`).
- `scripts/fix-legacy-visit-status.ts`: fix for databases already migrated. It reads
  `visita_id, visita_situacao, visita_status` from MySQL (`MYSQL_HOST/PORT/USER/PASS/DB`, same
  pattern as the other scripts), groups by (old status, correct status) and does `updateMany` by
  `legacyId` with `status = <what the old importer wrote>`. A visit already fixed or changed
  through the screen is left as is, so running it again changes nothing. `DRY_RUN=true` only counts.
  Run it from `apps/api-ts` (Bun reads the aliases from `bunfig.toml`):

  ```bash
  DATABASE_URL=... WORKSPACE_SLUG=quality DRY_RUN=true bun run scripts/fix-legacy-visit-status.ts
  ```

  Checked against the real MySQL (892 visits: 731 completed, 130 scheduled, 26+5 cancelled)
  in a test workspace: 3 changed on the first pass, 0 on the second, and the visit whose status was
  changed through the screen untouched.

- `.claude/patches/w01-migrate-sac.patch`: patch for the main checkout's `migrate-sac.ts`
  (module import, `visita_status` in the SELECT, `IN (0, 1)` filter, `status: mapLegacyVisitStatus(v)`).
  Apply with `git apply .claude/patches/w01-migrate-sac.patch` at the root. Validated by copying the
  fixed file into the worktree: it loads and `migrate-sac-etapas.test.ts` passes (15/15).

**Decisions.** Cancelled visits were never imported; the script only fixes the ones that already exist, and they
arrive through the fixed importer. Rows with a null `visita_status` or outside 0/1 remain out
of the import (no known rule for them). Re-running the fixed importer overwrites the
status of already migrated visits, as it already did with the other fields.

## 2. Visits report

`GET /workspaces/:slug/technical-visits/report/` counted "completed" with `status: 1` (In
Progress) and computed the average duration with the same filter. Now it uses
`VISIT_STATUS.CONCLUIDA` in both; "scheduled" uses `VISIT_STATUS.AGENDADA`.
Test: `tests/contract/technical-visit-report.test.ts`.

## 3. Plugin with an existing slug

`Plugin.slug` is `@unique` across the whole table (including rows with `deletedAt`) and the upload only
created. No migration: the upload reuses the record (`src/utils/plugin-upload.ts`,
strategy map in `plugin-registry/index.ts`).

| Situation             | Result                                                                                    |
| --------------------- | ----------------------------------------------------------------------------------------- |
| new slug              | creates, `ACTIVE`, 201                                                                    |
| higher version        | updates the plugin + writes `PluginVersion`, **keeps the status**, 200                    |
| deleted plugin        | reactivates the SAME record (config and granted permissions remain), any version, 200     |
| equal or lower version | 409 with the current version in the message                                              |

- The action is decided BEFORE saving the package: a refused version does not overwrite the bundle in use.
- `PluginVersion` has one row per version; re-sending a version that already exists updates the row.
- Semver comparison number by number (`1.10.0 > 1.9.0`).
- Audit log: `plugin.upload` (record, name kept), `plugin.upgrade`, `plugin.reinstall`.
- Web: the admin list replaces the updated plugin's row instead of duplicating it; the default
  error message is in Portuguese.

**Decision.** An update keeps the current status: a plugin deactivated by the instance admin
does not become active again with an IT upload. Re-sending after deleting accepts any version (the
admin may be restoring an earlier one).

## 4. Plugin bridge secret

`PLUGIN_BRIDGE_SECRET` no longer has a default value (`plugin-sdk-gateway/bridge-secret.ts`). Without the
variable, `ALL /plugin-sdk/backend/*` answers 503 ("This plugin's integration is
unavailable. Tell the system administrator.") and logs
`[plugin-sdk] PLUGIN_BRIDGE_SECRET not configured`. Documented in the README, in
`apps/api-ts/.env.example` and passed in `docker-compose-local.yml`. Checked: with the variable the
proxy goes on to the backend (502 with the backend down); without it, 503.

## 5. Gateways without a member check

`/plugin-sdk` and `/widget-sdk`:

- Every data route requires `workspace_slug` (400 "Provide the workspace_slug.") and an active member
  (403). `src/utils/sdk-gateway-scope.ts`.
- Tickets (worker-items, actions, stats) and triage are tied to the projects the user is an
  active member of: the scoping of the `GET /workspaces/:slug/issues/` list. In the core there is no scoping
  by role beyond that (see the comment in `utils/permissions.ts`: whoever takes part in the project sees
  all tickets). The helper is `findMemberProjectIds` in `utils/workspace.ts`.
- Lookup by id outside the scope answers 404. `/stats/entity/:id` counts only visible tickets.
- `/users` and `/users/:id` only see active workspace members. `/users/me` still works without a
  workspace (the user's own data).
- Workspace config (GET/PUT), `/me/permissions` and the backend proxy check membership when
  they receive a workspace. The proxy no longer signs `X-Plugin-Workspace` for someone else's workspace.
- Queries unified in `src/utils/sdk-gateway-data.ts` (previously duplicated in both gateways).
  The entity contract is still different per gateway (the plugin one exposes external ids).
- The `status` filter of `/intakes` was removed: `Intake` has no such column and Prisma answered 500.

**Bug found along the way.** Both gateways used `.derive({ as: "global" })`. The widget one,
mounted first, leaked into the plugin gateway: EVERY `/plugin-sdk` route answered 400
"X-Widget-Id header missing.". It became `as: "scoped"` (applies only to the gateway's own routes).
The comment in `src/index.ts` about mounting the gateways last is still valid and
was not touched; now it is just a precaution.

## 6. SDK: workspace on every call

`initializeSDK({ baseUrl, pluginId, workspaceSlug })` (and the widget equivalent). The SDK
adds `workspace_slug` to every gateway call, unless the call provides another one.
`sdk.config.get()` without scope no longer gets a 400. `permissions.list()` without arguments uses the
open workspace. The host passes the route's workspace in `dynamic-plugin.tsx` and
`dynamic-widget.tsx`. `sdk.backend.*` does not get the automatic parameter (the plugin still
sends `?workspace_slug=` when it wants the proxy to sign the workspace).

Consumers use the packages' `dist/` (outside git): after the merge, run
`bun run build` in `packages/plugin-sdk` and `packages/widget-sdk`.

## New tests

- `apps/api-ts/tests/unit/visit-status.test.ts`, `plugin-upload.test.ts`, `sdk-gateway-scope.test.ts`
- `apps/api-ts/tests/contract/technical-visit-report.test.ts`, `plugin-upload.test.ts`,
  `sdk-gateway-scope.test.ts` (60 cases, both gateways)
- `packages/plugin-sdk/tests/workspace-slug.test.ts`, `packages/widget-sdk/tests/workspace-slug.test.ts`
  (`bun test`; `test` script added to both packages)

## Pending

- Apply `.claude/patches/w01-migrate-sac.patch` to the main checkout and run
  `fix-legacy-visit-status.ts` on the production database (first with `DRY_RUN=true`).
- `workspace/index.ts` still repeats the member's projects query in several places; it can be
  swapped for `findMemberProjectIds` in a pass of its own (shared file, out of scope).
- Widget has no slug: the upload only refuses a repeated name+version and creates a new record for each
  version (no update or lower-version refusal). Not touched, out of scope.
- Third-party plugins that call the gateway without going through the host's `initializeSDK` need to
  send `workspace_slug`.
