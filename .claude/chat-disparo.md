# Chat: bulk messaging (W07)

Date: 2026-09-22 · Worker W07. Replaces the intranet's "bulk message sending"
(`siteintranet/intranet/sac_chatDisparo*.php`, `sac_chatlistazapi.php`,
`zapi/ConectaZAPI.php`: `enviarMensagem`, `enviarArquivo`, `enviarStatus`, `BuscarFila`).
Product owner's decision: bulk messaging lives inside the chat and only for those with permission.

## 1. Map

```
apps/api-ts/src/utils/permissions.ts   CHAT_DISPARO: chat.disparo (Manager and admin)
apps/api-ts/src/utils/audit.ts         AUDIT_ACTIONS.SEND, AUDIT_ENTITIES.CHAT_DISPARO

apps/chat-backend/
  src/permissoes.ts          CHAT_ACTION.DISPARO (mirror; a test compares it with the catalog)
  src/audit.ts               CHAT_AUDIT_ENTITIES.DISPARO, CHAT_AUDIT_ACTIONS.SEND
  src/providers/provider.ts  MidiaDeSaida (caption), sendImageStatus, getFilaDeSaida
  src/providers/zapi.ts      send-image-status, GET queue, caption on image/video/document
  src/disparo/
    regras.ts     pure: normalizeTelefoneDisparo, buildDestinatarios, pacing, readFiltros,
                  readMensagem, readArquivo, summarizeItens
    erros.ts      DisparoError and subclasses (HTTP status), requireValid
    permissao.ts  requireDisparo (chat.disparo by the matrix)
    dao.ts        data only (chat_disparo_* tables and SQL on entity_contacts/entities)
    service.ts    registration, preview, sending, history, Status, queue, pacing, audit
    worker.ts     processWorkspace, runDisparoTick, recoverItensInterrompidos, startDisparoWorker
    routes.ts     thin routes
  prisma/sql/0016_disparo.sql

apps/web/
  app/(all)/[workspaceSlug]/(projects)/chat/disparo/page.tsx   route /:workspaceSlug/chat/disparo
  core/services/disparo.service.ts                               disparoApi (chat-backend)
  core/components/chat/disparo/
    disparo-helpers.ts (+ .test.ts)   labels, filters, FormData, progress
    use-disparo.ts                    SWR hooks
    disparo-app.tsx                   tabs Messages, Send, History, Z-API queue, Settings
    aba-*.tsx, estilos.ts
    botao-do-disparo.tsx              shortcut in the service header (only with chat.disparo)
```

## 2. Tables (0016)

| Table                    | What                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `chat_disparo_mensagens` | title, text, file (`media_key/mime/name`), soft delete (`deleted_at`)                      |
| `chat_disparo_execucoes` | each send: COPY of the title/text/file, `filtros` (jsonb), `total`, `without_telefone`, `repetidos`, `status` (`em_andamento`, `concluida`, `cancelada`), who and when |
| `chat_disparo_itens`     | one per phone (unique per run): `status` (`pendente`, `processando`, `enviado`, `falhou`, `cancelado`), `erro`, `external_id`, `tentado_em` |
| `chat_disparo_config`    | the workspace's `mensagens_por_minuto` (1 to 60, default 20)                               |

The run copies the message: editing or deleting the message later does not change what already went out or the log.

## 3. Rules

**Recipients** (same cut as the service desk: `ativo = 1 AND enviar_mensagem = 1`, JOIN on the entity):
active `entity_contacts` (`is_active`, no `deleted_at`) with `receive_messages`, of an active
entity (`entities.is_active`, no `deleted_at`) in the workspace. Optional filters: entity type
(`entities.entity_type`, 0 to 7 from the service desk), entity and system (`entity_contact_projects`). With no
filter at all it goes to everyone, as in the legacy; the screen shows the preview and asks for confirmation.

**Phone**: `phone_digits` or, if empty, `phone`. Normalization in `normalizeTelefoneDisparo`:
country code 55 (via `telefoneWithDdi` in `responsaveis.ts`), ninth digit added to an 8-digit
mobile number (starts with 6 to 9); a landline (2 to 5) stays as it is. Anything that is not a Brazilian phone is left
out and counted in `without_telefone`. The same number (with and without the 9) goes out ONCE; the first
record keeps it and the others count in `repetidos`.

**Queue and pacing**: sending only creates the items. The worker (`startDisparoWorker`, called at boot in
`index.ts`) runs every 1 s and sends at most ONE item per workspace when the workspace's last attempt
(`max(tentado_em)`) is `60 / mensagens_por_minuto` seconds ago. The item is picked with
`UPDATE ... FOR UPDATE SKIP LOCKED` (it becomes `processando` and stores `tentado_em` in a single statement).
With no active provider the queue waits (items stay `pendente`); sending already refuses with 422 if
WhatsApp is not configured. A run with no pending item or sending item becomes `concluida`.

**Crash**: on startup, before the first pass, every `processando` item becomes `falhou` with
"Send interrupted by service restart. Not resent to avoid duplication." There is no way to know
whether Z-API received it; it is better to miss one (and show up in the log) than to arrive twice.
What was `pendente` continues from where it stopped.

**Same message twice**: while a run of it is `em_andamento`, another is refused
(409). Once finished or cancelled, it can go out again.

**Cancel**: `pendente` items become `cancelado`; what already went out stays.

**File**: image (JPG, PNG, GIF, WEBP) or PDF, up to 10 MB, stored in `disparo/<slug>/<uuid>`
by `storage.ts`. With a file, the text goes as a caption (`caption`, as in the legacy); without a file,
text is required. With `CHAT_PUBLIC_URL`, Z-API receives the public URL (`/media/<key>`); without
it, the content in base64 (`data:<mime>;base64,...`), because `outbound.ts` would send an empty
address.

**WhatsApp Status**: image messages only (`send-image-status`, no caption, as in the legacy).

**Z-API queue**: `GET queue`, read tolerantly (`Created` in ms, `Phone`, `Message`,
`ZaapId`). Diagnosis: a stalled queue is usually the account's phone being disconnected.

**Audit** (`audit_logs`, Audit screen: "Sent" / "Bulk messaging"):
- send: `entity = chat_disparo`, `entity_id = <run>`, `action = send`,
  `metadata = { mensagem_id, titulo, total, filtros }`;
- Status: same entity, `entity_id = <message>`, `metadata.destino = "status"`;
- cancellation: `action = update`, `metadata.cancelado = true`.

## 4. Permission

`chat.disparo` (Chat group, workspace scope, default Manager and admin; others by grant on the Roles
screen). Server-side check on EVERY route (`requireDisparo`). The screen and the header button
use `useMyWorkspaceActions(slug).can("chat.disparo")` only to decide what to show.

## 5. Tests

- chat-backend: `tests/disparo-regras.test.ts` (pure), `tests/disparo-zapi.test.ts` (local fake
  Z-API), `tests/disparo.db.test.ts` (in-process routes + worker with clock by argument,
  against the database, fake Z-API), `tests/permissoes-do-chat.test.ts`.
- api-ts: `tests/unit/catalogo-de-acoes.test.ts`, `tests/unit/audit.test.ts`.
- web: `core/components/chat/disparo/disparo-helpers.test.ts` (`bun test core/components/chat/disparo`).

No test talks to the real Z-API.

## 6. Conservative decisions

- An inactive or deleted entity does not receive; a frozen entity does (freezing does not turn off the
  contact). A contact person without an entity does not receive (the service desk did a JOIN).
- Provider off: the queue waits instead of marking everything as failed.
- An item interrupted by a crash becomes a failure, with no resend.
- One run per message at a time.
- Pacing per workspace (not per Z-API instance): each workspace has its own account.
- Single-process worker. With more than one chat instance, `SKIP LOCKED` avoids picking the
  same item, but the startup recovery would mark as failed what another instance was
  sending. Today the chat runs on one instance.

## 7. Pending

- Schedule sending for a date and time (the legacy did not have this).
- Resend only the ones that failed (today: sending again goes to everyone filtered).
- Delete the file from storage when the message is deleted or replaced (today it stays, and the log of
  old runs points to it).
- The legacy showed the bulk send date and quantity in the list; here it is the last send.
