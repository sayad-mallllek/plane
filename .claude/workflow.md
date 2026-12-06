# Ticket flow: comment before changing the stage

Product owner request: nobody moves a ticket without leaving a record of
why. Since W35 this is a per-role PERMISSION: "Must comment before changing
the stage" (`issue.require_comment_to_move`, Tickets group in _Settings >
Roles and permissions_). When checked, the person must comment first; when unchecked, they do not need to. It is not a modal or an extra field: the person only needs to have **commented on the
ticket AFTER the last stage change** (or after creation, if it never
changed).

## The rule

`isMovimentacaoLiberada({ultimaMudancaDeEtapaEm, ultimoComentarioDoUsuarioEm, criadoEm})`
em `apps/api-ts/src/modules/issue/movimentacao.rules.ts` (pure function).

- Reference = last activity with `field = "state"` in `issue_activities`; if there is
  none, the ticket creation.
- Allows only if the last comment **by the person themselves** (`issue_comments.actor_id`,
  not deleted) is **strictly after** the reference. The comment that allowed
  one change does not allow the next one.
- Refusal: **400** with `{ detail, errors: [{ path: "state_id", message: "Comment on the ticket before changing the stage." }] }`.

## Who must comment

`isComentarioExigido({credencial, role})` (same file): only requires it when both
conditions hold.

- Credential `"sessao"` (people on screen). `"chave-de-api"` is always exempt.
- The person's effective role IN THE TICKET'S SYSTEM has the action
  `issue.require_comment_to_move`. It is the same `role` the route already resolved to
  check editing (`requireOwnOrAll` on PATCH, `requireProjectAction` on bulk), with
  per-person exceptions applied: "Deny" exempts the person, "Grant" obliges
  whoever the role exempts.
- The action comes checked for all roles (and the migration
  `20261009090000_comentar_antes_de_mover` checked the ones already saved, including those
  created in the UI). Nothing changes until someone unchecks it.

Layers: `movimentacao.dao.ts` reads the three milestones, `movimentacao.service.ts`
(`requireComentarioAntesDeMover({issueIds, userId, credencial, role})`) applies
the rule to one or several tickets; with the action unchecked it does not even query the database. The
caller passes only the tickets that actually CHANGE stage: a PATCH with the same
`state_id` (the form resends everything) is not a move.

## Where it applies

| Path | Route | Applies? |
| --- | --- | --- |
| Drag on the board, card stage selector | `PATCH .../issues/:id/` | yes, if the role has the action |
| Stage selector on the ticket page/peek | `PATCH .../issues/:id/` | yes, if the role has the action |
| Complete from home (Tasks checkbox) | `PATCH .../issues/:id/` | yes, if the role has the action |
| Bulk action | `POST .../issues/bulk-update/` | yes, if the role has the action; one ticket without a comment rejects the whole batch |
| Create the ticket (already in a stage) | `POST .../issues/` | no |
| Accept/decline in triage | `PATCH .../inbox-issues/:id/` | no |
| Ticket opened via chat, client portal | own routes | no |
| Script or integration with `X-Api-Key` | any | no |

The person vs. script distinction comes from `authPlugin` (`@middleware/auth`): besides
`user`, it provides `credencial`, either `"sessao"` (cookie or Bearer, people on screen) or
`"chave-de-api"` (`X-Api-Key`). The old contract tests use an API key and
so they keep moving without commenting; this rule's test
(`tests/contract/comentario-antes-de-mover.test.ts`) authenticates via session. Checking and
unchecking per role and per person: `tests/contract/permissao-comentar-antes-de-mover.test.ts`.

## On screen

- Board (drag): the store undoes the optimistic change and the card returns to the
  previous column; the toast shows the API `detail` (`use-group-dragndrop.ts`).
- Card stage selector (`all-properties.tsx`): same toast.
- Ticket page and peek: `IssueStateField` shows the message next to the
  selector (via `onFieldError` of `TIssueOperations.update`) in addition to the toast.
- Home: the "Ticket not completed" toast shows the `detail`.
