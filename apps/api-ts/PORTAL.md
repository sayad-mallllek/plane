# Client portal

Public address where the **client** — not the team — opens requests and follows
the ones they opened:

```
https://<host>/portal?workspace=<workspace-slug>
```

The page is served by the API itself (`apps/api-ts/src/modules/portal/pagina.ts`),
outside `/api/v1`, with nothing from Plane alongside it: no sidebar, no board, no
web bundle. Whoever comes in does three things — pick the system, open the
request and see where their requests stand.

## How it works

| Piece                                       | Where                                |
| ------------------------------------------- | ------------------------------------ |
| Page (self-contained HTML)                  | `src/modules/portal/pagina.ts`       |
| Client routes and account administration    | `src/modules/portal/index.ts`        |
| Account, password and granted systems       | `src/modules/portal/conta.ts`        |
| Opening and reading requests                | `src/modules/portal/solicitacoes.ts` |
| Own badge (JWT with `role: "portal"`)       | `src/modules/portal/token.ts`        |
| Status in the client's language             | `src/modules/portal/situacao.ts`     |
| Reply to the client on completion           | `src/modules/portal/resposta.ts`     |
| Cleaning of the rich text the client writes | `src/modules/portal/texto-rico.ts`   |
| Attachments: checking, storage and delivery | `src/modules/portal/anexos.ts`       |
| What the client can do (pure rule)          | `src/modules/portal/regras-do-cliente.ts` |
| Reply, close, reopen and rate               | `src/modules/portal/interacoes.ts`   |
| Conversation (tagged comments)              | `src/modules/portal/conversa.ts`     |
| Rating (portal and team format)             | `src/modules/portal/avaliacao.ts`    |
| Client's technical visits                   | `src/modules/portal/visitas.ts` and `visitas-do-cliente.ts` |
| Accounts in Settings (rule and persistence) | `src/modules/portal/contas-admin.ts` and `contas-admin.service.ts` |

**A portal account is not a Plane user.** It lives in `portal_accounts`, does not
take a seat, does not appear as a member or an assignee, and its token is
rejected by every authenticated route of the product. The link to the entity
(city hall, council) is a field, not a shared identity.

**Access is granted, never assumed.** Without a row in `portal_account_projects`
the account cannot open a request for any project, and the "my tickets" list
comes from `portal_requests` — only what that account opened.

**The request goes into triage**, through the same path as the product's
`POST /inbox-issues/`: it is born in the project's triage state, lands in the
inbox and the team decides. What changes is the origin
(`intake_issues.source = "portal"`) and the fact that there is no user behind
it — `issues.created_by_id` stays null.

## Creating accounts

Through the UI: _Settings > Client portal_ (`apps/web/app/(all)/[workspaceSlug]/(settings)/settings/(workspace)/portal/`).
List with search and filter (active, inactive, all), create, edit, link to the
entity, choose the granted systems, deactivate/reactivate and reset the
password. Whoever enters the screen is whoever has the `portal.manage` action
(admin only by default; per-person grant in _Roles and permissions_).

Through the API, with the same action:

```
GET    /api/v1/workspaces/:slug/portal-accounts/                    → { results, email_enabled }
POST   /api/v1/workspaces/:slug/portal-accounts/                    { name, email, password, entity_id?, project_ids[] }
PATCH  /api/v1/workspaces/:slug/portal-accounts/:id                 { name?, email?, password?, entity_id?, is_active?, project_ids? }
DELETE /api/v1/workspaces/:slug/portal-accounts/:id
POST   /api/v1/workspaces/:slug/portal-accounts/:id/reset-password/ { modo?: "email" | "provisoria" }
```

- A field error comes back as `errors: [{ path, message }]` (`name`, `email`,
  `password`, `entity_id`, `project_ids`, `modo`). A duplicate e-mail is a 409 with
  `path: "email"`.
- `entity_id` and `project_ids` must belong to the workspace.
- Reset password: without `modo`, it sends the link by e-mail when there is SMTP
  (same flow as "forgot my password"; the current password stays valid until the
  client uses the link) and generates a temporary password when there is not.
  `modo: "provisoria"` forces the temporary one: 12 characters without 0/O/1/l/I,
  returned ONCE in the body (`password`), and open sessions are dropped.
  `modo: "email"` without SMTP is a 400.

Or from the server, with the script (also works to change a forgotten password):

```bash
WORKSPACE=quality EMAIL=contato@prefeitura.gov.br SENHA=umaSenhaBoa \
  NOME="Prefeitura de Exemplo" SISTEMAS=SIART,CONTAB \
  DATABASE_URL=postgresql://... bun run scripts/portal-conta.ts

# check what exists
WORKSPACE=quality LISTAR=true DATABASE_URL=postgresql://... bun run scripts/portal-conta.ts
```

`SISTEMAS` accepts an identifier (`SIART`) or a project id; providing it replaces
the whole list, omitting it keeps the one already there.

## Client routes

All under `/portal/api`, authenticated by the portal token (`Authorization:
Bearer`), except `entrar`, `espaco`, `esqueci-senha` and `redefinir-senha`.

| Route                                   | What it does                                               |
| --------------------------------------- | ---------------------------------------------------------- |
| `POST /entrar`                          | e-mail + password → token (10 attempts per IP every 5 min) |
| `POST /esqueci-senha`                   | `{ workspace, email }` → sends the new-password link       |
| `POST /redefinir-senha`                 | `{ workspace, conta, token, senha }` → changes the password |
| `GET /eu`                               | resumes the session stored in the browser                  |
| `GET /sistemas`                         | the projects granted to the account                        |
| `GET /solicitacoes`                     | what the account opened, newest first                      |
| `POST /solicitacoes`                    | opens in the triage of the chosen system                   |
| `GET /solicitacoes/:id`                 | one request of the account                                 |
| `POST /solicitacoes/:id/anexos`         | attaches a file (multipart, field `arquivo`)               |
| `GET /solicitacoes/:id/anexos/:anexoId` | downloads an attachment of the account itself              |
| `POST /solicitacoes/:id/interacoes`     | `{ texto_html }` replies to a request in progress          |
| `POST /solicitacoes/:id/encerrar`       | `{ motivo? }` "I already solved it": goes to Concluído (Completed) |
| `POST /solicitacoes/:id/reabrir`        | `{ motivo }` reopens the completed one (back to Em Análise, i.e. Under Review) |
| `POST /solicitacoes/:id/avaliacao`      | `{ nota_atendimento, expectativa, comentario? }`           |
| `GET /visitas?situacao=`                | visits of the account's entity: `abertas`, `efetivadas`, `vencidas` |
| `GET /visitas/:id`                      | visit report, read-only                                    |

`GET /solicitacoes` and `GET /solicitacoes/:id` bring `resposta` (`{ texto,
respondida_por, respondida_em }`) when the team has already replied, and `null`
otherwise, plus `anexos[]` (`{ id, nome, tipo, tamanho, enviado_em }`),
`interacoes[]` (the conversation: `{ id, autor: cliente|equipe, tipo, nome,
texto_html, enviada_em }`), `avaliacao` (the current one or `null`) and `acoes`
(`{ responder, reabrir, encerrar, avaliar }`: this is where the page draws the
buttons from, and the route checks the same rule before saving).

## The client talks to the request (parity with the old support)

Mirrors the Service Desk of the PHP `suporte/` (`service-desk-envia-mensagem-chamado`,
`service-desk-encerrar-chamado`, `service-desk-enviar-avaliacao`).

| Request status                    | Reply | Close | Reopen | Rate                   |
| --------------------------------- | ----- | ----- | ------ | ---------------------- |
| Triage or in progress             | yes   | yes   | no     | no                     |
| Completed                         | no    | no    | yes    | yes, one per completion |
| Cancelled by the team             | no    | no    | no     | no                     |
| Declined or duplicate in triage   | no    | no    | no     | no                     |

Single rule in `readAcoesDoCliente` (`regras-do-cliente.ts`). Out of turn: 409.

- **Reply**: rich editor identical to the one used when opening, with attachments.
  It becomes a comment on the ticket with `external_source = "portal_cliente"`,
  `external_id = "interacao"`, `access = "EXTERNAL"` and a null `actor_id`. The team
  sees the name "Account (client)" on the comment (`serializeComment` resolves it
  through the request's account). The bell rings for the active assignees; with no
  assignee, for the project's Quality team (`notifyInteracaoDoCliente`). The
  reply's attachment is uploaded with the `interacao` field in the multipart and
  counts toward that reply's limit (5), not the opening's.
- **Close**: the ticket goes to "Concluído" (or the first state of the `completed`
  group), the request is marked as handled (`acompanharSolicitacao`), and the
  team's reply is dismissed (`issue_activities` with `field =
  "portal_resposta"`), so as not to demand a follow-up from someone who said it was
  solved. The optional note goes into the conversation (`external_id =
  "encerramento"`).
- **Reopen**: requires a reason (400 with `path: "motivo"`). The ticket goes back to
  "Em Análise" (the stage where triage puts what it accepted; without it, the first
  `started` state; without any, the project default), the request goes back to
  accepted. The current reply and dismissal get the `portal_resposta_anterior`
  mark and the current rating gets `superseded_at`: the next completion asks for a
  team reply and a client rating again. The history stays visible.
- **Rate**: the two questions of the old support, with the same values:
  expectation (4 Yes, 3 Partially, 2 No, 1 It was not what I needed) and service
  (3 Great, 2 Good, 1 Bad), plus an optional comment. Table `portal_evaluations`.
  With "No" or "Partially" the page suggests reopening.
- The state change made by the client does **not** go through the transition
  matrix (the matrix is per role and the client has no role). It stays in the
  ticket's trail with no author, next to the client's comment.

The team reads the account that opened it and the ratings in the ticket detail
(`apps/web/core/components/portal/portal-do-chamado.tsx`):

```
GET /api/v1/workspaces/:slug/portal-requests/:issue_id/   → { account, evaluations[] }   (issue.view)
```

404 when the ticket did not come from the portal.

## Technical visits in the portal

Read-only and only for the entity stored on the account (`portal_accounts.entity_id`);
an account without an entity sees no visit at all. Same query and same serializer
as the `technical-visit` module (`listVisitas`, `findVisita`, `serializeVisit`),
with the cut of what goes outside in `buildVisitaDoCliente`: report attachments,
contact notes and user ids do not leave.

| Status       | Rule                                                           |
| ------------ | -------------------------------------------------------------- |
| `abertas`    | not completed or cancelled, with no date or from today onward  |
| `efetivadas` | completed                                                      |
| `vencidas`   | not completed or cancelled, scheduled before today             |

Cancelled never appears. Summary and conclusion only go out with the visit in
"Aguardando Assinatura" (Awaiting Signature) or "Concluída" (Completed) (before
that it is a team draft). The page has a print button.

## Talking to support

The portal's "Open request" is already the channel: it is born in triage and
notifies Quality. There is no separate form.

## Forgot my password and session

The link goes by e-mail (configuration in _Settings > E-mail (SMTP)_ or in the
`SMTP_*` variables) and opens the page itself: `/portal/?workspace=&conta=&redefinir=`.
It is valid once, for 60 minutes, and only the hash is stored (`password_reset_tokens`,
`kind = portal`: the Plane token does not work here, nor the other way around). The
response to the request is the same for a registered e-mail or not.

The portal token carries the session version (`portal_accounts.token_updated_at`).
A password changed through the link or by the administrator drops the tokens issued before.

## Formatted text

The "What is going on" box is a real editor — bold, italic, underline, list, link —
and not a `textarea`. It is a `contenteditable` of a few dozen lines inside the page
itself, **not** the product's editor (`packages/editor`): that one is React + TipTap
and would bring a bundle, a build step and the weight of the whole app to a public
page the client opens twice a month.

**The HTML that arrives from the client's browser is worth nothing by itself.** It
goes through `modules/portal/texto-rico`, which works with an allowlist: paragraph,
break, bold, italic, underline, strikethrough, list, quote, code and link (`http`,
`https`, `mailto`, always with `rel="noopener noreferrer nofollow"`) survive. No
attribute passes, `script`/`style`/`iframe` disappear along with their content,
`div` becomes a paragraph and `b`/`i` become `strong`/`em` — which is what the
product's editor understands when the team opens the ticket. The text is cut at
20 thousand characters.

## Attachments

The portal attachment is the **same attachment as the ticket's**: `file_assets` for
the binary (via `@utils/storage`, that is, the configured S3 or the disk) and
`issue_attachments` for the link. The team sees it in the usual attachments panel,
with nothing special for the portal. Rules in `modules/portal/anexos`:

| Limit                    | Value                                   |
| ------------------------ | --------------------------------------- |
| Files per request        | 5                                       |
| Size — video             | 100 MB                                  |
| Size — everything else   | 25 MB                                   |
| Uploads per account      | 20 every 10 minutes (`checkRateLimit`)  |

Accepted: image (png, jpg, gif, webp, heic, bmp), video (mp4, mov, webm, mkv,
3gp), audio (mp3, ogg, wav, m4a), pdf, txt/log/csv and docx/xlsx. **SVG and HTML
are refused on purpose** — they run script in the browser of whoever opens them —,
as are executables, old `.doc`/`.xls` and anything with a macro.

Since the sender is an outside person, three things must tell the same story: the
extension, the type reported by the browser and the **first bytes of the file**.
The stored type is always ours, never the form's, and the download goes out with
`Content-Disposition: attachment` and `nosniff` — nothing the client sends is
served inline on our origin.

A body that is too large is refused **before** being read (`onRequest` in
`modules/portal/index`), and the proxy's `location ~ ^/portal` carries
`client_max_body_size 101M` — the global default of 50M would cut video.

## Reply to the client when the ticket is completed

A ticket that **was born in the portal** cannot be closed silently. On entering a
state of the `completed` group, it appears in the reply queue of whoever works on
it, and the workspace opens the window asking for the follow-up
(`apps/web/core/components/portal/resposta-ao-cliente-modal.tsx`).

**The pending item is derived, not stamped.** Completing happens through many
paths — dragging on the board, changing the state in the detail, in the peek, in
the spreadsheet, through triage, through the triage item, in bulk, through the
API. None of them needs to cooperate: the queue is a query (portal origin +
completed state + no reply + no dismissal), so no path is left out.

**The reply is optional, on purpose.** Refusing completion without a reply would
make the card go back to the previous column by itself and would block bulk
completion and automation. The completion goes through; the follow-up comes after
it and only leaves the queue when someone replies or clicks "complete without
replying" — which is recorded with author and time, and goes to the LGPD (Brazilian
data protection law) trail like any content that leaves the application.

**Where the reply lives, without a new column.** The reply is a comment on the
ticket itself, with `access = "EXTERNAL"` and `external_source = "portal_resposta"` —
from it come the text, who replied and when, and the team reads in the history what
was said outwards. The dismissal is an `issue_activities` with `field = "portal_resposta"`
and `new_value = "dispensada"` (an unknown field draws nothing in the screen's trail).

| Route (Plane badge)                           | What it does                                 |
| --------------------------------------------- | -------------------------------------------- |
| `GET  /workspaces/:slug/portal-answers/pending/`     | what this user needs to reply to      |
| `POST /workspaces/:slug/portal-answers/:issue_id/`   | `{ resposta }` or `{ pular: true, motivo? }` |

## Status shown to the client

Declined and duplicate are the **outcome of triage**, not a ticket state, and that
is why they come before the state is looked at. The rest shows the ticket's real
state (`Em Análise`, `Em Desenvolvimento`, `Concluído`…), with "In triage" while
nobody has decided.

## Database

Migration `20260821120000_portal_do_cliente`: `portal_accounts`,
`portal_account_projects` and `portal_requests`.
Migration `20260922201000_portal_avaliacao_do_cliente`: `portal_evaluations`.

## Tests

- `tests/unit/portal-situacao.test.ts`, `portal-token.test.ts`,
  `portal-pagina.test.ts`, `portal-texto-rico.test.ts`, `portal-anexos.test.ts`,
  `portal-regras-do-cliente.test.ts`, `portal-visitas.test.ts`,
  `portal-contas.test.ts` — run on their own (`bun test tests/unit/portal-`).
- `tests/contract/portal-interacoes.test.ts`, `portal-contas-admin.test.ts` and
  `portal-visitas.test.ts` — API up, with `EMAIL_TRANSPORT=fake`,
  `EMAIL_OUTBOX_DIR`, `SMTP_HOST` and `SMTP_FROM`. The portal login limit (10
  per IP every 5 min) is kept in memory: restart the server between runs.
- `tests/contract/portal-do-cliente.test.ts`,
  `tests/contract/portal-resposta-ao-cliente.test.ts` and
  `tests/contract/portal-anexos.test.ts` — need the API up against the test
  database (see the root README).
