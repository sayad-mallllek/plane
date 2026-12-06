# Chat: conversation lifecycle (W04)

Date: 2026-09-22 · Worker W04. Covers classified closing, abandonment, inactivity, pause, end of
day, Z-API webhook, send failure, ticket opened from the conversation and service reports.
Legacy consulted: `siteintranet/intranet/` (`popChatAt_encerrachat.php`, `popChatAt_fimchatmot.php`,
`sac_chat_regrasupdate.php`, `chatger/buscaCliAbandonouResp.php`, `zapi/menuRetomarAtendimento.php`,
`zapi/cron.php`, `zapi/receber.php`, `popChatAt_pausachat.php`, `popChatAt_abrechamCria.php`,
`relatorio/chatSemanal*`, `relatorioChatAbandSiste`, `relatorioChatAtendimento`).

## 1. Map

```
apps/chat-backend/src/
  ciclo-de-vida/
    abandono.ts            TIPO_ABANDONO (1..5 from the service desk), CAUSA_DO_FIM, classifyAbandono, isAbandonado
    encerrar.ts            closeAtendimento: the ONLY closing path (agent, client,
                           bot, inactivity, expired pause, end of day)
    encerramento-regras.ts parseCatalogoDeMotivos, validateEncerramento (entity required)
    inatividade(-regras).ts  bot/queue (asks and closes in 10+10 min) and in service (1/99)
    pausa(-regras).ts      pause, resume, expire after 3 days (abandonment 4)
    fim-do-dia(-regras).ts cut at the configured time or at the end of business hours, in the company time zone
    rotas.ts               agent REST (chat.encerrar, chat.pausar, chat.abrir_chamado, chat.atender)
  encerramento.ts          closeWithEncerramento: validates, saves classification and registration, closes
  chamado.ts               linkChamado: only accepts a ticket with external_id = session id
  outbound.ts              send failure (status failed + send_error) and resendMessage
  webhook/regras.ts        isWebhookAutorizado, isMensagemAntiga (2 days)
  webhook/zapi.ts          webhook route (moved out of index.ts)
  relatorios/atendimentos.ts  aggregateAtendimentos (pure), readPeriodo, buildFiltroDosRegistros
  relatorios/rotas.ts      panel, reports and records (chat.relatorios)
  acesso.ts                authorizeChat: REST guard by the action matrix
  sequencia.ts             runInSequence: timers close one at a time (Z-API limit)
  prisma/sql/0013_ciclo_de_vida.sql

apps/api-ts/src/
  modules/chat-chamado/    POST /workspaces/:slug/projects/:pid/inbox-issues/from-chat/
  utils/intake.ts          createSolicitacao: single source of POST /inbox-issues/ and of the chat
                           findErrosDaSolicitacao: system module and workspace entity (422 on the field)

apps/web/core/
  components/chat/modal-de-encerramento.tsx  entity, reason, feature, note
  components/solicitacao/modal-de-solicitacao.tsx  system, title, module, entity, rich
                                             addendum, stalled client; the same modal from the conversation
                                             (from-chat) and from the "New request" button (standalone)
  components/solicitacao/bloco-da-wiki.tsx   "In the wiki" below the addendum: Quality wiki
                                             pages similar to title + addendum (600 ms,
                                             3+ words) and the "Suggest solution" button (Quality
                                             AI); see note below
  components/chat/acoes-da-conversa.tsx      Ticket / ticket link, Pause/Resume, FalhaDeEnvio
  components/chat/relatorios-de-atendimento.tsx  reports + records + printing (in the panel)
  components/chat/aba-de-encerramento.tsx    config: reasons, 1/99 question, end of day
  hooks/use-chat-atendimento.ts              SWR: reasons, modules, report, records
```

## 2. New columns (0013)

`chat_sessions`: `entity_id`, `close_reason` (reason label, text, so history does not change
when the catalog changes), `close_module_id` + `close_module_name` (feature = system
module), `close_note`, `end_kind`, `abandon_type` (1..5), `paused_at`, `issue_id`,
`issue_project_id`, `issue_label`. `chat_messages.send_error`. `chat_bot_config`: `close_reasons`
(catalog `[{key,label}]`, default Access, Question, Fix, Improvement, Password),
`active_idle_prompt_message`, `end_of_day_enabled` (default **false**), `end_of_day_time`,
`end_of_day_message`. `chat_provider_config.webhook_token`.

The migration fills in the service desk history from `flow_state.legacy` (reason from
`serviceType`, note, `end_kind`). The service desk did not store the abandonment TYPE: those conversations stay
`end_kind = "abandono"` and `abandon_type` null ("Not informed" in the report). 
`scripts/migrate-sac-chat.ts` now writes the same columns in later imports.

## 3. Rules

**How it ended** (`end_kind` = cause): `atendente`, `cliente` (answered 99), `cliente_saiu`
(closed the site chat), `inatividade`, `pausa_vencida`, `fim_do_dia`, `robo`, `abandono` (service desk).

**Abandonment type** (`classifyAbandono`), only for `cliente_saiu`, `inatividade` and `pausa_vencida`:

| Situation at the end                       | Type                  |
| ------------------------------------------ | --------------------- |
| status `bot` or `queued`                   | 3 In the waiting queue |
| in service, agent never wrote              | 2 Before starting     |
| client closed the chat with the conversation underway | 1 During the conversation |
| pause exceeded 3 days                      | 4 Did not return from the pause |
| silence after the inactivity question      | 5 Inactivity          |

Finished vs. abandoned: abandoned = `abandon_type` filled OR `end_kind = "abandono"`.

**Closing by the agent**: entity required. The one given applies, or the session's, or that of the
identified/chosen contact. Reason, if given, must be in the catalog. Feature must be a
module of the system being served. Nothing is saved if validation refuses. The screen also requires the reason.

**Inactivity in service**: agent's last word more than 10 min ago → bot asks
(`active_idle_prompt_message`). 1 continues (notice to the agent), 99 closes (`end_kind = cliente`,
not abandonment), anything else repeats the question (the message reaches the agent). No reply in another
10 min → abandonment 5. The agent writing again resets the question. Applies to WhatsApp and site
chat. A call (`channel = "phone"`, W06) is outside all timers.

**End of day**: off by default (turned on in Settings > Closing). Cut = configured time or, if empty, the end of the
last interval of the day's business hours. WhatsApp only, only what was
opened BEFORE today's cut: idempotent without keeping state, and restarting repeats nothing.

**Pause**: makes sense even with the widget on WebSocket. The site conversation already survives a page
reload, but without a pause inactivity would close in 20 min on someone who went to fetch a document. Paused: outside
inactivity; a client who writes resumes it automatically; 3 days without returning = abandonment 4. Available for
any written conversation (site and WhatsApp); the "Active" tab shows the paused ones.

**Z-API webhook**: `webhook_token` is a NEW field, separate from `client_token` (the account token
used to SEND). Conservative decision: using `client_token` to validate incoming calls
would break the webhook of anyone who already has `client_token` configured and whose Z-API does not send the header.
With an empty `webhook_token`, it accepts everything (user's decision). When filled, it requires the value in the
`Client-Token` header or in `?token=` in the URL registered in Z-API; constant-time comparison.
A message with `momment` 2 days old or more is discarded. A reaction becomes a client message
"Reacted with 👍" pointing (`reply_to_id`) at the reacted message; a sticker becomes an image; a contact
becomes text with name and phones; a missed call becomes a system notice. A reaction and a missed call
WITHOUT an open conversation do not open a new conversation (the bot would answer someone who only called). Every
webhook session lookup filters `channel = "whatsapp"` so as not to land on W06's call.

**Send failure**: a Z-API error (or provider off) marks the message `failed` with the reason,
notifies the agent through `message.status` and the screen shows "Not sent · Resend".

**Ticket from the conversation**: api-ts creates it through the same `createSolicitacao` as
`POST /inbox-issues/`, with the transcript (ESCAPED text) in the description, the conversation's files
as attachments (`file_assets` + `issue_attachments`, same path as the portal), priority (`urgent` =
stalled client), module, the conversation's entity and `external_source = "chat"`,
`external_id = <session>`. One conversation, one ticket (409). Then the screen calls
`POST /workspaces/:slug/sessions/:id/chamado/` in the chat, which checks the `external_id` and stores the
shortcut (`issue_label`), posts "Ticket SIA-42 opened from this conversation." and the header
starts showing the link. A WhatsApp file (`ext:`) only over https; a chat file comes from
`CHAT_INTERNAL_URL` (default `http://chat-backend:8002`). A file that fails is skipped and counted.
The screen NO LONGER redirects to triage: the agent stays in the conversation.

**Wiki in the request modal** (W48, source fixed in W49 on 2026-10-23): the wiki is the **Quality
wiki** (Wiki.js, `https://wiki.qualitysistemas.inf.br`), queried through the **Quality AI** service
(`https://ia.qualitysistemas.inf.br`, InteligenciaArtificial repository; SIART uses the same service).
They are NOT Plane pages. While the agent describes the problem, `useSugestoesDaWiki` calls
`GET /workspaces/:slug/wiki/sugestoes/?q=&project_id=` (module `apps/api-ts/src/modules/wiki-sugestoes/`,
`intake.create`): the text loses its stop words (`wiki-sugestoes.rules.ts`), becomes an OR of up to 8 terms
WITH accents (the wiki search distinguishes "emissão" from "emissao"; loose words are joined by AND and a long
report would find nothing) and goes to the service's `GET /api/wiki/search`. Up to 5 pages come back
`{id, name, trecho, url, sistema}`: `url` is the public page on the Quality wiki (opens in a new tab),
`sistema` is the first piece of the `path` (`siart/...`, `Planejar/...`, `web/...`), and the snippet is the `summary`
or, since it almost always comes back empty, the start of the content (`GET /api/wiki/document/:id`, ~300 characters
of plain text), or the tags. Pages where some piece of the `path` (`siart/...`, `web/SIART/...`) or some
tag is the identifier or name of the chosen system rank higher (`isPaginaDoSistema`, ignoring accents and case,
underscore counts as a space). "Suggest solution" (always visible)
calls `POST .../wiki/sugestoes/resolver/ {texto, paginas}`, which asks `POST /api/ai/query` (the Quality
AI answers using the wiki's knowledge base) citing the page titles; it returns
`{sugestao (up to 600 characters), paginas_consultadas}`. HTTP client in `clientes/ia-da-quality.ts`
(`IA_DA_QUALITY_URL`, `WIKI_DA_QUALITY_URL`, ceilings of 6 s for search and 30 s for the answer): down, error,
timeout or the error the service returns with 200 (`source_info.source = "Error"`) become `[]` or
`{sugestao: null, motivo}`; the screen says "The Quality AI did not respond right now." None of this blocks submission.
LGPD (Brazilian data protection law) trail only on `resolver/` (the whole report goes out to the AI): `entity=page`, `action=export`,
`metadata.servico="wiki-sugestoes"`, `operacao="resolucao"`, text length and page ids, never the
content. Search does not record: only up to 8 terms go out, and each typing pause is a search.

**Reports** (`chat.relatorios`): default period = last 7 days; filters entity, system,
reason, agent. In-memory aggregation (one pass), no relation `_count`.

**Audit**: changing an agent's visibility writes `audit_logs` with
`entity = "chat_attendant"`, `entity_id = <user>`, `action = "update"`.

**Bot configuration** (`PATCH /config/bot/`) now requires `chat.configurar` (was `chat.administrar`): besides the
messages, that is where the automatic end-of-day closing is turned on.

## 4. Tests

- chat-backend, no server: `ciclo-de-vida.test.ts`, `zapi-webhook-regras.test.ts`,
  `relatorios-atendimento.test.ts`, `migrate-sac-chat.test.ts`.
- chat-backend, in-process against the database (`module.handle`, clock by argument):
  `ciclo-de-vida.db.test.ts`, `ciclo-de-vida-rotas.db.test.ts`, `zapi-webhook.db.test.ts`,
  `config-ciclo-de-vida.db.test.ts`.
- e2e against a server: `whatsapp`, `audit`, `responsaveis`, `message-actions` (the harness writes
  `webhook_token` and `postWebhook` sends `Client-Token`; `agent.close` now carries `entity_id`).
- api-ts: `tests/unit/chat-chamado.test.ts`; contract `tests/contract/chamado-do-chat.test.ts`
  (the API under test needs `CHAT_INTERNAL_URL=http://localhost:8299`, served by the test).

Run the chat tests file by file (the `horario-atendimento.test.ts` mock leaks).

## 5. Pending

- Remove the `webhook_token` from the screen (today an empty field keeps the value; the API accepts `""`).
- Legacy: the abandonment type of service desk conversations was not migrated (they stay "Not informed"); the
  entity of old conversations was not either (the service desk stores the entity's numeric id).
- The service desk opened an automatic ticket for abandonment and for closing without a ticket; the tickets became
  call records (W06) and this was not reproduced.
- `semAvaliacao`/`houveAtendimento` (sessoes.ts) and `salvarResponsavel`/`buscar*` (responsaveis.ts)
  still use a Portuguese verb: files shared with other workers, rename in a single step.
