# Permissions v2: action matrix as the single source

Date: 2026-09-22 · Worker W02. Replaces the role-number checks described in
`AUDITORIA_PERMISSOES.md` (which remains as the history of gaps B1..B15).

## 1. The model on one screen

```
ACTION_CATALOG (apps/api-ts/src/utils/permissions.ts)   ← ONE line per action
   ├─ EProjectAction / ALL_ACTIONS / DEFAULT_ROLES       (derived, never written by hand)
   ├─ GET /workspaces/:slug/roles/actions/               (the Roles screen is drawn from here)
   └─ seedWorkflowRoles + mergeNewActions (at boot)      (a new action reaches the stored roles)

Effective permission of a person =
   role (workflow_roles.permissions, via workflow_role_id or by level)
 + workspace_members.granted_actions   (per-person grant)
 − workspace_members.revoked_actions   (per-person denial; overrides everything)
```

- **Role** = the workspace's `WorkflowRole` (7 built-in + the ones created in the UI). The admin edits the actions
  of each role in _Settings > Roles and permissions_.
- **Per-person exception** = same screen, _Exceptions per person_ section: for each action, "From role",
  "Grant" or "Deny". It applies in the workspace and in ALL of its systems.
- **Scope** of each action: `project` (read from the system membership: `requireProjectAction`) or
  `workspace` (read from the workspace membership: `requireWorkspaceAction`). The scope is informational for
  the UI; what decides is the helper the route calls.
- **Workspace admin** receives every action in the catalog, including the ones added later. Inside a
  system, `getProjectOrFail` raises them to 20 and now uses their workspace role (before, it inherited the
  low role stored on the system link and got a 403).
- **No stored role** (workspace just created before boot): api-ts falls back to the in-memory defaults;
  the chat DENIES. Roles are now stored at boot (`seedWorkflowRolesForAllWorkspaces`) and at
  workspace creation, so this only happens in a window of seconds.

## 2. How to add an action (one line)

1. **Backend: register the action** in `ACTION_CATALOG` (`apps/api-ts/src/utils/permissions.ts`):

   ```ts
   MURAL_PUBLICAR: {key: "mural.publicar", label: "Post to the message board", group: G.ESPACO, scope: "workspace", roles: MEMBRO_E_GESTOR},
   ```

   - `key`: `subject.verb`, lowercase. It is what goes into the database: NEVER rename it later.
   - `label`: user-facing text, short, no em dash (the test rejects it).
   - `description` (optional): one short sentence, no em dash, that the Roles screen and the exceptions
     panel show below the label. Use it when the label alone does not say what checking the box does.
   - `group`: one of the `G.*` (or create a new one in `G`; the UI creates the group by itself).
   - `roles`: built-in roles that get it by default. Use the ready-made lists (`TODOS`, `OPERAM`,
     `ESCREVEM`, `MEMBRO_E_GESTOR`, `GESTOR`, `SO_ADMIN`) or a literal list. Admin is not in the
     list: it always receives. When in doubt, `SO_ADMIN` and let the admin grant it.

   Done: `EProjectAction.MURAL_PUBLICAR` exists, the Roles screen shows the checkbox with the label, and
   on the next boot the action is added to the already-stored built-in roles that have it by default, without
   undoing what the admin edited (`mergeNewActions` + column `workflow_roles.known_actions`).

2. **Backend: check in the route** with the helper, never with a number:

   ```ts
   import {EProjectAction, requireWorkspaceAction} from "@utils/permission-checks";
   await requireWorkspaceAction(ws.id, user.id, EProjectAction.MURAL_PUBLICAR);       // workspace scope
   await requireProjectAction(ws.id, project_id, user.id, EProjectAction.X);           // system scope
   const {role} = await requireOwnOrAll(ws.id, project_id, user.id, autorId, OWN, ALL); // owner or all
   requireRoleAction(role, EProjectAction.ISSUE_PRIORITY);                             // 2nd action on the same route
   if (await hasWorkspaceAction(ws.id, user.id, EProjectAction.X)) { ... }              // only to decide what to show
   ```

   All of them throw `{status: 403, message: "Your role does not allow this action."}` and already apply the
   per-person exceptions.

3. **Frontend: decide what to show** by the same key:

   ```ts
   const { can, canInProject } = useMyWorkspaceActions(workspaceSlug);
   if (can("mural.publicar")) ...                       // workspace action (or system action: the role is the same)
   if (canInProject("issue.create", projectId)) ...     // the action AND being in the system
   // outside a component (MobX store): rootStore.user.permission.canDo(acao) / canDoInProject(acao, slug, projectId)
   ```

   There is no copy of the catalog in the web app (W44): `packages/constants/src/project-permissions.ts`,
   `canPerform` and `PROJECT_*_ROLES` were deleted. The key is a string; the test
   `apps/web/core/lib/permissoes/arquitetura-permissoes.test.ts` fails on any key cited in the web that does not
   exist in the backend catalog, and on any decision by role level (see §10).

4. **Chat** (`apps/chat-backend`): only if the action belongs to the chat. The chat module registers its
   own actions in `apps/api-ts/src/utils/acoes-do-chat.ts` (`ACOES_DO_CHAT`, which
   `ACTION_CATALOG` spreads); that is where the line goes, not in `permissions.ts`. Repeat the key in
   `CHAT_ACTION` (`apps/chat-backend/src/permissoes.ts`, the chat container does not ship api-ts) and
   use `authorizeChat(slug, headers, CHAT_ACTION.X)` in the route (or `hasChatAction`). The test
   `tests/permissoes-do-chat.test.ts` fails if the two lists diverge. In the web app, the key goes into
   `ACAO_DO_CHAT` (`core/components/chat/permissoes-do-atendimento.ts`). See §9.

5. **Test**: add to `apps/api-ts/tests/unit/catalogo-de-acoes.test.ts` who gets the action
   by default (`donosDe("mural.publicar")`) and a route contract test (403 without, 2xx with, and with
   a per-person grant).

## 3. Regression guard

- `apps/api-ts/tests/unit/arquitetura-permissoes.test.ts` fails on any of these in `src/`:
  `role < 15`, `role >= 20`, `role === 8`, `role: {gte: ...}`, `requireWorkspaceWriter`,
  `requireWorkspaceAdmin`, `requireRoleAdmin` or `NIVEL_ADMIN`.
- Legitimate use (not an access check) carries the marker `// permissao-estrutural: <reason>` on the
  line or the line above. Today: admin and Project Manager take part in every system
  (`isParticipanteDeTodoSistema`, level 18 or more, in `utils/workspace.ts`), owner shown in the
  header, dashboard counts, selection of who is notified.
- `apps/chat-backend/tests/arquitetura-permissoes.test.ts` does the same in the chat.
- Whoever edits roles can only GRANT what they themselves have (`findActionErrors`), and does not edit their own
  exceptions. Without this, whoever received "Manage roles" could give themselves "Configure the workspace".

## 4. Sweep (final state)

### apps/api-ts

| Where | Before | Now |
| --- | --- | --- |
| `roles/*` (POST/PATCH/DELETE, transitions) | `requireRoleAdmin` (role >= 18) | `role.manage` (Manager, admin) |
| `roles` GET `/me/`, `/members/`, PUT `/members/:id/` | did not exist | effective actions; per-person exceptions (`role.manage`) |
| `reports/*` (14), `analytics/*` (7) | `requireWorkspaceWriter` (>= 15) | `report.view` (Member, Manager, admin) |
| `entity` POST/PATCH/DELETE | `requireWorkspaceWriter` | `entity.manage` |
| `webhook/*`, `integration/git`, `integration/slack` | `requireWorkspaceWriter` | `integration.manage` |
| `custom-webhook/*` | inline `role < 20` | `workspace.settings` (admin) |
| `ai` providers | `requireWorkspaceWriter` | `ai.config` |
| `ia-requisitos` PATCH configuration | `NIVEL_ADMIN` (20) | `workspace.settings` |
| `invite` (workspace invites) | `requireWorkspaceWriter` | `workspace.invite` |
| `invite` (system invites) | `role < 15` | `member.manage` (Manager, admin). **Member lost it.** |
| `workspace` PATCH/DELETE workspace, storage, printing, reindex search | `role < 20` / writer | `workspace.settings`. **Reindex: Member lost it.** |
| `workspace` members (change, remove, reset password) | `role < 20` | `workspace.members` (admin) |
| `workspace` invites POST/PATCH/DELETE | writer / `role < 15` | `workspace.invite` + per-workspace scope (IDOR fixed in PATCH/DELETE/GET) |
| `workspace` chat-config | `role < 20` | `chat.configurar` (was `chat.administrar`, W38) |
| `workspace` label-sla | `role < 18` | `label.sla` (Manager, admin) |
| `premium` import-jobs | writer | `import.manage` |
| `premium` issue-types/properties | writer | `issue.type.manage` |
| `premium` intakes, deploy-boards | `role < 15` | `project.settings` |
| `premium` bulk-update | `issue.edit.all` | + `issue.priority` if it sends priority, + `state.unrestricted` if it sends a state (the batch skipped the transition matrix) |
| `project` PATCH, archive/restore | `role < 15` | `project.settings` (Member, Manager, admin) |
| `project` DELETE | `role < 20` | `project.delete` (admin) |
| `project` members (duplicated memberModule routes) | `role < 15` | `member.manage` |
| `project` POST (create system) | **none** (any member) | `project.create` (Manager, admin) |
| `project` sync-members | `role < 20` | `workspace.members` |
| `project` list, `members/me` | `role >= 20` | structural: admin and Project Manager (level 18+) take part in every system |
| `state` POST/PATCH/mark-default | `role < 15` | `state.manage` |
| `state` DELETE | `role < 20` | `state.delete` (admin) |
| `label` | `role < 15` | `label.manage` |
| `estimate` | `role < 15` | `estimate.manage` |
| `intake-work-item` PATCH | `role < 5` (anyone) | `intake.review` or `intake.create` + `issue.priority` if it changes priority. **Viewer lost it.** |
| `issue` PATCH | `issue.edit.*` | + `issue.priority` when the priority CHANGES (`isPriorityChange`); the transition now uses the role with exceptions |
| `technical-visit` POST/PATCH/DELETE and links | **only being in the workspace** | `visit.manage` (everyone except Viewer); W08: `visit.manage.all` (Manager, admin) changes technician and date, cancels and deletes, the visit's technician fills in the report. See `.claude/visitas-tecnicas.md` |
| `audit` query/export | `role < 20` | `audit.view` (admin) or instance admin |
| `plugin` install/remove | `role < 20` | `plugin.manage` |
| `portal` accounts | `requireWorkspaceAdmin` | `portal.manage` |
| `page` lock/archive/delete of others | `role >= 20` | `page.manage.all` |
| `page` workspace tree (wiki, W11) | only being in the workspace | `wiki.view` to read, `wiki.edit` to write (see `.claude/wiki.md`) |
| `utils/workspace.ts` | `requireWorkspaceWriter`, `requireWorkspaceAdmin` | removed |
| `utils/workspace.ts` `getProjectOrFail` | admin kept the low system role | admin uses the workspace role |
| `utils/notifications.ts` (notifies Quality) | `role === 8` | structural: chooses who is notified |
| `analytics/advance.ts`, `user`, `workspace` (owner), `instance` | counts / displayed owner | structural |
| `instance/*`, `plugin-registry`, `widget`, `plugin-sdk-gateway`, `registry-access`, `auth` | `isInstanceAdmin` / `isSuperuser` | legitimate: instance god mode, outside the workspace |

### apps/chat-backend

| Where | Before | Now |
| --- | --- | --- |
| `papeis.ts` `ehAtendente` / `listarAtendentes` | `role >= 6` | `chat.atender` (`listAtendentes`) |
| `podeGerenciar` (transfer, reports) | `role >= 15` | fine-grained actions (W38, §9) |
| `ehAdmin` (queue, bot, rating) | `role >= 20` | fine-grained actions (W38, §9) |
| `config-routes.ts` `isWorkspaceAdmin` | own SQL, `role >= 20` | `chat.configurar` |
| `ws-ticket` | **any Plane account, any slug** | `chat.atender` in the workspace |

`papeis.ts` was removed; the source is `src/permissoes.ts` (stored role + per-person exceptions, read
from the shared database).

### apps/web

| Where | Before | Now |
| --- | --- | --- |
| _Roles and permissions_ screen | fixed groups/labels from `@plane/constants`; `ADMIN` only | API catalog; `role.manage`; per-person exceptions section |
| `use-project-role-permissions` | role by level | + per-person exceptions (`/roles/me/`), `canChangePriority` |
| Priority selector (detail, peek, list/kanban, spreadsheet, request) | general edit | disabled without `issue.priority` |
| Agent chat `isManager`/`isAdmin` | `allowPermissions([ADMIN, GESTOR])` / `[ADMIN]` | one action per button (`buildPermissoesDoAtendimento`, W38, §9) |
| Other `allowPermissions([...])` (~hundreds, inherited from Plane) | role by level | action matrix across the whole web app (W44, §10); `allowPermissions` removed from the store |

## 5. New actions in this batch

`issue.priority` (Manager, admin; others by grant), `chat.atender`, `chat.gerenciar`,
`chat.administrar`, `project.create`, `project.delete`, `state.delete`, `estimate.manage`,
`report.view`, `workspace.invite`, `workspace.members`, `workspace.settings`, `role.manage`,
`audit.view`, `page.manage.all`, `label.sla`, `entity.manage`, `visit.manage`, `issue.type.manage`,
`import.manage`, `integration.manage`, `ai.config`, `plugin.manage`, `portal.manage`.

After the batch: `mural.publish` (Manager, admin; home message board, see `.claude/mural.md`) and
`chat.disparo` (Manager, admin; bulk messaging in the chat, see `.claude/chat-disparo.md`).

W15: `ouvidoria.read`, `denuncia.read`, `curriculo.read` and `contato.export` (Manager, admin; see
`.claude/ouvidoria-denuncia-curriculos.md`). The sidebar hides ombudsman and résumés from anyone who
lacks the action (the item's `action` field in `packages/constants/src/workspace.ts`).

W12: `posatendimento.record` (Support, Quality, Manager, admin) and `posatendimento.verify`
(Quality, Manager, admin), see `.claude/pos-atendimento.md`. New helper
`requireWorkspaceAnyAction` (any one of the actions, at workspace scope). The sidebar item's `action`
field accepts `string | string[]` (any one unlocks it).

W35: `issue.require_comment_to_move` ("Must comment before changing the stage", Tickets group,
`project` scope, default ALL roles). It is the first **obligation** action: checked = the person
must comment on the ticket before changing the stage; unchecked = they move without commenting. It does not unlock
anything, so the checked default gives no one extra power (Viewer still cannot move). Per-person
exceptions work both ways: "Deny" exempts the person, "Grant" obliges someone the role
exempts. Admin receives the action like any other; to exempt an admin, use "Deny" in the exception.
The migration `20261009090000_comentar_antes_de_mover` checked the action on every stored role,
including the ones created in the UI (which `mergeNewActions` does not reach). Rule and paths in
`.claude/workflow.md`.

W46: `issue.change_system` ("Change the ticket's system", Tickets group, `project` scope,
default IT and Manager, besides admin; the rest by grant). Route
`POST /workspaces/:slug/projects/:project_id/issues/:issue_id/alterar-sistema/` with
`{ project_id_destino }`: requires the action in the current system (`requireProjectAction`) and, in the destination,
membership with `issue.change_system` or `issue.create` (`requireProjectAnyAction`; admin and Manager
take part in every system). A new action with no conversion migration: the boot (`mergeNewActions`) adds it to the stored
built-in roles. In the web app, the "Change system" button on the ticket detail appears with
`useMyWorkspaceActions(slug).can("issue.change_system")`. Rule and paths in
`apps/api-ts/src/modules/issue/alterar-sistema.*`.

The defaults reproduce the number cutoff each route had (table above), so nothing changes
silently. Member and Manager now have `state.manage`/`project.settings` in the matrix (the backend already
allowed it, by number).

"Infra" and "administrative" (per-user permissions of the service desk) did **not** become actions: their exact meaning
could not be checked in the legacy system (MySQL query blocked). See open items.

## 6. Legacy service desk: department -> role

- Rule versioned in `apps/api-ts/src/utils/papel-do-setor.ts` (tests in
  `tests/unit/papel-do-setor.test.ts`). `scripts/migrate-sac.ts` belongs to the deployment (it is in
  `.gitignore`); the diff for it is in `.claude/patches/w02-migrate-sac.patch`.
- Department without a rule (finance, sales...) -> **Support (6)**. It used to be 10, which does not exist and
  became Quality through rounding.
- **Technician** -> Support (records a visit, opens a request, handles chat). **Representative and
  consultant** -> Viewer (5). All three enter ACTIVE even with an email outside the domain.
  "Technical Support" stays out (they are contacts of the city governments).
- User x system link created with 10 -> the person's level by department.
- Already-migrated databases: `DATABASE_URL=... bun run scripts/fix-papeis-legado.ts` (idempotent,
  `DRY_RUN=true` only reports). With `REATIVAR_CAMPO=true` + `MYSQL_*` variables it reactivates representative,
  consultant and technician who are active in the service desk.

## 7. Open items

1. Representative/consultant: restrict to each one's entities (the legacy system filtered by portfolio).
   Today they see all tickets of the systems they are linked to.
2. Service desk "Infra" and "administrative": confirm what they unlocked and, if it makes sense, create an action.
3. ~~Frontend by level~~: resolved in W44 (§10).
4. Reactivated field accounts use the migration's default password, like the rest: ask them to change it.
5. ~~`@plane/constants` mirroring the catalog~~: deleted in W44; the web app reads only the API.
6. Other `enum`s inherited from Plane in `packages/constants` (auth, issue) were not converted
   (out of scope); `EProjectAction` is already an `as const` object on both sides.
7. `apps/chat-backend`: `bun test` over the whole folder fails because `tests/horario-atendimento.test.ts`
   does `mock.module("@db")` and the mock leaks into the e2e tests. Running each file, all pass.

## 8. Changing someone's role (Settings > Members)

`/workspaces/:slug/members/:pk/` (GET, PATCH, DELETE) addresses the person by **user id**
(`member.id` of the listing), like `reset-password` and `freeze`. Never by the membership `id`.

- `PATCH {role}` writes `workspace_members.role` **and** `workflow_role_id` (the built-in role of the
  same level), propagates to the project links (`syncFuncaoNosProjetos`) and returns the member
  in the listing format, plus `workflow_role: {id, key, name, level}`. A `role` that is not an integer
  answers 400 with `errors: [{path: "role", ...}]`.
- An id that does not belong to a workspace member answers **404** on GET, PATCH and DELETE. Before, the
  `updateMany` matched no one and the route returned 200 without saving: the UI sent the membership id,
  showed the new role and, on reload, every row went back to the old one (W34).
- Service: `apps/api-ts/src/modules/workspace/membro-do-espaco.service.ts`. Contract:
  `tests/contract/troca-de-funcao-do-membro.test.ts` (two people with the same name, listing,
  detail, `/workspace-members/me/`, `/members/me/`, `/roles/me/`). In the web app,
  `core/store/member/workspace/workspace-member.store.test.ts`.

## 9. Chat actions: the module registers its own (W38)

Owner's request: the chat permissions are part of the matrix, but the chat module itself registers them,
and the admin chooses per role who does each thing (e.g. who transfers).

- **Registration**: `apps/api-ts/src/utils/acoes-do-chat.ts` (`ACOES_DO_CHAT`, group "Support
  (chat)", `workspace` scope, with `description`). `ACTION_CATALOG` does `...ACOES_DO_CHAT`: the
  catalog is still one line per action, the Roles screen draws them unchanged.
- **Chat-backend**: `CHAT_ACTION` in `src/permissoes.ts` (same list, checked by a test). Each
  route asks for its own; without it, 403 with a `detail` in Portuguese. The conversation list uses
  `src/visibilidade.ts` (`buildFiltroDaVisibilidade` and `isSessaoVisivel`, one rule shared with the one for
  the W37 transfer).
- **Web**: `core/components/chat/permissoes-do-atendimento.ts` (`buildPermissoesDoAtendimento`,
  `buildAbasDaConfiguracao`) decides the buttons and the configuration tabs by the `can` of
  `useMyWorkspaceActions`.

| Action | Label | Default (besides admin) | What it unlocks |
| --- | --- | --- | --- |
| `chat.atender` | Handle chats | Support, Quality, IT, Member, Manager | connect (WS ticket), appear in the lists, take over, reply, resend |
| `chat.pausar` | Pause conversations | Support, Quality, IT, Member, Manager | pause and resume the conversation and the unanswered-customer alert |
| `chat.encerrar` | End conversations | Support, Quality, IT, Member, Manager | end (REST and WS `agent.close`) |
| `chat.abrir_chamado` | Open a ticket from the conversation | Support, Quality, IT, Member, Manager | `POST .../inbox-issues/from-chat/` (api-ts, together with `intake.create`) and the link in the chat |
| `chat.transferir` | Transfer conversations | Member, Manager | `POST .../sessions/:id/transfer/` |
| `chat.ver_todas` | See other agents' conversations | Member, Manager | others' conversations in the list (including ended ones), manager view, others' calls, original of a deleted message and edited versions |
| `chat.ver_fila` | See the queue and the bot | none | `bot` and `queued` conversations in the list ("Queued" and "Bot" tabs) |
| `chat.relatorios` | See chat reports | Member, Manager | dashboard, live monitor, ratings per agent, due dates, conversations, logs, calls |
| `chat.ver_avaliacao` | See the customer rating | none | the customer's score and comment in the list, in the history, in the transcript (and printout) and in the transfer response; the conversation's "Rating" block (W42) |
| `chat.disparo` | Send bulk messages | Manager | `/disparo/*` |
| `chat.configurar` | Configure the chat | none | bot, menu, queues, flows, hours, holidays, closing, agents, WhatsApp, telephony, integrations link in Useful links, `PATCH /chat-config/` |
| `chat.frases_do_espaco` | Edit the workspace's canned phrases | none | `/config/frases/*` and the Phrases tab |

The defaults reproduce the earlier cutoff (`chat.atender` = OPERAM; `chat.gerenciar` = Member and
Manager; `chat.administrar` = admin only), so nothing changed silently.

**Migration** `apps/api-ts/prisma/migrations/20261009120000_acoes_finas_do_chat` (idempotent),
on every stored role (built-in and created in the UI) and on per-person exceptions:

- `chat.atender` gains `chat.pausar`, `chat.encerrar`, `chat.abrir_chamado` (they came together);
- `chat.gerenciar` becomes `chat.transferir`, `chat.relatorios`, `chat.ver_todas`;
- `chat.administrar` becomes all the chat actions;
- on per-person DENIAL: denying `chat.administrar` becomes denying `chat.ver_fila`, `chat.configurar`,
  `chat.frases_do_espaco` (what only it gave); the other two, as above;
- the legacy ones go away; `known_actions` receives the new keys (otherwise the boot, via `mergeNewActions`,
  would give the action back to the built-in roles it from).

Contract: `apps/api-ts/tests/contract/conversao-das-acoes-do-chat.test.ts` (stores a role with the
legacy ones, runs the file's SQL, reads through the API). Catalog: `tests/unit/acoes-do-chat.test.ts`.
Chat: `tests/permissoes-do-chat-rotas.db.test.ts` (each route refuses without the action and passes with it),
`tests/permissoes-do-chat.e2e.test.ts` (transfer, list, rating, `agent.close`),
`tests/visibilidade-da-lista.test.ts`. Web: `permissoes-do-atendimento.test.ts` and `cabecalho-da-lista.test.ts`
("More actions" menu: manager view by `chat.ver_todas`, dashboard by `chat.relatorios`, settings
by `chat.configurar` or `chat.frases_do_espaco`).

**Seeing the customer rating (W42).** Owner's request: "sometimes we do not want the agent to see
the rating they received, so it does not breed revenge in later conversations". The score came out with
`chat.configurar`; now it has its own action, `chat.ver_avaliacao` (default: admin only). The migration
`apps/api-ts/prisma/migrations/20261009140000_ver_avaliacao_do_chat` (idempotent) gave it to every
role with `chat.configurar` and repeated, in the per-person exceptions, the grant and the denial of
`chat.configurar`: no one gained or lost the score on deploy. `known_actions` does not change: the boot
(`mergeNewActions`) adds the action to the admin's built-in role. The ratings-per-agent report
stays under `chat.relatorios` (requiring both would take the report away from Member and Manager, who
have it by default). On WhatsApp the survey reply no longer becomes a message in the conversation. Contract:
`tests/contract/conversao-da-avaliacao-do-chat.test.ts`; chat: `tests/permissoes-do-chat.e2e.test.ts`
(list, history, transcript, transfer, admin), `tests/zapi-webhook.db.test.ts` and
`tests/avaliacao-do-cliente.test.ts`; web: `permissoes-do-atendimento.test.ts` and
`core/components/print/documents/campos-da-avaliacao.test.ts`.

**Behavior difference** (on purpose): the chat's `GET /dashboard/` checked nothing besides
login; now it requires `chat.relatorios`. Anyone with `chat.ver_todas` (Member and Manager by default) now
sees, in their own list, the conversations assigned to others; before they only saw them through the manager view.

## 10. Web with no fixed role-level list (W44, 2026-10-16)

Owner's request, repeated several times: no screen decision comes from a fixed list of role levels.
Removed from the web app: `PROJECT_VIEW_ROLES`, `PROJECT_WORK_ROLES`, `PROJECT_CONFIG_ROLES`,
`PROJECT_CREATE_ROLES`, `canPerform`, `ROLE_PERMISSIONS`, `project-permissions.ts`, the store's
`allowPermissions` method and the `access: [levels]` of menu and settings items (they became
`action?: string | string[]`; no `action` = every member).

- **Source**: `GET /roles/me/` kept in the permissions store (`fetchMyWorkspaceActions`,
  `canDo`, `canDoInProject`), loaded on workspace entry (`workspace-wrapper`). The
  `useMyWorkspaceActions(slug)` hook exposes `can` and `canInProject`.
- **Being in a system is not a permission**: it still comes from the link (`member_role`, `joinedProjectIds`,
  `getProjectRoleByWorkspaceSlugAndProjectId`). The only use of a level left in the web app: the workspace admin
  enters every system with their level (`getProjectRole`, marked `permissao-estrutural`),
  and lines that display or filter ANOTHER person's level (invitee left out of the lead selector, the admin's
  row in the members list), also marked.
- **Pure rules** (with tests): `core/lib/permissoes/regras-de-chamado.ts` (`isIssueEditAllowed`,
  `isIssueDeleteAllowed`, `isIntakeOnlyOperator`), `acao-efetiva.ts` (`isRequiredActionAllowed`),
  `store/pages/regras-da-pagina.ts`, `inbox/content/edicao-de-solicitacao.ts`,
  `issue-activity/worklog-permitido.ts`, `workspace/settings/member-menu-actions.ts`,
  `project/settings/project-role-editable.ts`, `hooks/extensions-access.ts`.
- **Guard**: `apps/web/core/lib/permissoes/arquitetura-permissoes.test.ts` (role level in
  `apps/web` and `packages/constants/src`, and an action key that does not exist in the catalog).

| Gate | Action |
| --- | --- |
| create ticket (buttons, empty state, quick add, power-k, drafts) | `issue.create` |
| edit ticket (board, list, spreadsheet, calendar, gantt, detail, peek, archive/restore) | `issue.edit.all` or `issue.edit.own` |
| delete ticket | `issue.delete.all`, or creator with `issue.delete.own` |
| create label inline, label settings | `label.manage` |
| triage / edit request | `intake.review` / `intake.review` or owner with `intake.create` |
| cycles / modules / views / pages | `cycle.manage` / `module.manage` / `view.create` / `page.create` (someone else's: `page.manage.all`) |
| system settings: general, features, automations, publish | `project.settings` |
| states / delete state / estimates / members / permissions / delete system | `state.manage` / `state.delete` / `estimate.manage` / `member.manage` / `role.manage` / `project.delete` |
| create system | `project.create` |
| reports and analytics | `report.view` |
| workspace settings (general, storage, email, printing, requirements AI, billing) | `workspace.settings` |
| workspace members / invites | `workspace.members` / `workspace.invite` |
| SLA, export, webhooks and integrations, entities, AI, chat, portal, panels, plugins, audit | `label.sla`, `issue.export`, `integration.manage`, `entity.manage`, `ai.config`, `chat.configurar`, `portal.manage`, `panel.manage`, `plugin.manage`, `audit.view` |
| extensions area (widgets, developer plugins) | `extension.upload` or `plugin.manage` (or instance admin) |
| menu: global requests, visits, chat, drafts | `intake.create`/`intake.review`, `visit.manage`, `chat.atender`, `issue.create` |
| read (your work, archived, cycles and modules in the menu, profile, stickies, favorites, subscribe) | no action: every member |

**New actions**: `issue.export` (default Member; before, only the screen cut it, at level 15) and
`extension.upload` (default IT; the server accepted extensions by number 12). The server now
checks both (`export-issues`, `export-jobs`, `isUploader`). The migration
`20261016120000_acoes_que_a_tela_decidia_por_nivel` gives the action to the UI-created roles with the same
level; the built-in ones receive it at boot. Contract: `acoes-que-a-tela-decidia-por-nivel.test.ts`,
`export-history.test.ts`, `registry-access.test.ts`.

**Behavior changes** (the screen now obeys the same matrix as the server):
Viewer now sees Your work, Archived, Cycles and Modules (read) and can favorite; Quality
no longer sees create/edit cycle and module (the server already refused); IT and Quality no longer see
"enable feature" and automations (`project.settings`); deleting someone else's ticket requires `issue.delete.all`;
creating a label inline goes from admin-only to `label.manage`; deleting/publishing someone else's view goes from admin-only
to `view.create`; Manager now sees Roles and permissions (`role.manage`, which the server already gave them); the
"I only assign roles up to my own level" filter was removed from invites (the server has no such rule).
