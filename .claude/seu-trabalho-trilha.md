# "Your work": activity trail and screen labels

Screen `/:slug/profile/:userId` (tabs Summary, Assigned, Created, Subscribed, Activity).
This document explains what broke in it and where each piece lives today.

## 1. The original defect: the endpoint returned the raw Prisma object

`GET /api/v1/workspaces/:slug/user-activity/:user_id/`
(`apps/api-ts/src/modules/workspace/index.ts`) ran `prisma.issueActivity.findMany`
and returned the result directly. The frontend types the trail in **snake_case**
(`IIssueActivity`, `packages/types/src/issues.ts`), so everything arrived `undefined`
with no error at all. It is the same systemic defect described in the memory
`api-snake-case-contract`.

What the screen was losing:

| Expected field | What arrived | Symptom |
| --- | --- | --- |
| `actor_detail` | nothing | "?" avatar and blank author name on EVERY row |
| `new_value` / `old_value` | `newValue` / `oldValue` | "set the state to" without the state |
| `new_value` of the due date | same | every due date change became "removed the due date" |
| `issue_detail` / `project_detail` | nothing | the ticket link became "a ticket" |
| `workspace_detail` | nothing | the author link pointed to `/undefined/profile/undefined` |
| `total_pages` / `count` | nothing | the "Load more" button on the Activity tab never appeared |

### Where the fix is

`apps/api-ts/src/utils/trilha.ts` — the trail's single serializer:

- `ATIVIDADE_INCLUDE`: brings the ticket (name and `sequence_id`) for the sentence's link.
- `readReferenciasDaTrilha`: loads author and project **in batch**. `IssueActivity` has NO
  relation to `User` or `Project` in the schema (it only stores the ids), so
  resolving row by row would be N+1.
- `serializeAtividade` / `serializeTrilha`: the `IIssueActivity` shape.
- `withoutMarcadorInterno`: Prisma filter that removes internal markers from the trail.

**A new trail field goes here and into the frontend's sentence map** (§3), otherwise the
row shows up blank.

## 2. Internal markers are not user activity

`portal_resposta` (reply to the client dismissed) and `intake_replica` (idempotency
of the replica to the request) exist so the system can find its place again. They have no sentence,
and on screen they came out as a single row with only the avatar. They are left out of the listing by
`withoutMarcadorInterno`.

## 3. Frontend: trail field → sentence

`apps/web/core/components/core/activity-fields.ts` (pure, with a test next to it):

- `readActivityField`: normalizes the field. A row without a field is the ticket creation; the
  estimate is stored with the TYPE in the name (`estimate_points`, `estimate_categories`)
  and points to the same sentence as `estimate_point`.
- `hasFraseDoCampo`: does the sentence map have text for this field?

`apps/web/core/components/core/activity.tsx` keeps the `activityDetails` map (one
strategy per field) and exports `hasActivityMessage`. The screen's two lists
(`profile/overview/activity.tsx` and `profile/activity/activity-list.tsx`) filter by
it: **better not to list than to list blank**.

Sentences that depended on a value the trail does not store:

- `assignees` and `labels` are stored only as "the list changed" (without who joined or
  left). When `old_value` and `new_value` are empty, the sentence becomes "updated the
  assignees" / "updated the labels" instead of "removed the assignee" followed by
  nothing.

## 4. Labels in Portuguese

- **Priority**: the trail and the API store the raw value (`low`, `high`). The label comes from
  `readPriorityTranslationKey` (`packages/constants/src/issue/common.ts`), the single
  source used by the "Tickets by priority" chart and by the trail sentence
  (`PriorityLabel`). The value the API uses does NOT change.
- `issue.priority.none` was created as "Nenhuma": `common.none` is "Nenhum", and
  priority is a feminine noun.
- **State**: `STATE_GROUPS[...].label` (`packages/constants/src/state.ts`) is already in
  Portuguese. "Workload" had two hand-written cases in English ("Not
  started", "Working on") that overrode the label; the "Tickets by state" chart
  used `capitalizeFirstLetter(state_group)`, which returned the raw group.
- "You" and "created"/"Commented" became `common.you`, `activity.created_work_item` and
  `activity.commented` (`packages/i18n/src/locales/{pt-BR,en}/common.json`).

## 5. Tests

- Contract: `apps/api-ts/tests/contract/trilha-do-perfil.test.ts` (author, values,
  ticket/project/workspace, snake_case shape, internal marker excluded).
- Pure: `apps/web/core/components/core/activity-fields.test.ts`.

## 6. Open items (outside this fix)

- The trail still does not record WHO joined or left in `assignees`/`labels`. Recording
  `old_value`/`new_value` + identifier in `apps/api-ts/src/modules/issue/index.ts`
  would make the sentence complete ("added the assignee Fulano").
- `GET .../issues/:id/activities/` (used only by a test) and the ticket's `/history/` feed
  still have their own serialization; when someone touches them, the right place
  is `@utils/trilha`.
- `apps/web/core/components/profile/activity/activity-list.tsx` shows "Avião" as the
  author of the automatic archiving. It is the fork's brand, not English text; whoever
  handles the branding decides the name.
