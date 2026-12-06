# Chat: agent tools and management (W05)

Date: 2026-09-22 · Worker W05. Canned phrases, remote access key, sending without the name, pause of
the unanswered-client alert, registration (entity, system, contact person) during the conversation,
client technical data, WhatsApp from the contact person, profile photo, holidays, conversation
manager and live monitor. Legacy consulted in `siteintranet/intranet/`:
`popChatAtendimento.php`, `popChatAt_texto.php`, `popChatAt_enviachave.php`,
`popChatAt_posta_chave.php`, `popChatAt_pausar_alerta_semresp.php`,
`popChatAt_clientes_semresp.php`, `popChatAt_defineentsis*.php`, `popChatAt_defineresp.php`,
`zapi/gravarFotoZap.php`, `zapi/iniciarChat.php`, `sac_chatGer_lista.php`,
`popImprimeChatLista.php` and `chatger/`.

## 1. Map

```
apps/chat-backend/src/atendente/
  frases.ts / frases.service.ts          canned phrases (FRASES_PADRAO = 7 service desk phrases)
  chave.ts                               TIPO_CHAVE, parseChave
  whatsapp-texto.ts                      formatTextoDoWhatsapp: bold name + body by type
  alerta.ts                              shouldAlertSla, readAlertaPausadoAte (40-minute pause)
  client-info.ts                         parseClientInfo / mergeClientInfo (known keys only)
  cadastro-regras.ts                     parseCadastro (entity_id, project_id, entity_contact_id)
  sessao.service.ts                      sendChave, changeAlerta, readCadastro, updateCadastro
  whatsapp-do-responsavel.service.ts     startWhatsappDoResponsavel
  foto.ts / foto.service.ts              copy of the WhatsApp photo to storage
  fuso.ts                                readDataLocal, readInicioDoDia (single source of the "local day")
  feriados.ts / feriados.service.ts      holiday calendar
  gerenciador-regras.ts / .service.ts    composite AND filters + pagination
  monitor-regras.ts / monitor.service.ts computeTempos (queue, service, response)
  plane.dao.ts                           SQL on the api-ts tables (entities, entity_contact_projects)
  errors.ts                              AtendenteError and children (status + errors[] + extra)
  rotas.ts                               atendenteModule (plugged into index.ts)
prisma/sql/0014_atendente.sql

apps/web/core/
  services/atendente.service.ts
  components/chat/atendente/
    atendente-helpers.ts (+ .test.ts)    formatSegundos, insertFrase, listClientInfo, readErroDoCampo...
    use-atendente.ts                     SWR hooks (phrases, registration, holidays, manager, monitor)
    ferramentas-do-compositor.tsx        phrases menu, key button, "Without my name"
    alerta-sem-resposta.tsx              useAlertaSemResposta (pause/resume alert) + MensagemDaChave
    cabecalho-da-conversa.tsx            header of the open conversation: name, labels, actions and "More" menu (W41)
    acoes-do-cabecalho.ts (+ .test.ts)   which actions the conversation has and which fit the width (W41)
    cores-do-atendimento.ts (+ .test.ts) bubble, status, label and avatar classes, theme tokens only (W41)
    avatar-da-sessao.tsx                 SessionAvatar (client initial)
    painel-do-cadastro.tsx               side panel: contact person, entity, system, technical data
    aba-de-frases.tsx                    "Phrases" tab of the settings (admin)
    calendario-de-feriados.tsx           inside the Hours tab
    gerenciador-de-conversas.tsx         full screen, filters, pagination and printing
    monitor-ao-vivo.tsx                  top of the dashboard, revalidates every 10 s
    whatsapp-do-responsavel.tsx          IniciarPeloResponsavel (New conversation) + BotaoDeWhatsapp (contacts)
```

`attendant-app.tsx` changed minimally: tools in the composer, alert button in the header,
render of the `chave` message, registration panel on the right side, "Manager" button and opening of
`?sessao=<id>`. The dashboard now appears for `chat.gerenciar` (today `chat.relatorios`; before, administrators only), because
the monitor is a management tool.

## 2. New columns (0014)

- `chat_frases_prontas` (id, workspace_id = slug, texto, ordem). Since `0017`, `owner_user_id`:
  null = workspace phrase, filled = personal phrase of whoever registered it (W37).
- `chat_sessions.sla_alert_paused_at`, `chat_sessions.client_info` (JSONB), index
  `(workspace_id, created_at)` for the manager.
- `chat_messages.without_sender_name`.
- `chat_bot_config.holidays` (JSONB `[{ date, label, recorrente }]`).

## 3. Contract (chat-backend)

Errors: `{ detail, errors?: [{ path, message }] }`, `path` is the form field name
(`chave`, `texto`, `entity_id`, `feriados[1].date`).

| Route | Action | Body / query | Response |
| --- | --- | --- | --- |
| `GET /workspaces/:slug/frases/` | atender | | `{ results: [{ id, texto, ordem, escopo }] }`: the workspace's and the user's own |
| `POST /workspaces/:slug/frases/` | atender | `{ texto, ordem? }` | 201 personal phrase (`escopo: "pessoal"`) |
| `PATCH/DELETE .../frases/:id/` | atender | `{ texto?, ordem? }` | phrase / `{ ok }`; own only, otherwise 404 |
| `GET/POST /workspaces/:slug/config/frases/` | frases_do_espaco | `{ texto, ordem? }` | workspace phrases only / 201 phrase |
| `PATCH/DELETE .../config/frases/:id/` | frases_do_espaco | `{ texto?, ordem? }` | phrase / `{ ok }`; workspace phrases only, otherwise 404 |
| `POST .../config/frases/padrao/` | frases_do_espaco | | adds the 7 phrases only if the workspace has no workspace phrase |
| `POST .../sessions/:id/chave/` | atender | `{ chave, without_sender_name? }` | 201 message (`type: "chave"`); 409 if closed |
| `POST .../sessions/:id/sla-alert/pause/` and `/resume/` | pausar | | session with `sla_alert_paused_until` |
| `GET/PATCH .../sessions/:id/cadastro/` | atender | `{ entity_id?, project_id?, entity_contact_id? }` | `{ session, entity, project, responsavel }` |
| `POST .../sessions/whatsapp/responsavel/` | atender | `{ entity_contact_id, project_id?, message? }` | 201 session; 409 `{ detail, session_id }` |
| `GET .../config/feriados/` | atender | | `{ results }` |
| `PUT .../config/feriados/` | configurar | `{ feriados: [...] }` (REPLACES the list) | `{ results }` |
| `GET .../gerenciador/` | ver_todas | `attendant_id, entity_id, project_id, from, to, q, channel, status, page, per_page` (≤ 500) | `{ count, page, per_page, total_pages, results }` |
| `GET .../monitor/` | relatorios | | `{ gerado_em, fila, ativos, hoje, tempos }` |

WS: `agent.message` accepts `without_sender_name: true`. `message.new` is now sent COMPLETE to the
agent (with `without_sender_name`, `send_error`) and reduced to the client.

`POST /sessions/` (widget) accepts `client_info` (object or JSON as text). A conversation resumed by
the same browser merges what came in with what was already there.

The serialized session gained `sla_alert_paused_until` and `client_info`.

## 4. Rules and decisions

- **Matrix actions** (fine-grained since W38, see `.claude/permissoes-v2.md` §9): atender =
  `chat.atender`; pause the alert = `chat.pausar`; workspace phrases = `chat.frases_do_espaco`;
  holidays = `chat.configurar`; manager = `chat.ver_todas`; monitor = `chat.relatorios`;
  client rating and comment ("Rating" block, list, history, transcript and printing) =
  `chat.ver_avaliacao` (W42; before, they came out with `chat.configurar`, default admin only). Before
  they were `chat.administrar` and `chat.gerenciar`.
- **Client rating** (W42): the agent may not see the score they received, so it is not held against the
  client. The server erases `rating_score`/`rating_comment` for anyone without `chat.ver_avaliacao`
  (`applyVisaoDaAvaliacao`, `src/sessoes.ts`); the screen uses `permissoes.canVerAvaliacao`. On WhatsApp
  the reply to the survey does not become a conversation message (`isRespostaDaAvaliacao`, `src/rating.ts`).
  The ratings-by-agent report stays under `chat.relatorios`.
- **Only the client rates** (W43): `POST /sessions/:id/rate/` accepts only the conversation's client
  token; staff get 403 "Only the client can rate the service." (before, the logged-in agent
  saved or overwrote the score). WhatsApp saves it from the survey reply (`handleRatingReply`).
- **History and attachment by the list rule** (W43, `src/acesso-a-sessao.ts`):
  `GET /sessions/:id/messages/` and `POST /sessions/:id/upload/` require, from staff, `chat.atender`
  in the conversation's workspace and `isSessaoVisivel` (own; others' with `chat.ver_todas`; queue and bot
  with `chat.ver_fila`). No login 401, no action there 403, conversation they cannot see 404. Before, being
  logged in to Plane in any workspace was enough. The client keeps using the conversation's `?token=`.
- **Only the owner writes** (W44, `src/atendente/escrita-regras.ts`): `chat.ver_todas` opens other
  people's conversations for READING. `agent.message` on a conversation assigned to someone else returns
  `{ type: "error", action: "message.send", session_id, detail }` and nothing is saved or sent;
  `agent.typing` is ignored. A conversation with no owner (queue, bot) still accepts replies. To
  reply in someone else's conversation, the way is transfer. On screen, the composer gives way to the
  notice "Another agent's conversation. Read-only." and edit/delete only appears on one's own
  messages (`isConversaDeOutroAtendente` in `atendente-helpers.ts`).
- **Transcript by protocol** (`GET /sessions/by-protocol/:protocol/`, `chat-view` screen): only staff
  with `chat.atender` in the conversation's workspace, WITHOUT `isSessaoVisivel`. The protocol arrives
  through the ticket's "View conversation" link, and whoever handles the ticket (IT, Quality) reads
  another person's conversation without `chat.ver_todas`. Another workspace or no `atender`: 403; no login: 401; the client
  token does not open it. The rating stays cut by `chat.ver_avaliacao`.
  Starting WhatsApp (`POST .../sessions/whatsapp/`) now requires `chat.atender` in the workspace.
- **Phrases**: there is no automatic seed; the tab offers "Use the default phrases" (7 from the service desk). The last
  three of the service desk were the satisfaction survey typed by hand and were left out (the chat already does the
  survey). Inserting the phrase puts the text at the end of the draft; the agent still reviews and sends.
- **Key**: the stored text is the key itself; the label "Remote access key" belongs to the render
  (WhatsApp: `Remote access key: *X*`, widget and agent screen with a copy button). It applies to
  WhatsApp and the site.
- **Without the name**: applies PER MESSAGE ("Without my name" unchecks after sending). On WhatsApp the
  `*Name*:` disappears; in the widget the label and the `sender_user_id` disappear. Resending a failed message respects the
  choice (the flag is on the message).
- **Alert**: `alert.sla` no longer goes to the client socket. 40-minute pause (the service desk cleared at 39;
  rounded up to the ~40 requested), expires on its own from the stored time, no timer. Pausing removes the
  red border of the conversation on screen. Inactivity, abandonment and end of day (W04) were not touched.
- **Registration during the conversation**: an absent field does not change, an empty one clears. Choosing the contact person
  fills in their entity, unless the entity comes in the same save. An id from another workspace comes back in the
  field ("... not found in this workspace."). Closing still reads `entity_id` from the session.
- **Contact person's WhatsApp**: phone = `phone_digits` (or `phone`) with country code 55. System = the
  one given or, if the contact person handles a single system, that one. One open conversation per number
  (looks across all variants of the ninth digit): the second attempt returns 409 with the conversation,
  and the screen opens it.
- **Photo**: `https` only, `image/*` only, up to 2 MB, copied to `responsaveis/<id>.jpg`. The stored
  address carries `?v=<ms>` of the copy: that is what says when to renew (30 days), with no new column in a table
  of api-ts. A service desk photo (relative path) is replaced on the first message. It only runs when the bot has already
  identified the contact person by phone.
- **Holidays**: close the whole day, with or without registered business hours; "Every year" compares day and month.
  Day in the workspace's time zone. The end of day of W04 ignores holidays (untouched).
- **Manager**: ENTIRE history, without the agent list's day cut. Period over the
  opening (`created_at`) in the workspace's time zone. `q` searches protocol, name and phone. Printing the
  current page (up to 500 rows per page); it goes into the LGPD (Brazilian data protection law) trail through `PrintButton`.
- **Monitor**: the chat does not record when the conversation left the queue, so "queue" = opening until the
  agent's first message; "service" = agent's first message until closing
  (finished only); "response" = from the first client message without a reply until the agent's next
  message. All over today's open conversations. Calls are left out.

## 5. Renames (English verb)

`responsaveis.ts`: `findResponsavelPorId`, `findResponsavelPorTelefone`, `saveResponsavel`,
`updateResponsavel`, `createResponsavel`, `onlyDigitos`, `telefoneWithDdi`. `sessoes.ts`:
`withoutAvaliacao`, `hasAtendimento`. `encerramento.ts`: the local `saveResponsavel` became
`saveResponsavelDaSessao`. **Pending**: `src/bot/engine.ts` (being changed by W15) still imports
`buscarResponsavelPorTelefone`, kept as an alias in `responsaveis.ts`; swap the import and delete the
alias when both are in preview. `tests/helpers/harness.ts` (`criarEntidade`,
`criarResponsavel`, `buscarResponsavel`) was not renamed: it is used by every worker's tests.

## 6. Tests

- chat-backend, pure: `tests/atendente-regras.test.ts` (43).
- chat-backend, in-process against the database: `tests/atendente.db.test.ts` (33): permissions, phrases (workspace and personal),
  key, alert (`checkSla` does not talk to the client and respects the pause), registration, contact person's
  WhatsApp, holidays, manager, monitor and photo (injected download).
- chat-backend, e2e against a server: `tests/atendente.e2e.test.ts` (2): "without the name" over WS and
  `client_info` on `POST /sessions/`.
- web: `core/components/chat/atendente/atendente-helpers.test.ts` (12), `bun test`.

## 7. Pending

- Remove the `buscarResponsavelPorTelefone` alias (see §5).
- The old `POST /workspaces/:slug/sessions/whatsapp/` (from `chat_contacts`) only requires login,
  without `chat.atender`. It was not changed so as not to break whoever uses it; align it with the matrix.
- The contact person's photo does not yet appear on the Contacts screen (only in the service panel).
- The monitor measures the queue until the agent's first message; recording the assignment instant
  (`assigned_at`) would give the exact wait.
- The manager's printed report prints the current page; for lists larger than 500, filter.
- `attendant-app.tsx`, `chat-config-panel.tsx`, `chat-dashboard.tsx` and `chat.service.ts` were already
  not formatted by oxfmt before this work; they were not reformatted so as not to mix in diff.

## 8. Phrases per agent, system on transfer and who sees the conversation (W37, 2026-10-09)

- **Personal phrases**: each agent (`chat.atender`) registers, edits and deletes their own phrases in
  `/frases/` (migration `0017`, `owner_user_id`). The workspace's stay in `/config/frases/`
  (`chat.frases_do_espaco`). A phrase of another owner answers 404. Rules in `src/atendente/frases.ts`
  (`ESCOPO_DA_FRASE`, `buildDonoDaFrase`, `buildFiltroDasFrasesVisiveis`). On screen, the composer
  menu shows "My phrases" and "From the workspace" (`groupFrases`) and has "Edit my phrases",
  which opens the same `EditorDeFrases` as the Phrases tab with `escopo="pessoal"`.
- **"System: Select" after transferring**: the server always kept the system (the transfer
  only changes `assigned_attendant_id`; `GET /cadastro/` returns the `project`). The cause was the screen: the
  selector options came from `joinedProjectIds`, the projects the PERSON takes part in. Whoever receives
  the conversation and is not in its system did not have the option, and `SelectPesquisavel` fell back to the
  "Select" placeholder. `withSistemaDaConversa` puts the open conversation's system into the options (it applies
  to the registration panel, closing and the conversation actions).
- **Whoever transferred still sees it**: it is the rule, not a defect, when the person has
  `chat.ver_todas`: they see other people's conversations (`src/visibilidade.ts`; queue and bot require
  `chat.ver_fila`). Whoever lacks it sees only their own; the transfer now sends `session.transferred_out` to whoever was handling it
  and to whoever transferred (`src/transferencia.ts`), and the screen removes the conversation from the list right away
  (`applyTransferenciaNaLista`), closing it if it was open.
- Tests: `tests/visibilidade-da-lista.test.ts` (10, pure), `tests/atendente-regras.test.ts`
  (+3, phrase owner), `tests/atendente.db.test.ts` (+6, personal phrases),
  `atendente-helpers.test.ts` on the web (+6).

## 9. Conversation header and bubble colors (W41)

- **Header**: `CabecalhoDaConversa` measures its own width (ResizeObserver) and
  `splitAcoesPorLargura` decides: from 900 px all actions with a label; from 480 to 899 px only
  the main ones (Take over, Ticket, Close) with a label and the rest (Link, Pause, Alert,
  Transfer) in the "More" menu; below 480 px the main ones with an icon only (`title` and
  `aria-label` with the name). The client's name truncates with an ellipsis and never sits under the
  buttons. `findAcoesDaConversa` repeats the earlier rules (status, call, `permissoes.*` from W38).
  `useAcoesDaConversa` (ticket, pause) and `useAlertaSemResposta` became hooks: the button belongs to the
  header, which decides whether it shows or goes to the menu.
- **Colors**: the theme turns off Tailwind's default palette (`--color-*: initial` in
  `@plane/tailwind-config/variables.css`). `bg-indigo-600`, `bg-green-100` etc. do not generate CSS: the
  agent's bubble was transparent with white text. Use tokens only (`bg-accent-primary`,
  `text-on-color`, `bg-success-subtle`, `bg-label-*-bg-strong`...). The test
  `cores-do-atendimento.test.ts` reads the theme and fails if a color class does not exist.
- **Folder sweep**: `components/chat/classes-do-tema.ts` (`findClassesForaDoTema`) and the
  test `classes-do-tema.test.ts` read EVERY `.ts/.tsx` in `components/chat/**` and fail if a color
  class the theme does not generate appears. Besides the palette (`amber`, `red`, `green`, `indigo`...), the theme
  also has no `bg-primary`, `border-primary`, `border-accent-primary`, `border-danger-primary`,
  `ring-danger-primary`, `bg-tertiary`, `bg-surface-3`, `border-surface-1`, `text-secondary-text`:
  the send button, the primary buttons in settings and the red border of an unanswered client
  came out with no color. Equivalents used: `bg-primary` → `bg-accent-primary` (hover
  `bg-accent-primary-hover`), `border-primary` / `border-accent-primary` → `border-accent-strong`,
  `*-danger-primary` on border/ring → `*-danger-strong`, `amber` → `warning`, `red` → `danger`,
  `green` → `success`, `indigo` → `accent`. Queue strip, star, unread counter and answered call
  have a helper in `cores-do-atendimento.ts`.
