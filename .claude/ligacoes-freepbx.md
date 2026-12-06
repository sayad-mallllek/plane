# FreePBX call logging

Date: 2026-09-22 · Worker W06. Replaces the legacy intranet's "tickets" module: the
tickets die and become part of the service. FreePBX calls a chat API that
records the call; the agent only marks who it was (if the phone did not identify them),
which system they wanted support for and a descriptive text. From the call, they can open
a ticket.

## 1. Model

```
chat_sessions (channel = "phone")        ← inbox, protocol, history, reports
   └─ chat_ligacoes (1:1, session_id)    ← PBX data + conclusion + linked ticket
chat_telefonia_config (per workspace)    ← SHA-256 hash of the token + last 4 characters
chat_ramais (workspace, extension → user_id)    ← whose call is answered on the extension
```

- `chat_ligacoes.call_id` is unique per workspace (`workspace_id` = slug): this is what makes
  the intake idempotent.
- The system served is kept in `chat_sessions.project_id/identifier/name` (the same field
  as the conversation). Who called is kept in `chat_sessions.entity_contact_id` (Contact persons,
  `entity_contacts`) and `client_name`/`client_phone`.
- The linked ticket is kept in `chat_ligacoes.ticket_kind` (`intake`/`issue`),
  `ticket_id`, `ticket_project_id`, `ticket_label` (`SIST-42`). No FK: `issues` belongs to
  api-ts.
- Migration: `apps/chat-backend/prisma/sql/0012_ligacoes.sql` (also creates the index
  `chat_sessions(workspace_id, channel)`).

### State in which the call enters (`src/ligacoes/situacao-inicial.ts`)

| PBX status    | Known extension                     | State                                                        |
| ------------- | ----------------------------------- | ------------------------------------------------------------ |
| `answered`    | yes (and the person has `chat.atender`) | `active`, with the extension's agent                     |
| `answered`    | no                                  | `queued`, no agent (waits for "Take over")                   |
| `missed`      | any                                 | `closed` (end = `ended_at` or now); keeps the extension's owner |

A call does **not** enter: first-response SLA (`reports.ts slaReport` and the alert
in `timers.ts checkSla`), inactivity timer (`checkIdle`) and automatic queue
(`routeQueuedSession` / `drainQueuesForWorkspace`). All through `WITHOUT_PHONE` /
`isPhoneSession` in `src/canais.ts`. On taking over, the "so-and-so joined the
service" notice to the client is not sent (there is no client on the other side); the
internal event still happens.

## 2. API contract (chat-backend)

Base: the same as the chat (`/chat-api` behind nginx; `http://localhost:8002` in dev).
Validation errors: `400 { detail, errors: [{ path, message }] }`, with `path` as the
form field name (`descricao`, `ramais[1].extension`).

### 2.1 PBX intake

`POST /workspaces/:slug/telefonia/ligacoes/`

Authentication: `Authorization: Bearer <token>` **or** `X-Api-Token: <token>`. Missing,
wrong or revoked token: `401 { detail: "Invalid service token." }`.

| Field           | Type                                                                                 | Required | Note                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------ | -------- | --------------------------------------------------------------------------------------------------------------- |
| `call_id`       | string (up to 128)                                                                   | yes      | Asterisk `UNIQUEID`/`linkedid`. Same value = same call.                                                         |
| `caller`        | string                                                                               | no       | Origin number, in any format. Matched with `entity_contacts.phone_digits` (with and without country code and ninth digit). |
| `extension`     | string/number                                                                        | no       | Extension that answered (or rang).                                                                              |
| `started_at`    | ISO 8601, `YYYY-MM-DD HH:MM:SS` or epoch in seconds                                  | no       | Prefer epoch (`${CDR(start,u)}`): the format without a time zone is read in the chat server's time zone.        |
| `ended_at`      | same                                                                                 | no       |                                                                                                                 |
| `duration_sec`  | integer ≥ 0                                                                          | no       | `billsec`.                                                                                                      |
| `recording_url` | http(s) URL                                                                          | no       | Link to listen to the recording (the chat does not copy the file).                                              |
| `status`        | `answered`/`missed` or CDR disposition (`ANSWERED`, `NO ANSWER`, `BUSY`, `FAILED`)   | no       | Default `answered`.                                                                                             |

Responses:

- `201` first send of the `call_id`: creates the session + call, records the event "Call
  received from X on extension Y." and, if there is an agent, sends `session.assigned` to them
  over WS.
- `200` resend of the same `call_id`: updates **only** `ended_at`, `duration_sec` and
  `recording_url` (the ones that come in). Two simultaneous sends hit the unique index and the
  second becomes an update.

Body of both: `{ session: <serialized session>, ligacao: <call> }`.

```jsonc
// ligacao
{
  "id": "uuid",
  "session_id": "uuid",
  "call_id": "1695390000.123",
  "caller": "(67) 98881-0001",
  "extension": "201",
  "status": "answered",
  "started_at": "2026-09-22T13:00:00.000Z",
  "ended_at": null,
  "duration_sec": null,
  "recording_url": null,
  "descricao": null,
  "concluded_by_id": null,
  "concluded_at": null,
  "ticket_kind": null,
  "ticket_id": null,
  "ticket_project_id": null,
  "ticket_label": null,
  "created_at": "...",
}
```

### 2.2 Agent (`chat.atender`)

Visibility is the same as the conversation list: whoever has `chat.ver_todas` sees all;
the others, their own and those without an agent. Another person's call answers 404.

| Route                                                             | Body                                      | Response                                                                           |
| ----------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `GET /workspaces/:slug/ligacoes/:sessionId/`                      |                                           | `{ session, ligacao, responsavel }` (`responsavel` carries `entity_id`/`entity_name`) |
| `POST .../assumir/`                                               |                                           | detail; `409` if it already belongs to someone else or is closed                   |
| `POST .../concluir/`                                              | `{ project_id, descricao, contact? }`     | detail; `409` if already concluded                                                 |
| `POST .../chamado/`                                               | `{ kind: "intake" \| "issue", issue_id }` | detail; `404` if the ticket is not in the workspace                                |
| `GET /workspaces/:slug/sessions/:sessionId/historico-do-cliente/` |                                           | `{ results: [session + attendant_name + ligacao] }`, up to 50, newest first        |

Conclude:

- `project_id` (system) and `descricao` are required.
- `contact` is required only when the phone did not identify anyone
  (`entity_contact_id` null). Same shape as `agent.close`: `{ contact_id }` for an
  existing contact, or `{ name, email?, phone?, entity_id?, type_id? }` to register
  (goes through `registrarEncerramento` → `salvarResponsavel`).
- It closes the session (`closed_at` keeps that of a missed call), records who concluded and
  when, and the event "Call concluded by So-and-so.". A call without an agent becomes
  the concluder's.

Ticket: the front end creates the request through the route that already exists in api-ts
(`POST /api/workspaces/:slug/projects/:project_id/inbox-issues/`, with `name`,
`description_html` and `entity_id` already filled in) and then calls `.../chamado/` with the id
returned. The chat checks that the issue exists in the workspace and stores the number
`IDENTIFIER-sequential`.

List: `GET /workspaces/:slug/sessions/?channel=phone` (calls) or
`?channel=whatsapp,native` (conversations). An unknown channel is ignored.

### 2.3 Configuration (`chat.configurar`)

| Route                                              | Body                                   | Response                                                                                                  |
| -------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /workspaces/:slug/config/telefonia/`          |                                        | `{ has_token, token_last4, updated_at, ramais: [{ id, extension, user_id, name }] }`                      |
| `POST /workspaces/:slug/config/telefonia/token/`   |                                        | `201 { token, token_last4 }`. The token only appears here; the previous one stops working.                |
| `DELETE /workspaces/:slug/config/telefonia/token/` |                                        | `{ has_token: false }`                                                                                    |
| `PUT /workspaces/:slug/config/telefonia/ramais/`   | `{ ramais: [{ extension, user_id }] }` | configuration; the list is REPLACED. An empty/duplicate extension and a person without `chat.atender` come back in `errors`. |

### 2.4 Report (`chat.relatorios`)

`GET /workspaces/:slug/reports/ligacoes/?days=30` (1 to 365):

```jsonc
{
  "days": 30,
  "total": 12,
  "answered": 10,
  "missed": 2,
  "concluded": 9,
  "by_attendant": [{ "id": "uuid", "name": "Ana", "count": 7, "missed": 1 }],
  "by_entity": [{ "id": "uuid", "name": "City Hall X", "count": 5 }],
  "by_system": [{ "id": "uuid", "name": "SIART", "count": 6 }],
}
```

Rows without agent/entity/system come with `id: null` and the name "No …".

## 3. FreePBX configuration example

1. In Avião: Service → Settings → **Telephony**. Generate the token, copy the
   address and register the extensions (extension → agent).
2. In FreePBX, in `/etc/asterisk/extensions_custom.conf`, a _hangup handler_ on the inbound
   routes sends the call when it ends (then `Apply Config`):

```ini
; Every call that comes in through the inbound routes gets the hangup handler.
[from-pstn-custom]
exten => _X.,1,Set(CHANNEL(hangup_handler_push)=aviao-ligacao,s,1)

[aviao-ligacao]
exten => s,1,NoOp(Aviao: registrando ${UNIQUEID})
 ; Extension that answered: "PJSIP/201-0000001a" -> "201".
 same => n,Set(RAMAL=${CUT(CUT(CDR(dstchannel),/,2),-,1)})
 same => n,Set(STATUS=${IF($["${CDR(disposition)}" = "ANSWERED"]?answered:missed)})
 ; Adjust to where the recordings are published (UCP, nginx, etc.). Empty = no recording.
 same => n,Set(GRAVACAO=${IF($["${MIXMONITOR_FILENAME}" = ""]?:https://pbx.exemplo.gov.br/gravacoes/${CUT(MIXMONITOR_FILENAME,/,-1)})})
 same => n,System(curl -s -m 5 -X POST \
     -H "X-Api-Token: pbx_COLE_O_TOKEN_AQUI" -H "Content-Type: application/json" \
     -d '{"call_id":"${UNIQUEID}","caller":"${CALLERID(num)}","extension":"${RAMAL}","started_at":${CDR(start,u)},"ended_at":${EPOCH},"duration_sec":${CDR(billsec)},"recording_url":"${GRAVACAO}","status":"${STATUS}"}' \
     https://aviao.exemplo.gov.br/chat-api/workspaces/quality/telefonia/ligacoes/ &)
 same => n,Return()
```

- `System(... &)` runs in the background: the PBX does not wait for Avião to answer.
- To notify the agent **while** the call is still in progress, also send a
  POST at pickup (for example, in a `Dial` macro with the `U()` option), with only
  `call_id`, `caller`, `extension` and `started_at`. The hangup POST, with the same
  `call_id`, fills in end, duration and recording (answers 200).
- Manual test:

```bash
curl -i -X POST https://aviao.exemplo.gov.br/chat-api/workspaces/quality/telefonia/ligacoes/ \
  -H "Authorization: Bearer pbx_..." -H "Content-Type: application/json" \
  -d '{"call_id":"teste-1","caller":"67999990000","extension":"201","status":"answered"}'
```

## 4. Frontend (`apps/web`)

New files in `core/components/chat/ligacoes/`:

- `painel-da-ligacao.tsx`: PBX data (recording with player), who called, "Take over
  call", conclusion form (system, contact when not identified,
  description, errors going back to the field) and "Open ticket" (creates the request in
  api-ts with `entity_id` and links it).
- `historico-do-cliente.tsx`: conversations and calls of the same person, in the side panel
  of any service.
- `config-de-telefonia.tsx`: **Telephony** tab of the chat settings (only with
  `chat.configurar`): address, token (shown once) and extensions.
- `relatorio-de-ligacoes.tsx`: in the service dashboard.
- `filtro-de-canal.tsx`: All / Conversations / Calls filter and the "Call" mark in the
  list.
- `ligacao-helpers.ts` (+ test), `use-ligacoes.ts` (SWR), `services/ligacoes.service.ts`.

`attendant-app.tsx` changed minimally: filter by type, mark in the list, panel when the
channel is `phone`, history in the side panel; for a call, the message composer and the chat's
"Take over"/"Close" buttons disappear (the actions are in the panel).
`chat.service.ts` gained `chatRequest` (reused by the calls service) and the
`canal` parameter in `listSessions`.

## 5. Decisions and pending items

- **No new action in the matrix.** Receive/take over/conclude = `chat.atender`; configure =
  `chat.configurar`; report = `chat.relatorios` (they were `chat.administrar`/`chat.gerenciar`
  until W38, see `.claude/permissoes-v2.md` §9). The PBX is not a person: it comes in through the
  workspace's service token.
- **A call with an unknown extension stays `queued`**: by the list rule, only whoever has
  `chat.ver_fila` sees the queue. An ordinary agent only sees it if they open it from the history. If
  operations want any agent to see calls with no owner, change the list rule
  for the `phone` channel.
- **A missed call keeps the extension's owner** (it shows in their closed ones, to call back).
- The client history shows only the summary (channel, system, agent, description), not
  the conversation contents, for any agent.
- Pending: `modal-de-encerramento.tsx` has the same contact search as
  `ligacoes/seletor-de-contato.tsx`. It was not swapped so as not to collide with W04, which
  touches closing; swap it when both are in `preview`.
- Pending: `resolveProject` in `src/index.ts` and `findProjetoDoEspaco` in the DAO run the
  same query; unify when `index.ts` is free of parallel work.
- Pending: `src/responsaveis.ts` still uses Portuguese verbs (`buscar*`, `salvar*`,
  `atualizar*`); rename together with the bot when there is no other worker on the chat.
- Pending: WS `agent.close` on a `phone` session would still go through conversation
  closing (message + survey). The screen does not offer that button for a call.
