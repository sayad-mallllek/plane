# Migration of the legacy service desk (MySQL) → Plane

Source: MySQL `quality_site_dev` at `10.1.2.32:3306` (user `developer`).
The `mysql` client needs `--ssl-mode=DISABLED` (old server); with `mysql2`
(Node/Bun) it connects normally.

**Charset:** the main tables (`chamados`, `mensagens`, `visita`, `entidades`,
`usuarios`) are **latin1** and the server converts correctly for the utf8mb4
connection; do **not** force a binary charset or reinterpret bytes. The chat tables
(`chat`, `chat_mensagens`) are already utf8mb4.

## Scripts

| Script | What it brings |
|---|---|
| `apps/api-ts/scripts/migrate-sac.ts` | entities, users, systems→projects, tickets→work items, links, messages→comments, after-service follow-up→comments, technical visits |
| `apps/api-ts/scripts/migrate-sac-files.ts` | message attachments, visit file, virtual disk |
| `apps/api-ts/scripts/migrate-sac-responsaveis.ts` | contact types and contacts (the entities' contacts) |
| `apps/chat-backend/scripts/migrate-sac-chat.ts` | conversations and messages from the old chat (incl. WhatsApp base64 attachments) |

Pure mappings are kept separate in `apps/chat-backend/scripts/sac-chat-mapping.ts`
(tested in `tests/migrate-sac-chat.test.ts`).

All are **idempotent** (dedupe by `external_source`/`external_id` or
`legacy_id`) and accept `DRY_RUN=true`.

### Useful cuts (`migrate-sac.ts`)

- `LIMIT_RECORDS=N`: processes the N most recent tickets (order `id DESC`).
- `CHAMADO_MAX_ID` / `CHAMADO_MIN_ID`: id range. Needed to exercise old
  data: **after-service follow-up only exists up to ticket ~28904**, so a small
  `LIMIT_RECORDS` (which takes the newest) migrates 0 follow-ups.
- `SKIP_COMMENTS` / `SKIP_VISITS`.

### Destination stage of each ticket

The legacy stores the **department where the ticket is** (`chamados_setor`) and the
**assignee of each department in separate columns**: `chamados_gdq` (Quality),
`chamados_ti` (IT), `chamados_ate` (Service), `chamados_gp` (Project Management).

| Situation in the service desk | Stage in Avião |
|---|---|
| `encerrado` / `encerrado parcialmente` | Done (`Concluído`) |
| IT department | In Development (`Em Desenvolvimento`) |
| Quality department **without** a Quality assignee | **Triage** (`Triagem`) |
| Quality department **with** a Quality assignee | **In Analysis** (`Em Análise`) |
| other open departments | In Development (`Em Desenvolvimento`) |

**Triage is the queue of what has no owner**; that is the product definition. The
first version of the importer separated Triage from In Testing by "went through IT
at some point" (any message with the IT department), which sent to Triage a
ticket that was already with someone from Quality.

Two subtleties that are costly if ignored:

- `chamados_gdq` **does not always point to someone from Quality** (there are records
  pointing to service, IT and PM). It only counts as an owner if the person has
  a Quality `usuarios_setor`; that is why the importer loads the set of
  Quality users before the loop.
- **The only assignee is the assignee of the current department.** "My ticket" is what I
  have to resolve now, not what I once commented on. The previous version
  turned every participant in `mensagens` into an assignee (3.5 per ticket,
  11,979 with 5 or more) and the "My tickets" filter returned everything the person
  had touched. The requester and creator are **not** included: whoever opened it stays in
  `createdById` and the client appears through the entity.
- The tickets SELECT builds the assignee columns from
  `COLUNAS_RESPONSAVEL_SQL` (derived from the department map). Listing them by hand made one
  run bring only `chamados_gdq`: 9,432 assignees instead of ~26,000, **with no
  error at all**. The importer logs `👤 N with assignee (X%)` and warns below
  50% for exactly that reason.
- Real expected coverage: **51%**. The rest explains itself: `representante`
  and `cliente` (9,296 tickets) have no assignee column; `chamados_ti` is almost
  never filled in; and owners who left the company (`usu_ativo = 0`) are not
  migrated, which takes ~11 thousand closed tickets out of the count.

Quick check after importing:

```sql
select s.name, count(*) from issues i join states s on s.id = i.state_id
where i.deleted_at is null group by s.name order by count(*) desc;
```

### Pitfalls already solved

- **P2000 (LengthMismatch)**: the legacy does not respect Prisma's column
  limits. `visita_periodo` reaches 59 characters in a `VarChar(50)` column and
  brought down the whole migration. Use the `bounded(value, size)` helper for
  any `@db.VarChar` column.
- **Tickets without a system** (`chamados_sistemas_id = 0`): 1 record, ignored with
  a warning; there is no destination project.
- **Visits**: the entity is not in the `visita` table; it comes from the first
  contact listed in `visita_contato_id` (table `responsaveis`).
  `visita_sistemas_id` (CSV) becomes `projectIds`.

## Contacts (the entities' contacts)

`migrate-sac-responsaveis.ts` brings the contact people of each agency: whoever
Quality calls, sends WhatsApp to and receives at the visit. They **have no login**:

| Legacy | Destination |
|---|---|
| `tiposresponsavel` (9) | `entity_contact_types` (`usuario_sistema` → `is_system_user`) |
| `responsaveis` (2,433, 1,874 active) | `entity_contacts` |

Run it **after** `migrate-sac.ts`: the entities and users must already
exist. Idempotent by `legacy_id` (unique per workspace); the second pass
compares field by field and only rewrites what changed in the legacy: a clean run
prints `0 criados, 0 atualizados, 2433 inalterados`.

Types are deduplicated **by name**, not by `legacy_id`: `seed.ts` already
creates the same nine (with `legacy_id`), and matching by id would create a second
"Secretário (a)". The title of type 3 comes with a trailing space in the legacy;
`limpar()` does the `trim` and is what makes both sides match.

Numbers from the full run and what the legacy loses:

- **6 without an entity** (`entity_id` null): 5 with `responsaveis_entidades_id` null
  and 1 pointing to an agency with `entidades_status <> 1`, which `migrate-sac.ts` does not
  migrate. They come in anyway; the contact exists, it just has no agency.
- **222 birthdays out of 893 filled in.** `responsaveis_nascimento` is a
  hand-typed `varchar(10)`: 337 are the literal `dd/mm/aaaa`, 221 are
  `00/00/0000`, and there are also `0000000000`, `re/tf/gree`, `30//05/76`, `.` and 2-digit
  years (`27/02/65`, ambiguous, deliberately discarded). Only `dd/mm/aaaa` and
  `aaaa-mm-dd` with a real date and year ≥ 1900 become `birth_date`; the rest is null and
  shows up as "Invalid birth date" in the summary.
- **83 linked to a `User`** by email (case-insensitive). The importer
  **does not create users**. Note that 142 contacts share
  `teste@teste.com.br` and 180 emails repeat; the legacy never had uniqueness
  here, so the same `user_id` may appear on more than one contact.
- **Phone: 100% usable.** All 2,433 have 10 or 11 digits, and
  `phone_digits` comes out with the country code (`55` + number): 819 with 12 digits, 1,614 with 13.
  It is the key the chat uses to match WhatsApp.
- **427 photos stay as a path only** (`2025/11/foto_10.jpg`). The binary is on the old
  intranet's filesystem and no PHP in this repository writes that
  column; the `photo` field keeps the relative path for a future download,
  in the same spirit as the `legacy_path` of `migrate-sac-files.ts`.
- Malformed emails (22: `zaira_gomes@brturbo.com,br`,
  `felipe@usuario@gmail.com`, `(67) 99187-5013@uc.com`…) are **preserved as
  they are**. They match no user and there is no reason to erase what the operator
  entered.

## Files (attachments)

`migrate-sac-files.ts` separates the **catalog** from the **binary**:

1. With no source configured: creates the attachment record with `attributes.legacy_path`
   and `attributes.pending_import = true`. Nothing is lost.
2. With `LEGACY_FILES_BASE=http://host` **or** `LEGACY_FILES_DIR=/mnt/sac`: downloads
   the binary, writes it to Plane's storage (S3 or disk, depending on the instance) and
   creates the corresponding `file_assets`.

To complete later:

```bash
LEGACY_FILES_BASE=http://<host-do-legado> PENDING_ONLY=true \
  bun run scripts/migrate-sac-files.ts
```

**Where the files are:** the paths are relative
(`arquivos_usuarios/AAAA/MM/<id>/arquivo.ext`, `arquivos_visitas/...`,
`arquivos_disco/...`). Host `10.1.2.32` (the database) does **not** serve them over HTTP and
`10.1.2.35` answers 200 to everything with a redirect page (false
positive); the script detects this and treats it as "unavailable". The real repository
has to be provided by whoever knows the infrastructure (the SMB share `//10.1.2.32/DEV`
is a candidate: mount it and use `LEGACY_FILES_DIR`).

## Legacy volumes (reference)

| Table | Records | Destination |
|---|---|---|
| `chamados` | 51,670 | `issues` |
| `mensagens` | 235,311 | `issue_comments` (+ 65,722 with attachment) |
| `chat_mensagens` | 2,077,348 | `chat_messages` |
| `chat` | 101,932 | `chat_sessions` |
| `posatendimento` | 11,837 | `issue_comments` (metadata `origem: posatendimento`) |
| `visita` | 903 | `technical_visits` |
| `arquivos` (virtual disk) | 609 | `file_assets` |
| `entidades` | 278 | `entities` |
| `usuarios` | 940 | `users` |
| `sistemas` | 112 | `projects` |
| `responsaveis` | 2,433 | `entity_contacts` |
| `tiposresponsavel` | 9 | `entity_contact_types` |

## Chat migration result (full run, ~21 min)

- **104,657 / 104,657 sessions** (65,878 native + 38,779 whatsapp), 2011‑11 → 2026‑07.
- **2,182,436 / 2,183,861 messages** (1,425 orphans: the conversation no longer exists in the legacy).
- **2,497 contacts** (dedupe by phone) and **7,691 attachments / 1.5 GB** written to storage.
- Protocol of the imported ones: `LEG-<chat_numero>` (+`-<chat_id>` on the 43 repeated numbers).
  Unique `legacy_id` in `chat_sessions`/`chat_messages` (migration `0008_legacy_import.sql`)
  guarantees idempotence.
- **38,453 media messages without a blob**: the legacy only stored a file in
  `chat_mensagens_arq_zap` between 12/2019 and 09/2023; outside that window what is left is the
  `tempstorage.download` link (written as `ext:<url>`, probably dead). Attachments of the **native**
  chat live on the old intranet's filesystem, not in MySQL.
- **22,418 sessions** whose legacy agent does not exist as a user in Plane are left with
  `assignedAttendantId` null, preserving the legacy name and id.

**Text sanitization**: the legacy has mojibake (UTF‑8 inside a latin1 column),
HTML entities (`&aacute;`), the `|br|` token and **whole base64 embedded in `<img>`**;
the last one would inflate Postgres by ~2 GB if copied as is. The script's sanitizer
handles all four cases.

**Not yet migrated** (no clear destination in the current product): `tickets*` (a parallel
ticket system, 140k), `cronograma*`, `chamados_homologacao`,
`chamados_percentual`, `alertaqualidade`, `quiz_*`, `checklist_*`, `portal_*`,
`log`/`logadmin`. Evaluate case by case whether they become a feature or stay only in the legacy.
