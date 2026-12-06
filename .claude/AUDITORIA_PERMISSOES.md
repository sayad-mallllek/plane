# Permission system audit — Quality/Plane fork

Date: 2026-08-03 · Scope: `apps/api-ts` (official backend), `apps/web`, `packages/constants`, `packages/types`.
Test environment: api-ts at `http://localhost:8001`, Postgres `plane-dev-db`, workspace `quality`.

All the gaps below were **reproduced with curl** against the real server, using test users
created with one role per level (`guest5`=5, `atend6`=6, `qual8`=8, `ti12`=12, `memb15`=15, `gest18`=18)
and an `outsider` **with no workspace membership at all**. The test data was removed at the end.

---

## 1. Executive summary

| # | Severity | Gap | Status |
|---|-----------|--------|--------|
| B1 | **Critical** | `PATCH /api/v1/instances/` without any authentication — an anonymous user changes instance configuration | Fixed |
| B2 | **Critical** | Comments: edit/delete/read versions without a member check → cross-tenant IDOR | Fixed |
| B3 | **Critical** | `POST /issues/` without a role check → Viewer and **Service** create work items (violates D2) | Fixed |
| B4 | **High** | `PATCH /issues/:id` required only `role >= 5` → Viewer/Service edited any work item | Fixed |
| B5 | **High** | Workspace assets (`/workspaces/:slug/assets/*`) without a member check → cross-tenant read/write | Fixed |
| B6 | **High** | `POST /states/:id/mark-default/`, `DELETE issue links/relations`, `DELETE module links`, `DELETE technical-visit/issues` without any check | Fixed |
| B7 | **High** | `bulk-update` required only `role >= 5`; `bulk-delete`/`bulk-archive` used a numeric threshold | Fixed |
| B8 | **High** | `WorkflowRole.level` of the **member = 10** role vs `EUserPermissions.MEMBER = 15` → members fell into the fallback and **bypassed the whole state workflow** | Fixed |
| B9 | **Medium** | Project member management locked to `isInstanceAdmin` (god-mode) instead of the project role → neither workspace admins nor Managers could do it | Fixed |
| B10 | **Medium** | `PATCH/PUT /roles/:role_id/...` without workspace scope → admin of workspace A rewrites a role of workspace B | Fixed |
| B11 | **Medium** | Reports/analytics open to any workspace member (the rule says `[ADMIN, MEMBER]`) | Fixed |
| B12 | **Medium** | UI: ~36 *edit* gates used the 6-role set (with **Service**) → create/edit/move/delete buttons visible to Service | Fixed |
| B13 | **Medium** | UI: all project settings tabs excluded `GESTOR_PROJETO` | Fixed |
| B14 | **Medium** | UI: `stickies` and `views` used `[ADMIN, MEMBER, GUEST]` → they vanished for IT/Quality/Service | Fixed |
| B15 | **Low** | IT/Quality got 403 on cycles/modules despite `PROJECT_WORK_ROLES` and the action matrix | Fixed (IT enabled) |
| P1..P6 | — | Documented pending items (§6) — not changed because of risk/ambiguity | Open |

---

## 2. Enum and per-role `Record` sync

Checked **OK**, no divergences:

| Source | ADMIN | GESTOR_PROJETO | MEMBER | TI | QUALIDADE | ATENDIMENTO | GUEST |
|---|---|---|---|---|---|---|---|
| `packages/constants/src/user.ts` → `EUserPermissions` | 20 | 18 | 15 | 12 | 8 | 6 | 5 |
| `packages/types/src/enums.ts` → `EUserPermissions` + `TUserPermissions` | 20 | 18 | 15 | 12 | 8 | 6 | 5 |
| `packages/types/src/workspace.ts` → `EUserWorkspaceRoles` | 20 | 18 | 15 | 12 | 8 | 6 | 5 |
| `packages/types/src/project/projects.ts` → `EUserProjectRoles` | 20 | 18 | 15 | 12 | 8 | 6 | 5 |

`Record`s indexed by role — all complete (no TS7053):

- `packages/constants/src/workspace.ts` → `ROLE` (7 keys) and `ROLE_DETAILS` (7 keys) ✔
- `packages/constants/src/project-permissions.ts` → `ROLE_PERMISSIONS`, `PROJECT_ROLE_LABELS`, `ALL_PROJECT_ROLES` (7 each) ✔
- `apps/api-ts/src/utils/permissions.ts` → `DEFAULT_ROLES` (7) ✔

**Divergence found (B8):** the `level` of the `member` role in `DEFAULT_ROLES` was **10**, not 15.
Since `resolveRole()` looks up the `WorkflowRole` by `level` equal to the membership's Int `role`, no row
matched `role = 15`; the fallback `[...DEFAULT_ROLES].reverse().find(d => 15 >= d.level)` returned the
**IT** role, with `role.id = null`. And `canTransition()` returns `true` when `!role.id` → **members moved work
items to any state**, ignoring the whole workflow matrix.

Proof (before):

```
$ # memb15 tries to skip Triagem → Em Desenvolvimento
$ curl -X PATCH .../issues/$ISS -d '{"state_id":"<Em Desenvolvimento>"}' -H "Cookie: plane_auth=$MEMB15"
HTTP 200        # ← should be 403; guest/atend/qual/ti correctly got 403
```

Proof (after):

```
guest5=403  atend6=403  qual8=403  ti12=403  memb15=403  gest18=200
```

---

## 3. Role × capability matrix — expected vs. actual (after fixes)

Measured with real API calls (`403` = denied, `2xx` = allowed).

| Capability | GUEST 5 | SERVICE 6 | QUAL 8 | IT 12 | MEMBER 15 | MANAGER 18 | ADMIN 20 |
|---|---|---|---|---|---|---|---|
| List / read work items | ✅ 200 | ✅ 200 | ✅ 200 | ✅ 200 | ✅ 200 | ✅ 200 | ✅ |
| **Create work item** | ❌ 403 | ❌ 403 (D2) | ✅ 201 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ |
| **Edit others' work items** | ❌ 403 | ❌ 403 (D2) | ✅ 200 | ✅ 200 | ✅ 200 | ✅ 200 | ✅ |
| Delete others' work items | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ✅ 204 | ✅ |
| **Open intake / ticket** | ❌ 403 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ |
| Comment | ❌ 403 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ |
| Edit/delete others' comments | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ✅ 204 | ✅ |
| Cycles / modules | ❌ 403 | ❌ 403 | ❌ 403 | ✅ 201 | ✅ 201 | ✅ 201 | ✅ |
| Labels (config) | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ✅ 201 | ✅ 201 | ✅ |
| States (config) | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ✅ 201 | ✅ 201 | ✅ |
| Project members | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ✅ 201 | ✅ |
| Reports / analytics | ❌ 403 | ❌ 403 | ❌ 403 | ❌ 403 | ✅ 200 | ✅ 200 | ✅ |
| Transition outside the workflow | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ (`STATE_MOVE_UNRESTRICTED`) | ✅ |
| Instance config (god mode) | ❌ | ❌ | ❌ | ❌ | ❌ 403 | ❌ 403 | only `isInstanceAdmin` |

Reading notes:
- **Quality** does not have `CYCLE_MANAGE`/`MODULE_MANAGE` in the action matrix (`DEFAULT_ROLES`), hence 403 —
  this **conflicts** with `PROJECT_WORK_ROLES`, which includes it. See pending item **P1**.
- At **workspace** level the role is `min(projectRole, 15)`: Manager shows up as 15 and therefore passes
  `requireWorkspaceWriter` (>= 15); IT/Quality/Service stay at 12/8/6 and do not pass.

---

## 4. Gaps found (with proof)

### B1 — `PATCH /api/v1/instances/` without authentication (critical)

`instanceModule` does not use `authPlugin`, and the handler did not resolve any user.

```
$ curl -s -X PATCH http://localhost:8001/api/v1/instances/ \
       -H "Content-Type: application/json" -d '{"instance_name":"PWNED-BY-ANON"}'
{"id":"c1e13529-...","instanceName":"PWNED-BY-ANON","isSetupDone":true,...}
HTTP:200
$ docker exec -i plane-dev-db psql -U plane -d plane -tAc "select instance_name from instances;"
PWNED-BY-ANON
```

Besides the name, the body accepted `is_setup_done`, `domain`, `is_telemetry_enabled`, `is_support_required`.

After: `anon=403  memb15=403  instance-admin=200`.

### B2 — Total IDOR in comments (critical)

`PATCH`/`DELETE /issues/:id/comments/:comment_id/` and `GET .../versions/` only required **being authenticated**:
they did not validate workspace, project, membership or authorship. A user **with no workspace** was able to
edit and delete an admin's comments:

```
$ # outsider@audit.test has 0 workspace_members
$ curl -X PATCH .../issues/$ISS/comments/$CID/ -H "Cookie: plane_auth=$OUTSIDER" \
       -d '{"comment_html":"<p>OUTSIDER WAS HERE</p>"}'
PATCH HTTP:200
$ curl -X DELETE .../issues/$ISS/comments/$CID/ -H "Cookie: plane_auth=$OUTSIDER"
DELETE HTTP:204
$ curl .../comments/$CID/versions/ -H "Cookie: plane_auth=$OUTSIDER"
versions HTTP:200
```

After: `outsider PATCH=403  guest5 PATCH=403  guest5 DELETE=403  gest18 DELETE=204`.

### B3 — Rule D2 violated in the backend: Service created work items (critical)

`POST /issues/` only called `getProjectOrFail` (membership), with no role check:

```
guest5 -> 201   atend6 -> 201   qual8 -> 201   ti12 -> 201   memb15 -> 201   gest18 -> 201
```

Double root cause: (a) route without a check; (b) the action matrix gave `ISSUE_CREATE`/`ISSUE_EDIT_OWN`/
`ISSUE_ASSIGN_SELF` to the Service role (`CONTRIBUTOR` in `apps/api-ts/src/utils/permissions.ts` and
`_contributor` in `packages/constants/src/project-permissions.ts`). Both fixed.

After: `guest5=403  atend6=403  qual8=201  ti12=201  memb15=201  gest18=201`,
with intake preserved (`atend6 intake=201`) and comments preserved (`atend6 comment=201`).

### B4 — `PATCH /issues/:id` with a `role >= 5` threshold (high)

Only the state transition was validated; name, description, priority, dates and `entity_id` went through for
any member, including Viewer:

```
guest5 rename -> 200   atend6 rename -> 200   ...
```

After: `guest5=403  atend6=403`, the rest 200. The check is now `ISSUE_EDIT_ALL`, with a fallback to
`ISSUE_EDIT_OWN` when the caller is the author.

### B5 — Workspace assets without a membership check (high)

`POST/GET/PATCH/DELETE /workspaces/:slug/assets/...` trusted only the slug in the URL.

```
$ curl "http://localhost:8001/api/v1/workspaces/quality/assets/" -H "Cookie: plane_auth=$OUTSIDER"
HTTP 200   # before — listing file metadata from another tenant
```

After: `GET /assets/=403  POST /assets/=403`.

### B6 — Mutation routes without any check (high)

Proof with the `outsider` (non-member):

```
POST   /states/:id/mark-default/          → 200   (changed the project's default state)
DELETE /issues/:id/links/:link_id/        → 204
```

Same pattern in `DELETE /issues/:id/relations/:relation_id/`, `DELETE /issues/:id/issue-relation/:relation_id/`,
`DELETE /modules/:module_id/links/:link_id/` and `DELETE /technical-visits/:visit_id/issues/:issue_id/`.

After: `mark-default=403  link-delete(outsider)=403  link-delete(atend6)=403`.

### B7 — Bulk operations (high)

```
$ curl -X POST .../issues/bulk-update/ -H "Cookie: plane_auth=$GUEST5" \
       -d '{"issue_ids":["'$ISS'"],"properties":{"priority":"urgent"}}'
{"updated":1}  HTTP:200
```

After: `guest5=403  atend6=403  ti12=200`.

### B9 — Project member management tied to `isInstanceAdmin` (medium)

There are **two duplicate routes** for `POST/PATCH/DELETE /workspaces/:slug/projects/:project_id/members/...`:

- `apps/api-ts/src/modules/project/index.ts` (`member.role < 15`)
- `apps/api-ts/src/modules/member/index.ts` (`if (!user.isInstanceAdmin) 403`)

In practice the `memberModule` version wins the routing, so **anyone who is not an instance admin never
managed to manage members**, neither the workspace admin nor the Project Manager — while the action matrix
gives `MEMBER_MANAGE` to admin and manager. Replaced with `roleCan(role, MEMBER_MANAGE)`.

After: `ti12=403  memb15=403  gest18=201`.

### B10 — Cross-workspace IDOR in the roles API (medium)

`PATCH /workspaces/:slug/roles/:role_id/` and the `PUT .../visibility/` and `.../transitions/` used
`prisma.workflowRole.update({where: {id: role_id}})` without filtering by `workspaceId`. An admin of workspace A
could rewrite permissions/visibility/transitions of a role in workspace B by supplying the id. Fixed
with a prior lookup scoped by `workspaceId` (404 when it does not belong).

### B11 — Reports and analytics too open (medium)

Fork rule: reports/analytics restricted to `[ADMIN, MEMBER]` — which is what the sidebar applies
(`packages/constants/src/workspace.ts`, items `analytics` and `reports`). The backend used
`requireWorkspaceMember` (any member), so IT/Quality/Service reached the data through the API.

After: `guest5=403 atend6=403 qual8=403 ti12=403 memb15=200 gest18=200 admin=200`.

### B12 — UI: edit gates including Service (medium, rule D2)

36 `allowPermissions([...6 roles...])` calls — the **view** set — were assigned to
**work** variables: `isEditingAllowed`, `canEditProperties(BasedOnProject)`, `isRestoringAllowed`,
`isAllowed`, `canPerformEmptyStateActions`, `hasProjectMemberLevelPermissions`. Effect: Service saw
drag-and-drop on the kanban, inline editing in list/spreadsheet/calendar/gantt, duplicate/archive/
delete menus, and cycle/module/view actions. Replaced with `PROJECT_WORK_ROLES`.

Three of those occurrences were really **read** and were kept in the wide set (now an
explicit `PROJECT_VIEW_ROLES`, no longer an inline array): workspace favorites search, the "Archived"
item in the project menu in the sidebar and the project header's actions menu.

### B13 — UI: Project Manager without access to project settings (medium)

`packages/constants/src/settings/project.ts` listed only `[ADMIN]`, `[ADMIN, MEMBER]` or
`[ADMIN, MEMBER, GUEST]` — **`GESTOR_PROJETO` (18) did not appear in any tab**, even though the rule says
Manager opens project settings. The same in 17 `allowPermissions([EUserPermissions.ADMIN])` gates
in the project settings pages/components.

### B14 — UI: items that vanished for custom roles (medium)

- `core/components/stickies/layout/stickies-list.tsx` — `[ADMIN, MEMBER, GUEST]` at workspace level:
  IT (12), Quality (8) and Service (6) lost the stickies.
- `core/components/views/views-list.tsx` — `[ADMIN, MEMBER, GUEST]` at project level for
  `canPerformEmptyStateActions` (create view), which both allowed GUEST and blocked IT/Quality.

### B15 — IT blocked on cycles/modules (low)

`cycle` and `module` used `member.role < 15`, so IT (12) and Quality (8) got 403 even though the UI
showed the buttons (`PROJECT_WORK_ROLES` includes both) and `DEFAULT_ROLES` gives `CYCLE_MANAGE`/
`MODULE_MANAGE` to IT. The numeric thresholds were replaced with `roleCan(...)`, which is the mechanism designed
for this and respects the live role configuration.

---

## 5. Fixes applied

### 5.1 `apps/api-ts`

| File:line | Change |
|---|---|
| `src/utils/permission-checks.ts:36` | new `requireProjectAction(workspaceId, projectId, userId, action)` — membership + `roleCan` |
| `src/utils/permission-checks.ts:55` | new `requireOwnOrAll(...)` — passes with `allAction` or with `ownAction` being the author |
| `src/utils/permissions.ts:57` | new `INTAKE_OPERATOR` set (D2) — without `ISSUE_CREATE`/`ISSUE_EDIT_OWN`/`ISSUE_ASSIGN_SELF` |
| `src/utils/permissions.ts:84` | `atendimento` role now uses `INTAKE_OPERATOR` |
| `src/utils/permissions.ts:98` | `member` role: `level` 10 → **15** (aligns with `EUserPermissions.MEMBER`) |
| `src/utils/permissions.ts:~255` | `seedWorkflowRoles` now realigns the `level` of system roles on every boot; `RESEED_WORKFLOW=true` also rewrites `permissions` |
| `src/modules/instance/index.ts:149` | `PATCH /instances/` requires `isInstanceAdmin` (god mode) |
| `src/modules/issue/index.ts:185` | `POST /` → `ISSUE_CREATE` |
| `src/modules/issue/index.ts:299` | `PATCH /:issue_id` → `ISSUE_EDIT_OWN`/`ISSUE_EDIT_ALL` |
| `src/modules/issue/index.ts:463` | `DELETE /:issue_id` → `ISSUE_DELETE_OWN`/`ISSUE_DELETE_ALL` |
| `src/modules/issue/index.ts:500` | `POST comments/` → `COMMENT_CREATE` |
| `src/modules/issue/index.ts:~530-545` | `PATCH comments/:id` → comment scoped by ws/project/issue + author only + `COMMENT_EDIT_OWN` |
| `src/modules/issue/index.ts:~575` | `GET comments/:id/versions/` → requires project membership |
| `src/modules/issue/index.ts:598` | `DELETE comments/:id` → `COMMENT_DELETE_OWN`/`COMMENT_DELETE_ALL` + scope |
| `src/modules/issue/index.ts:660,675,...` | `POST links/relations/sub-issues/issue-relation/remove-relation` and the matching `DELETE`s → `ISSUE_EDIT_ALL` + ws/project scope |
| `src/modules/premium/index.ts:382,423,435` | `bulk-update` → `ISSUE_EDIT_ALL`; `bulk-delete`/`bulk-archive` → `ISSUE_DELETE_ALL` |
| `src/modules/cycle/index.ts:25,58,74,95,116` | `role < 15` → `CYCLE_MANAGE` |
| `src/modules/module/index.ts:60…208` | `role < 15` → `MODULE_MANAGE` (9 routes) |
| `src/modules/module/index.ts:~236` | `DELETE modules/:id/links/:link_id/` gained membership + scope |
| `src/modules/state/index.ts:110` | `POST /:state_id/mark-default/` gained membership, `role >= 15` and state scope |
| `src/modules/technical-visit/index.ts:276` | `DELETE /:visit_id/issues/:issue_id/` gained `requireWorkspaceMember` |
| `src/modules/asset/index.ts:34,56,69,75,86` | workspace asset routes gained `requireWorkspaceMember` + record scope in `patch`/`delete` |
| `src/modules/member/index.ts:122,140,157` | project member management: `isInstanceAdmin` → `roleCan(MEMBER_MANAGE)` |
| `src/modules/roles/index.ts` (PATCH + 2 PUT) | scope by `workspaceId` before writing (cross-tenant IDOR) |
| `src/modules/project/index.ts:546` | `POST /:project_id/inbox-issues/` → `INTAKE_CREATE` |
| `src/modules/reports/index.ts` (14 routes) | `requireWorkspaceMember` → `requireWorkspaceWriter` (>= 15) |
| `src/modules/analytics/index.ts` (7 routes) | same |

### 5.2 `packages/constants` (`dist` rebuild done: `bun run build` ✔)

| File | Change |
|---|---|
| `src/project-permissions.ts` | new `_intakeOperator`; `ROLE_PERMISSIONS[ATENDIMENTO]` no longer inherits `_contributor` (D2); comment `MEMBER (10)` → `(15)` |
| `src/settings/project.ts` | all tabs now include `GESTOR_PROJETO`; read tabs (`general`, `members`) = view set + GUEST; configuration tabs = `[ADMIN, GESTOR_PROJETO, MEMBER]`; the `permissions` tab stays **ADMIN only** |

> `access` is typed as `EUserProjectRoles[]`, so the lists were written with the local enum instead of
> importing `PROJECT_*_ROLES` (which is `EUserPermissions[]` — distinct numeric enums are not assignable).

### 5.3 `apps/web` (36 + ~24 gates)

- **36 work gates** (inline arrays of 6 roles) → `PROJECT_WORK_ROLES`, in: `cycles/*` (4),
  `issues/issue-layouts/*` (20, including the kanban/list/spreadsheet/calendar/gantt roots and the
  `quick-action-dropdowns`), `modules/*` (5), `views/view-list-item-action.tsx`,
  `work-item-filters/filters-hoc/project-level.tsx`, `power-k/.../module/commands.tsx`.
- **3 read gates** normalized to `PROJECT_VIEW_ROLES`:
  `core/layouts/auth-layout/workspace-wrapper.tsx:69`,
  `core/components/workspace/sidebar/projects-list-item.tsx:116`,
  `core/components/navigation/tab-navigation-root.tsx:139`.
- **17 `[EUserPermissions.ADMIN]` project settings gates** → `PROJECT_CONFIG_ROLES`:
  `settings/projects/[projectId]/{page,members,estimates,automations,features/*}`,
  `project-states/root.tsx:38`, `labels/project-setting-label-list.tsx:45`,
  `labels/label-drag-n-drop-HOC.tsx:70`, `project/member-list.tsx:56`,
  `project/project-settings-member-defaults.tsx:65`, `automation/auto-{archive,close}-automation.tsx`,
  `issues/issue-modal/components/default-properties.tsx:85`.
- **4 `canPerformEmptyStateActions` `[ADMIN]` gates** → `PROJECT_WORK_ROLES`:
  list pages for `intake`, `modules`, `views`, `pages`.
- `stickies/layout/stickies-list.tsx:68` → `[...PROJECT_VIEW_ROLES, GUEST]`.
- `views/views-list.tsx:35` → `PROJECT_WORK_ROLES`.

### 5.4 Data fixes applied to the development database

```sql
UPDATE workflow_roles SET level = 15 WHERE key = 'member' AND is_system = true;
UPDATE workflow_roles
   SET permissions = (SELECT COALESCE(jsonb_agg(p),'[]'::jsonb)
                        FROM jsonb_array_elements(permissions::jsonb) p
                       WHERE p::text NOT IN ('"issue.create"','"issue.edit.own"','"issue.assign.self"'))::jsonb
 WHERE key = 'atendimento' AND is_system = true;
-- relink orphan memberships to the WorkflowRole of the same level
UPDATE workspace_members wm SET workflow_role_id = wr.id FROM workflow_roles wr
 WHERE wr.workspace_id = wm.workspace_id AND wr.level = wm.role AND wr.deleted_at IS NULL
   AND wm.workflow_role_id IS NULL AND wm.deleted_at IS NULL;
UPDATE project_members pm SET workflow_role_id = wr.id FROM workflow_roles wr
 WHERE wr.workspace_id = pm.workspace_id AND wr.level = pm.role AND wr.deleted_at IS NULL
   AND pm.workflow_role_id IS NULL AND pm.deleted_at IS NULL;
```

> **When promoting to other environments:** the `member` role's `level` is realigned automatically on boot
> by `seedWorkflowRoles`, but the already-persisted `permissions` of the `atendimento` role are **not** — run the
> `UPDATE` above or start once with `RESEED_WORKFLOW=true`.

---

## 6. Recommended pending items (not changed)

**P1 — Quality × cycles/modules conflict.** `PROJECT_WORK_ROLES` (constants) includes Quality in
"create/edit cycles, modules, views, pages", but `ROLE_PERMISSIONS`/`DEFAULT_ROLES` do not give
`CYCLE_MANAGE`/`MODULE_MANAGE`/`PAGE_CREATE` to Quality. The UI shows the buttons, the backend returns 403.
Decide which one is the truth and align them (touches a business rule — I did not change it).

**P2 — Two parallel permission matrices.** `packages/constants/src/project-permissions.ts` and
`apps/api-ts/src/utils/permissions.ts` describe the same thing and already diverge: only the backend's gives
`STATE_MANAGE` to the Manager; only the frontend's has the granular transition actions
(`STATE_TRIAGE_TO_REVIEWING` etc.), which in the backend became `RoleStateTransition` rows. I recommend electing
the backend as the single source and the constants package as a generated mirror.

**P3 — Duplicate project member routes.** `projectModule` and `memberModule` register the same
paths with different rules; today `memberModule` wins, but that is fragile to changes in the
mount order in `src/index.ts`. Remove one of the two.

**P4 — `POST /instances/signup-screen-visited/` remains anonymous** (it is called by the sign-up screen before
login). It is idempotent and leaks no data, but a rate limit should be added.

**P5 — Project settings tabs now open to MEMBER.** The backend already allowed `role >= 15` on
project/states/labels, so UI and API are now consistent; if the intent is to restrict to
admin+manager, change `PROJECT_CONFIG_ROLES` (and the backend threshold) together.

**P6 — Surfaces still with a generic gate** (outside the scope of a safe fix):
`page` (workspace pages) and `premium` views/time-logs/reactions use only `wsMember`/`projMember`, without
`PAGE_CREATE`/`VIEW_CREATE`; `workspace` stickies/favorites/quick-links do not validate record ownership
on every `PATCH`; `POST /workspaces/` is open to any authenticated user (upstream Plane behavior).

---

## 7. Operational note

During the audit `apps/api-ts` was restarted. The Prisma client in `node_modules` was incomplete
(`.prisma/client/query_compiler_fast_bg.js` was missing, probably from a `prisma generate` interrupted by
lack of write permission), which brought down **every** authenticated request with
`MODULE_NOT_FOUND`. Restored by copying the loader from the package itself:

```
cp node_modules/.../@prisma/client/runtime/query_compiler_fast_bg.postgresql.js \
   node_modules/.../.prisma/client/query_compiler_fast_bg.js
cp node_modules/.../@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js \
   node_modules/.../.prisma/client/query_compiler_fast_bg.wasm-base64.js
```

The server is up (`/api/v1/health/` → 200) and the audit test data was removed.

---

## 7. Model change — 04/08/2026

**Per-role visibility was REMOVED from the product.** Whoever takes part in the project sees all
tickets at any stage; the per-department cut became a **filter** (ready-made templates in the UI,
in all layouts). Gone: the `visibleStateIds` filter in the listing, `DEFAULT_VISIBILITY`,
the `PUT /roles/:id/visibility/` endpoint, the `RoleStateVisibility` model and the table.

**Transitions remain** and became the **only** per-role rule, with a single source:
`role_state_transitions` (seeded by `DEFAULT_TRANSITIONS`, enforced by `canTransition()`,
exposed in `GET /workspaces/:slug/roles/`). The frontend consumes that matrix.

Duplication eliminated: `packages/constants` kept 7 synthetic actions (`STATE_TRIAGE_TO_REVIEWING`,
`STATE_ANY_TO_CANCELLED`, …) and the `canTransitionState()` function — a second transition matrix
that **the backend never knew about**, used as a fallback in `use-project-role-permissions` and as the
matrix shown on the per-project permissions screen. All removed in favor of the real configuration.

Coverage: `apps/api-ts/tests/contract/state-visibility.test.ts`.

---

## 8. Permissions v2 (22/09/2026)

The checks by role number (`role < 15`, `requireWorkspaceWriter`, `requireRoleAdmin`,
inline `isAdmin`, `ehAtendente`/`podeGerenciar` in the chat) were replaced by the action matrix with
per-person exceptions. Current state, full sweep, how to add an action and pending items:
**`.claude/permissoes-v2.md`**. Pending items P1 (Quality x cycles) and P5 (configuration open to
Member) remain as they were; P2 was reduced (the backend is the single source, the constants package is
only a fallback); P3 remains (duplicate member routes), but both use `member.manage`; P6: pages
and visits moved to the matrix (`page.manage.all`, `visit.manage`).
