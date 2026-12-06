# chat-backend

Real-time service for Avião: WhatsApp (Z-API) and the native widget in the same
place, with a triage bot, queues, load-based routing, transfer, satisfaction
survey and an audit trail (LGPD, the Brazilian data protection law).

Bun + Elysia + Prisma. Runs on `CHAT_PORT` (default `8002`).

```bash
bun run dev          # with hot reload
bun run start        # production
bun run db:generate  # Prisma client (output in ./generated/prisma)
bun run db:migrate   # applies prisma/sql/*.sql (idempotent)
```

## Database

The service **shares Plane's Postgres** (`DATABASE_URL`); all of its tables are
prefixed `chat_*`. `CHAT_DATABASE_URL` points to a database of its own, if it ever
needs to be separated.

Because it shares the database, `prisma migrate` is **not used**: it would treat
the chat schema as the whole database and drop Plane's tables. Schema changes go
in `prisma/sql/000N_name.sql` and are applied exactly once by
`scripts/migrate.ts`, tracked in `chat_migrations`.

### Tables that are not ours

`projects`, `users`, `workspaces`, `workspace_members`, `entities` and
`entity_contacts` belong to the main API (`apps/api-ts`). The chat reads and writes
them with **raw SQL** (`$queryRaw` / `$executeRaw`), never declaring the model in
the schema here: a second definition of the same table rots at the first api-ts
migration and breaks at runtime without anything here having been touched.

Mind the identifier: the chat's `workspaceId` is the workspace **slug**; Plane's
tables store the **UUID**. The translation is in `workspaceIdDoSlug`
(`src/responsaveis.ts`).

## Client contacts (`entity_contacts`)

The flesh-and-blood people inside the client — in Avião's interface they are called
**Contacts**; in the schema and the contract, `EntityContact` / Responsáveis
(`.claude/CONTRATO_RESPONSAVEIS.md`). It is the same registry that the entity and the
technical visit use, and it is where the chat gets the name of whoever is on the
other side.

### Identification by phone

On the first message from a number, `src/bot/engine.ts` looks the contact up by
`phone_digits` before asking anything:

1. found → the bot confirms by the registry name
   (`BotConfig.confirmContactMessage`, "Are you {name}?") and the session stores
   `chat_sessions.entity_contact_id`;
2. not found → falls back to the name of the chat's `Contact` (the profile that
   WhatsApp sent);
3. neither → the bot asks for the name, as before.

The registry name beats the WhatsApp profile name: "Maria Responsável" instead of
"Zé Celular".

The lookup covers the **ninth digit** variations (`variantesDeTelefone`): WhatsApp
delivers `55 DD 9XXXXXXXX` and the registry inherited from the service desk often
stored `55 DD XXXXXXXX`. Without that, an old client would not be recognized.

If the person answers that they are **not** who we asked about, the link is undone —
the closing redoes it.

### Registration on closing

Closing goes through `POST /workspaces/:slug/sessions/:id/close/` (the screen uses
this one, because the refusal comes back with the reason in `detail`) or through
`agent.close` on the socket (the refusal comes back as `{ type: "error", action:
"session.close" }`). Both go through `closeWithEncerramento` and accept:

```jsonc
{
  "type": "agent.close",
  "session_id": "uuid",
  "entity_id": "uuid", // REQUIRED (or already known from the contact/session): without it, 422
  "motivo": "Dúvida", // label from the BotConfig.closeReasons catalog
  "module_id": "uuid", // feature: module of the system served
  "note": "free text", // note
  "project_id": "uuid", // system served (classification)
  "contact": {
    "contact_id": "uuid", // existing contact chosen in the search
    "name": "John Doe",
    "email": "fulano@x.gov.br",
    "phone": "(67) 99999-0000", // absent → uses the conversation's phone
    "entity_id": "uuid",
    "type_id": "uuid",
  },
}
```

`src/encerramento.ts` writes **before** closing (the closing message goes out right
after and the data must already exist) and `src/responsaveis.ts` decides what to do,
in this order: updates the given `contact_id` → updates the contact already linked
to the session → updates the one with the same phone → only then **creates**. This
is what fulfils "if the client has no record, they go into that registry" without
filling `entity_contacts` with twins at every conversation from the same number.

What is born here is marked with `external_source = 'chat'`.

The chat's `Contact` (`chat_contacts`) **still exists**: it is the conversation
history by phone, not the client's registry. On closing, it follows the name, e-mail
and entity of the saved contact.

## Conversation lifecycle

Details, decisions and the legacy map in `.claude/chat-ciclo-de-vida.md`. Summary:

- **One closing path** (`src/ciclo-de-vida/encerrar.ts`): records how the
  conversation ended (`end_kind`) and, when the client left, the service desk's
  abandonment type (`abandon_type`, 1 to 5).
- **Timers** (`src/timers.ts` calls `src/ciclo-de-vida/*`): inactivity with the bot,
  in the queue and in service (question 1 continues / 99 closes), pause expired
  after 3 days and the end of the WhatsApp day. Phone calls (`channel = "phone"`)
  are left out.
- **Z-API webhook** (`src/webhook/zapi.ts`): optional per-workspace token
  (`chat_provider_config.webhook_token`, in the `Client-Token` header or in
  `?token=`), discarding of messages 2 days old or more, reaction, sticker, contact
  and missed call.
- **Send failure**: the message stays `status = "failed"` with `send_error`, the
  agent receives `message.status` and resends through
  `POST /workspaces/:slug/messages/:id/resend/`.
- **Routes**: `POST .../sessions/:id/close/` (`chat.encerrar`), `pause|resume/`
  (`chat.pausar`), `chamado/` (`chat.abrir_chamado`), `GET .../close-reasons/`
  (`chat.atender`). **Reports** (`chat.relatorios`):
  `GET .../reports/atendimentos/` and `GET .../registros/` (filters `from`, `to`,
  `entity_id`, `project_id`, `motivo`, `attendant_id`).

## Who serves, who chooses and who reads the rating

**The client does not choose an agent.** The widget's pre-chat asks for the name and
the system; the conversation goes into the queue and the weighted distribution
decides. Choosing used to leave the conversation stalled in the inbox of someone who
was busy (or off hours) while the rest of the team was free.

**Permissions: one matrix action per button.** The chat module registers its own
actions in Plane's catalog (`apps/api-ts/src/utils/acoes-do-chat.ts`), and the admin
chooses in _Settings > Roles and permissions_ which roles do each one (and
per-person exceptions). `src/permissoes.ts` repeats the keys (the container does not
carry api-ts; `tests/permissoes-do-chat.test.ts` checks that the lists match) and
reads role + exceptions from the shared database. Missing the action: 403 with a
`detail` in Portuguese.

| Action                  | Default                   | Where it applies                                                                               |
| ----------------------- | ------------------------- | ---------------------------------------------------------------------------------------------- |
| `chat.atender`          | Service and above         | WS ticket, agent lists, take over, reply, resend, composer phrases and one's own (`/frases/`)  |
| `chat.pausar`           | Service and above         | `pause/`, `resume/`, `sla-alert/pause|resume/`                                                 |
| `chat.encerrar`         | Service and above         | `close/` and the WS `agent.close`                                                              |
| `chat.abrir_chamado`    | Service and above         | `chamado/` here and `inbox-issues/from-chat/` in api-ts                                        |
| `chat.transferir`       | Member, Manager           | `transfer/`                                                                                    |
| `chat.ver_todas`        | Member, Manager           | other people's conversations in the list (including closed ones), manager view, other people's calls |
| `chat.ver_fila`         | admin only                | `bot` and `queued` in the list ("Queued" and "Bot" tabs)                                       |
| `chat.relatorios`       | Member, Manager           | `dashboard/`, `monitor/`, `reports/ratings|sla|atendimentos|ligacoes/`, `registros/`           |
| `chat.ver_avaliacao`    | admin only                | the client's rating and comment in the list, in the history, in the transcript and in the `transfer/` response |
| `chat.disparo`          | Manager                   | `/disparo/*`                                                                                   |
| `chat.configurar`       | admin only                | `/config/*` (bot, queue, hours, holidays, agents, telephony)                                   |
| `chat.frases_do_espaco` | admin only                | `/config/frases/*`                                                                             |

The workspace admin receives all of them. `chat.gerenciar` and `chat.administrar` (the
coarse actions from before) are gone: api-ts migration `20261009120000_acoes_finas_do_chat`
converted the saved roles and exceptions (atender gained pausar, encerrar and abrir
chamado; gerenciar became transferir, relatorios and ver todas; administrar, all of them).

**Who sees which conversation in the list** (`src/visibilidade.ts`) is decided by the
matrix: those assigned to oneself, always; colleagues' (including those just
transferred) with `chat.ver_todas`; bot and queue only with `chat.ver_fila`. That is why
someone who sees other people's conversations and transfers one keeps seeing the
conversation, and that is expected.

**The same rule applies outside the list** (`src/acesso-a-sessao.ts`, W43). The routes
that do not carry the workspace in the URL decide by the requested conversation:

| Route | Who gets in |
| --- | --- |
| `GET /sessions/:id/messages/` (history) | the client with the conversation's `?token=`, or the team |
| `POST /sessions/:id/upload/` (attachment) | the client with the conversation's `?token=`, or the team |
| `GET /sessions/by-protocol/:protocol/` (transcript, web's `chat-view/[protocol]`) | only the team, with `chat.atender` in the conversation's workspace (without the list rule) |
| `POST /sessions/:id/rate/` (native form rating) | only the client, with the conversation's `?token=` |
| `POST /workspaces/:slug/sessions/whatsapp/` (start conversation) | `chat.atender` in the workspace |

"The team" is whoever has `chat.atender` in the conversation's workspace AND sees it
through `isSessaoVisivel` (one's own; others' with `chat.ver_todas`; queue and bot with
`chat.ver_fila`). Not signed in: 401; without `chat.atender` there (including an account
from another workspace): 403; a conversation the person cannot see: 404 "Conversation not found.".
The transcript by protocol is the exception: it asks only for `chat.atender` in the
conversation's workspace, without `isSessaoVisivel`, because the protocol arrives through
the "View conversation" link saved in the ticket and whoever handles the ticket (IT,
Quality) reads someone else's conversation. The rating is still cut by `chat.ver_avaliacao`,
and the client's token does not open it.
The rating refuses the team with 403 "Only the client rates the service.": before, the
agent could write or overwrite the rating of their own conversation. On WhatsApp the
rating arrives through the reply to the survey (`handleRatingReply`, `src/rating.ts`),
without going through this route. Media (`GET /media/*`) remains without login: the key is
random and whoever fetches the file is also Z-API, api-ts (ticket attachment) and the page's
`<img>`.
Tests: `tests/acesso-a-sessao.e2e.test.ts`.

**On transfer** (`POST /sessions/:id/transfer/`, `chat.transferir`) only the owner of the
conversation changes: entity, system and responsible person stay on the same row and
reach whoever receives it. The notices come from `src/transferencia.ts`: the receiver gets
`session.transferred`; the one who was serving and the one who transferred get
`session.transferred_out`, and the screen of someone who does not see others' conversations
takes the conversation out of the list right away.

**The rating is a management read.** The client's rating and comment only go to whoever has
`chat.ver_avaliacao` (default: admin only), so the agent does not see the rating they
received and take it out on the client later. The server does not send them to the others
(conversation list, history, transcript and transfer response; `applyVisaoDaAvaliacao`
in `src/sessoes.ts`), and the agent's screen and the transcript print do not show them
either. On WhatsApp, the reply to the survey (the rating and the comment) does not become a
conversation message (`isRespostaDaAvaliacao` in `src/rating.ts`): saved as a message, it
reached the agent through the history, the `message.new` and the new-message notice. The
socket events do not carry the rating (`session.activity` only brings the id).

The per-agent rating report (`reports/ratings/`, a dashboard tab) stays under
`chat.relatorios`: it is a management read, and asking for both actions would take the report
away from Member and Manager, who have it by default. To hide the rating from someone
completely, remove both actions from the role.

Before W42 the rating belonged to `chat.configurar`; api-ts migration `20261009140000_ver_avaliacao_do_chat`
gave `chat.ver_avaliacao` to whoever had `chat.configurar` (role, grant and per-person denial),
so nobody gained or lost the rating on deploy.

**Survey only when there was service.** A conversation closed without anyone having taken it
does not open a satisfaction survey — there is no service to rate. The server decides
(`rating.request`); the client's page never opens the form on its own.

## Phone calls (FreePBX)

Replaces the intranet's "tickets" module: the PBX records every call and it goes into the
**same inbox** as the chat. Full contract and an example dialplan in
`.claude/ligacoes-freepbx.md`.

- A call is a `chat_sessions` with `channel = "phone"` plus the `chat_ligacoes` row
  (call_id, origin, extension, start, end, duration, recording, description, who
  concluded, linked ticket). Protocol, history and reports work with no new screen.
- **Input:** `POST /workspaces/:slug/telefonia/ligacoes/` with the service token
  (`Authorization: Bearer` or `X-Api-Token`). Idempotent by `call_id`: 201 on the first
  send, 200 on resend (updates end, duration and recording).
- The caller is identified by phone (`findResponsavelPorTelefone`, the same lookup as the
  bot); the extension (`chat_ramais`) says whose call it is and the agent is notified by
  the WS (`session.assigned`). A missed call is already closed on entry; with no known
  extension, it waits for someone to take it.
- **Agent** (`chat.atender`): `GET /ligacoes/:id/`, `POST .../assumir/`,
  `POST .../concluir/` (system + description, and the contact when the phone did not
  identify one), `POST .../chamado/` (the front creates the request in api-ts and reports
  which one it was).
- **Configuration** (`chat.configurar`): `/config/telefonia/` (token: only the hash and
  the last 4 characters are stored; extensions).
- **Report** (`chat.relatorios`): `GET /reports/ligacoes/?days=N`, per agent, entity and
  system.
- Client history (conversations + calls): `GET /sessions/:id/historico-do-cliente/`.
  List filterable by type: `GET /sessions/?channel=phone` or `?channel=whatsapp,native`.
- A call stays **outside** the first-response SLA, the inactivity timer and the automatic
  queue (`WITHOUT_PHONE` / `isPhoneSession` in `src/canais.ts`).

Code in `src/ligacoes/` (thin routes → service → DAO) and migration
`prisma/sql/0012_ligacoes.sql`.

## Agent tools and management

Contract, rules and decisions in `.claude/chat-atendente.md`. Code in
`src/atendente/` (pure rules in `*-regras.ts`/files without `.service`, thin routes in
`rotas.ts`) and migration `prisma/sql/0014_atendente.sql`.

- **Canned phrases** of the workspace and of each agent (`owner_user_id` null = the
  workspace's, filled = personal; migration `0017_frases_do_atendente.sql`).
  `GET /workspaces/:slug/frases/` (`chat.atender`) returns the workspace's and one's own,
  each with `escopo` (`espaco` | `pessoal`); the composer splits them into "My phrases" and
  "From the workspace". Whoever serves registers their own in `POST /frases/` and
  changes/deletes in `PATCH|DELETE /frases/:id/`. The workspace's live in `/config/frases/`
  and `POST /config/frases/padrao/` (`chat.frases_do_espaco`). A phrase from another owner
  answers 404 on both routes.
- **Remote access key**: `POST /sessions/:id/chave/` saves a message of type `chave` (bold
  on WhatsApp, copy button in the widget).
- **Without the agent's name**: `without_sender_name: true` in the WS `agent.message` or in
  the key. Off by default; the team still sees who sent it.
- **Client-without-reply alert**: `POST /sessions/:id/sla-alert/pause|resume/` (`chat.pausar`).
  The pause expires in 40 minutes; the `alert.sla` goes only to the agent.
- **Registration during the service**: `GET|PATCH /sessions/:id/cadastro/`
  (entity, system and responsible person; errors come back in `errors[].path`).
- **Client technical data** (`client_info`): the widget accepts `?versao=`,
  `?computador=`, `?navegador=`, `?so=`, `?resolucao=`, `?motivo=` or
  `?info={json}` and sends it in the `POST /sessions/`.
- **WhatsApp from the responsible person**: `POST /sessions/whatsapp/responsavel/`
  (`409` with `session_id` when the number already has an open conversation).
- **Profile photo**: the webhook copies the WhatsApp photo to storage
  (`responsaveis/<id>.jpg`) and saves the address in `entity_contacts.photo`, every
  30 days. The base of the address is `CHAT_PUBLIC_URL` (default `/chat-api`).
- **Holidays**: `GET|PUT /config/feriados/` (saving: `chat.configurar`); on a holiday `isWithinBusinessHours` is false.
- **Manager view** (`chat.ver_todas`): `GET /gerenciador/` with `attendant_id`,
  `entity_id`, `project_id`, `from`, `to`, `q`, `channel`, `status`, `page`, `per_page`.
- **Live monitor** (`chat.relatorios`): `GET /monitor/`.

## Bulk messaging

Contract, rules and decisions in `.claude/chat-disparo.md`. Code in `src/disparo/`
(`regras.ts` pure, `dao.ts`, `service.ts`, `worker.ts`, `routes.ts`) and migration
`prisma/sql/0016_disparo.sql`. Every route requires `chat.disparo` (Manager and admin by default).

- **Messages**: `GET|POST /workspaces/:slug/disparo/mensagens/`, `PATCH|DELETE .../mensagens/:id/`
  (multipart: `titulo`, `texto`, `arquivo` image or PDF up to 10 MB, `remover_arquivo`).
- **Preview**: `POST .../disparo/previa/` with `entity_type`, `entity_id`, `project_id`
  (all optional) returns `{ total, without_telefone, repetidos }`.
- **Send**: `POST .../mensagens/:id/enviar/` creates the run and one item per phone and
  answers right away (201). Whoever sends is the worker, inside the process.
- **History**: `GET .../disparo/execucoes/[?mensagem_id=]`, `GET .../execucoes/:id/[?status=]`
  (detail per phone) and `POST .../execucoes/:id/cancelar/`.
- **WhatsApp Status**: `POST .../mensagens/:id/status/` (only a message with an image).
- **Z-API queue**: `GET .../disparo/fila-zapi/`.
- **Rate**: `GET|PUT .../disparo/config/` (`mensagens_por_minuto`, 1 to 60, default 20).

Without `CHAT_PUBLIC_URL`, the file goes to Z-API as base64; with it, through the public URL.

## Agent presence (the connection is born at login)

Being online in the chat means having at least one live agent WebSocket in the hub
(`ws/hub.ts`, `connectedUserIds`), and that is what `presence.availableAttendants`
queries to distribute the queue. That socket was only born inside the chat screen:
whoever never opened the screen stayed offline all day, and the service waited for
people who were working right next door. Now Plane opens the connection as soon as the
person enters the workspace, for whoever has `chat.atender`
(`usePresencaDoAtendente`, mounted in the workspace wrapper, asks the same action
that the `ws-ticket` requires). The connection itself is the module
`components/chat/conexao-do-atendente.ts`, the SAME one the chat screen uses, with the
same ticket from `/workspaces/:slug/ws-ticket/`, the same ping reply and a
reconnection that doubles the wait up to 30s.

This does not touch who is SENT OUT: the agent's invisible status
(`chat_attendant_status`) and the workspace's service hours keep deciding on the server,
inside `availableAttendants` and `isWithinBusinessHours`. Presence only says that the
person is in the system.

Being online without being in the chat created a new problem: the conversation arrives and
nobody sees it. `message.new` is delivered to whoever has the conversation OPEN, so someone
on another screen received nothing. That is why the server sends, to the sockets of the
conversation's agent, two lean notices (`aviso-do-atendente.ts`):

- `session.assigned` and `session.transferred` now carry `client_name`;
- `session.client_message` (new) carries `session_id`, `client_name` and a summary of the
  message, without the full content of the conversation.

Outside the chat screen they become a notice that stays on screen until closed, with sound,
a shortcut to `/<slug>/chat/` and, when the browser permission has already been granted, a
system notification. The permission is never requested when Plane opens: the question
without context is refused and then cannot be asked again. Whoever asks is the chat screen.

## Tests

Run **file by file**: the `mock.module("@db")` in
`tests/horario-atendimento.test.ts` leaks when the folder runs whole.

The e2e tests hit a **running** instance (`CHAT_URL`) connected to the **same
database** as the suite, and identification by phone requires Plane's tables
(`workspaces`, `entities`, `entity_contacts`) in the same place as the `chat_*` ones.
A database just for this avoids clashing with whoever is running the api-ts tests:

```bash
createdb plane_chat_test   # or: psql -c 'CREATE DATABASE plane_chat_test'
export DATABASE_URL=postgresql://plane:plane@localhost:5442/plane_chat_test

cd ../api-ts && bunx prisma migrate deploy && bun run scripts/seed.ts
cd ../chat-backend && bun run scripts/migrate.ts

CHAT_PORT=8012 JWT_SECRET=plane-jwt-secret bun run start &
CHAT_URL=http://localhost:8012 JWT_SECRET=plane-jwt-secret bun test
```

`JWT_SECRET` must be the **same** on both: the server and the suite have different
defaults, and without aligning them the WebSocket ticket comes back 401.

Each test uses a workspace with a random slug and cleans up what it created
(`tests/helpers/harness.ts`), including the Plane workspace when it creates it.
