# Ombudsman, internal anonymous report, résumés and email list (W15)

Date: 2026-09-22 · Worker W15. Legacy consulted in `siteintranet/intranet/`:
`sac_relatorioOuvidoria.php`, `zapi/menuOuvidoria.php`, `zapi/menuInicial.php`,
`zapi/menuEnviarCurriculo.php`, `zapi/menuAtualizarEmail.php`, `sac_denuncia.php`,
`sac_denunciasLista.php`, `sac_curriculos.php`, `intra_curriculo*.php`, `intra_responsavelemails.php`.

## 1. Map

```
apps/api-ts/src/
  modules/ouvidoria/        list, unread counter, mark as read (ouvidoria.read)
  modules/denuncia/         POST (any member) and paginated list (denuncia.read)
  modules/curriculo/        list, positions, marks, download, deletion, retention period,
                            scheduleExpurgoDeCurriculos (boot + every 24 h)
  modules/trabalhe-conosco/ public résumé submission page (own HTML)
  modules/contato-email/    email list and CSV (contato.export, audited as export)
  modules/interno-chat/     bot routes: /api/internal/chat/workspaces/:slug/{ouvidoria,curriculos,responsavel-email}/
  utils/servico-interno.ts  X-Service-Token = CHAT_SERVICE_TOKEN (empty = 503)
  utils/rota-sem-rastro.ts  routes that do not record the API key's "last use" (report POST)
  utils/erro-de-dominio.ts  DomainError / NotFoundError / FieldValidationError (errors: [{path, message}])
  prisma/migrations/20260922190000_ouvidoria_denuncia_curriculos/

apps/chat-backend/src/bot/
  engine.ts                 flow steps in a strategy map (STEP_RUNNERS); new "action" step
  acao/tipos.ts             contract of the step and the destinations
  acao/executar.ts          createAcaoRunner: asks for what is missing, validates, calls, handles the result
  acao/destinos.ts          createDestinos: ouvidoria, curriculo, responsavel_email
  acao/api-ts.ts            client for the internal routes (API_TS_INTERNAL_URL + CHAT_SERVICE_TOKEN)
  acao/arquivo.ts           file from the client's last message (ext: https only; or chat storage)
  acao/rotas.ts             GET /workspaces/:slug/config/bot/destinos/ (chat.administrar)

apps/web/
  app/.../ouvidoria, denuncias, curriculos, contatos/emails (pages)
  core/components/ouvidoria/  helpers (+ tests), shared, retention, email list link
  core/components/chat/passo-de-acao.tsx     "Run action" step in the flow editor
  core/components/workspace/sidebar/sidebar-badge.tsx  ombudsman unread counter
  core/hooks/use-ouvidoria.ts, use-destinos-do-robo.ts; core/services/ouvidoria.service.ts
apps/proxy-ts/nginx.conf    location without access_log for /api/.../denuncias/
```

## 2. The bot's "action" step

Step stored in `chat_bot_flows.steps`: `{ "type": "action", "destino": "ouvidoria", "params": { "tipo": "reclamacao" }, "prompts": { "cnpj": "..." } }`.

- The destination declares the fields. The step skips what the conversation already knows (`prefill`: the client's name),
  asks one field at a time, validates the answer (CNPJ with 14 digits, email, PDF) and, with everything
  answered, calls `run`.
- State in `flowState`: `__step` (step index), `__acao` (expected field), `__arquivos`
  (message that brought each file). Answers stay in the field keys, as in the "ask" step.
- Result `campo` (the API refused, e.g. a CNPJ that does not belong to a workspace entity): deletes the answer and
  asks again. `falha` (API down): short notice and the flow continues. `ok`: message and next step.
- New destination = one entry in `createDestinos`. The engine does not change.
- Suggested setup (legacy): menu `2) Suggestions` → flow [ombudsman action type suggestion, end];
  `3) Complaints` the same with complaint; `4) Update email` → [action responsavel_email, show menu
  or end]; `5) Send résumé` → [action curriculo, end]. Nothing is created automatically.
- `responsavel_email` only applies when the contact is identified by phone (`entity_contact_id` of the
  session); without it, the bot warns and continues. The email before/after goes to `audit_logs`
  (`entity_contact`, `update`, `metadata.origem = "chat"`), in place of `responsaveis_emaillog`.

## 3. Service authentication

`CHAT_SERVICE_TOKEN` the same in api-ts and chat-backend (compose already passes both). Header
`X-Service-Token`, constant-time comparison. Without the secret in api-ts, the internal routes give 503.
The routes live under `/api/internal/chat/...`, outside `/api/v1` (the `authPlugin` there is global) and
mounted before `apiApp`. The public proxy rewrites `/api/*` to `/api/v1/*`, so they are only
reached through the internal network (`API_TS_INTERNAL_URL`, default `http://api-ts:8001`).

## 4. Anonymous report: what guarantees anonymity

- Table `denuncias` WITHOUT `created_at`/`updated_at`: only `reported_on` (DATE, in the `TZ_PADRAO` time zone,
  default `America/Campo_Grande`). `author_id` null when anonymous. v4 id (v7 carries the instant).
- List ordered by day and random id: it does not reveal the order of writing within the day.
- The POST does not write `audit_logs`, does not publish SSE, does not notify anyone.
- `api_activity_logs` is not written by anything in api-ts today (checked); the test checks that the
  count does not change.
- `authPlugin` does not update `api_tokens.last_used` on this route (`isRotaSemRastro`).
- nginx: `location ~ ^/api/(?:v1/)?workspaces/[^/]+/denuncias/` with `access_log off` and no
  `X-Forwarded-For`.
- Test: `tests/contract/ouvidoria-denuncia-curriculos.test.ts` ("ANÔNIMA: nada liga a denúncia ao
  autor", i.e. nothing links the report to the author), through the session (JWT) and through the API key.
- Left out of the app's reach: the Postgres log, the Docker/host log and proxies in front of nginx.

## 5. Résumés and LGPD

- PDF checked by type AND by the `%PDF-` signature, up to 10 MB; file at
  `curriculos/<workspace>/<id>.pdf` in storage (disk or S3).
- Marking read/interviewed records who and when; unmarking clears both.
- Download: `Cache-Control: private, no-store`, audited (`curriculo`, `download`).
- Deletion: removes the file (S3 and disk, `deleteAsset`) and the row, audited. There is no trash.
- Retention period per workspace (`curriculo_config.retention_days`, 30 to 3650, default 365). The purge
  runs at boot and every 24 h and records `delete` with `metadata.exclusao = "prazo_de_guarda"`.
- The position is free text entered by the candidate; the filter is by substring, with the positions already received as
  suggestions.

## 5.1 Submission through the site (W17, 2026-09-23)

A résumé also comes in through a public page, with no login:
`/trabalhe-conosco?workspace=<slug>` (module `modules/trabalhe-conosco`, own HTML modeled on
the client portal, `location ~ ^/trabalhe-conosco` in `apps/proxy-ts/nginx.conf`).

- Fields: name, email, phone with area code, position, city, optional message, required PDF
  (same `validatePdf`: type + `%PDF-` signature, up to 10 MB) and required LGPD consent. The
  consent text shows the WORKSPACE's retention period.
- New columns (migration `20260923100000_curriculo_pelo_site`): `curriculos.email`, `city`,
  `source` (`chat` from the bot or `site`) and `consent_at`; `curriculo_config.site_enabled`. The origin
  is an `as const` object (`CURRICULO_ORIGEM`), never an enum.
- Saved through the SAME service (`createDoSite` falls into the same `save` as the bot), so retention
  period, purge, audited download and deletion apply equally.
- Turned on/off per workspace in the Résumés screen (`InscricaoPeloSite`, requires `curriculo.read`),
  next to the link to copy. When off, the page shows "Sign-ups are closed at the
  moment." and the POST answers 403 with the same sentence.
- Against bots: 5 submissions per IP per hour (`checkRateLimit`) and a honeypot field `sobrenome`, off
  screen. A bot that fills the honeypot gets the SAME success response and nothing is saved; saying "refused"
  would teach the bot to try again without the honeypot. The response never reveals whether the email already sent a
  résumé before.
- `GET /trabalhe-conosco/api/config?workspace=<slug>` returns `{nome, aberto}`, to build the
  link elsewhere.
- Tests: `tests/contract/trabalhe-conosco.test.ts` and `tests/unit/curriculo-site.test.ts`.
- Email format now has a single source: `@utils/email-valido` (`isEmailValido`), used
  here and in the contacts' email list.

## 6. Email list

`GET /workspaces/:slug/contact-emails/?entity_id&entity_type&project_ids=a,b&include_members=true`
and `/export/` (CSV `;`, with BOM). Included are active, non-deleted contacts with an email, **with
`receive_messages` on** (opt-in) and from an active, non-frozen entity. System = link
`entity_contact_projects` (W09). Internal = active workspace members. Emails are deduplicated
case-insensitively and invalid ones discarded. Generating the list and downloading the CSV are audited as
`export` of `entity_contact`. Without a filter, the list brings all entities (decision: the action and
the audit already control access).

## 7. Conservative decisions

- Ombudsman: the CNPJ is always asked for (the legacy skipped it when the contact already had an entity). The
  CNPJ in the record may have a mask: the search compares digits only.
- The legacy's "99 ends" was not reproduced inside the action step.
- Report: not even the identified one keeps the time (if only the anonymous one lost the time, they could be told apart).
- Navigation keys only in `en` and `pt-BR`, like the other screens of the fork (other languages fall back to
  English).
- The `ouvidoria` SSE event (id only) goes to the whole workspace; the screen and the counter only query the API
  with `ouvidoria.read`.

## 8. Pending

- `chat_sessions.protocol` is unique across the whole database, but the sequence is per workspace and day: two workspaces
  on the same day collide (`20260922-0002`). In production there is only one workspace; in tests it shows up when
  using the `quality` workspace and another on the same day. Not fixed here (another worker's file).
- Legacy: MySQL `chat_ouvidoria`, `denuncia` and `curriculos` were not migrated.
- The flows screen still follows the old pattern (useEffect + local state); only the new step uses SWR.
- `tests/unit/sla.test.ts` failed once when running the whole folder and passed alone and on repeat
  (test order, predating this work).
