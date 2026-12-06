# Deploy

Test/staging server: **10.1.2.12** (Debian 12, 2 vCPU, 8 GB, root).
Directory: `/root/plane`. Orchestration: `docker compose -f docker-compose-local.yml`.
The application is served by the proxy on port **80** (`http://10.1.2.12`).

## Quick path: `deploy-homolog.sh`

The script at the repo root runs the whole recipe below, end to end, from the
development machine (on the branch that will go up, normally `preview`):

```bash
./deploy-homolog.sh                                       # everything
./deploy-homolog.sh up check                              # only some steps
SSHPASS='<root password>' ./deploy-homolog.sh             # password only for this command
```

Steps, in this order: `backup sync deps packages web admin live images up migrate check`.
Each one is idempotent; if one fails, fix it and rerun from there. The password
**never** goes into the repository or a commit. Without `SSHPASS` on the command, the script
reads `~/.config/plane/deploy.env` (outside the repository, `chmod 600`, one line
`SSHPASS='...'`; another path via `DEPLOY_ENV`).
A full deploy takes ~25 min (the web and image builds dominate).

> **Agents with the rtk hook:** the hook rewrites `rsync`, `git`, `grep`, `cat`
> typed in Bash and TRUNCATES the output (`... (N lines truncated)` shows up inside
> the redirected file itself). To inspect an `rsync --dry-run`, use
> `rtk proxy rsync ...`. Commands inside the script do not go through the hook.

## Step by step

```bash
# 1. Sync the code (from the local repository to the server)
rsync -az --delete --exclude-from=deploy-excludes.txt ./ root@10.1.2.12:/root/plane/

# 2. Dependencies (only when package.json changed)
cd /root/plane && pnpm install

# 2b. Workspace packages (@plane/utils, constants, types, i18n, editor...).
# web and admin read their `dist`: without this step the web build fails with
# `"getPaginaPath" is not exported by "../../packages/utils/dist/index.js"`.
# The dist NO LONGER goes in the rsync (deploy-excludes.txt): it is always built here.
pnpm turbo run build --filter="web^..." --filter="admin^..." --filter="live^..."

# 3. Frontend build — the .local Dockerfiles only COPY build/client, they do not build
# The web build NEEDS the collaborative editing server path embedded in the
# bundle, otherwise the page editor opens with the "Connection lost" banner.
VITE_LIVE_BASE_PATH=/live pnpm --filter web build
# The admin (god-mode) NEEDS the base path, otherwise assets are requested at
# /assets/... , nginx serves the web app's index.html and the screen opens BLANK.
VITE_ADMIN_BASE_PATH=/god-mode pnpm --filter admin build

# 3b. Build `live` (collaborative editing) — see its own section further below
pnpm turbo run build --filter=live
rm -rf apps/live/.deploy
pnpm --filter live deploy --legacy --prod apps/live/.deploy

# 4. Images
docker compose -f docker-compose-local.yml build \
  api-ts chat-backend web admin live proxy db-migrate seeder chat-migrate sac-migrator

# 5. Bring up + migrate
docker compose -f docker-compose-local.yml up -d api-ts chat-backend web admin live proxy
docker compose -f docker-compose-local.yml run --rm db-migrate     # Prisma (api-ts)
docker compose -f docker-compose-local.yml run --rm chat-migrate   # idempotent chat SQL
docker compose -f docker-compose-local.yml run --rm seeder
```

## Exclude from rsync (mandatory)

`node_modules/`, `.git/`, `.turbo/`, `coverage/`, `apps/web/build/`,
`apps/live/dist/`, `apps/live/.deploy/`,
`apps/chat-backend/media/`, `apps/chat-backend/generated/`, `.react-router/`,
`.next/`, `*.log` and — **critical** — `apps/web/.env`, `apps/admin/.env`,
`apps/space/.env`.

> **Why the `.env` files matter:** Vite embeds `VITE_API_BASE_URL` in the bundle. In
> production it must be **empty** (the proxy serves API and frontend on the same
> origin). If the development `.env` (`http://localhost:8001`) goes to the
> server, everyone's frontend starts calling the user's own machine.
> Check after the build:
> `grep -o 'VITE_API_BASE_URL[^,}]*' apps/web/build/client/assets/*.js` → it must
> show `VITE_API_BASE_URL||""`.
>
> **Watch the exclude path:** rsync patterns are relative to the TRANSFER
> ROOT. When syncing `apps/web/ → .../apps/web/`, the pattern
> `apps/web/.env` matches nothing — the right one there is `.env`. Always check
> `ls apps/web/.env` on the server before building.

## Root `.env` variables on the server

The `.env` in `/root/plane` does **not** go in the rsync (it belongs to the server). What each key does:

| variable | what it is for | without it |
|---|---|---|
| `IA_REQUISITOS_*` | requirements AI (its own section below) | feature off |
| `IA_DA_QUALITY_URL` | "Quality AI" service (search in the Quality wiki and the AI that answers with it), used in the "In the wiki" block of the request modal | default `https://ia.qualitysistemas.inf.br`; when down, the block shows "Nothing similar in the wiki." |
| `WIKI_DA_QUALITY_URL` | public address of the Quality wiki, only for the page cited by the AI whose id cannot be found | default `https://wiki.qualitysistemas.inf.br` |
| `INFORME_DA_QUALITY_URL` | Quality bulletin: suggestion links open `/document/<id>` | default `https://informe.qualitysistemas.inf.br` |
| `IA_DA_QUALITY_TIMEOUT_MS` / `IA_DA_QUALITY_RESPOSTA_TIMEOUT_MS` | cap for the search (while typing) and for the AI answer (on clicking "Suggest solution") | `6000` / `30000` |
| `CHAT_SERVICE_TOKEN` | secret for the internal routes the chat bot calls on api-ts (ombudsman, résumé, manager e-mail). The SAME value goes to both services via compose | those routes answer 503 and the bot's "action" step warns and moves on |
| `PLUGIN_BRIDGE_SECRET` | signs the `/plugin-sdk/backend/*` proxy to each plugin's backend (backup-manager uses it) | the proxy answers 503; there is no default value anymore |
| `CHAT_PUBLIC_URL` | public address Z-API uses to download media and files for bulk messaging | default `http://localhost/chat-api`: Z-API cannot reach it, and bulk messaging falls back to base64 |

`CHAT_SERVICE_TOKEN` and `PLUGIN_BRIDGE_SECRET` were generated on 22/09/2026 with
`openssl rand -hex 32`. Changing one of them is just editing the `.env` and
`docker compose -f docker-compose-local.yml up -d --force-recreate api-ts chat-backend`.
The backup of the previous `.env` stays in `/root/backups/env-*.bak` on every deploy.

SMTP (e-mail for "forgot password", notices) does **not** come from the `.env`: it is configured in
*Settings → E-mail (SMTP)* and stored in the database. The api-ts `SMTP_*` variables
are only a fallback and compose does not pass them on.

## Post-deploy data scripts (idempotent, run in `sac-migrator`)

Run in the 22/09/2026 deploy. Only repeat if the database is reimported:

```bash
C="docker compose -f docker-compose-local.yml run --rm sac-migrator bun run"
DRY_RUN=true $C scripts/fix-legacy-visit-status.ts   # service desk visits with the right status
$C scripts/fix-legacy-visit-status.ts
$C scripts/fix-papeis-legado.ts                      # role 10 and field departments
$C scripts/import-pos-atendimento.ts                 # after-service follow-up from legacy MySQL
# virtual disk → wiki "Processos" page: the 8 legacy files are in
# /root/legado/arquivos_disco on the server and are mounted into the container
docker compose -f docker-compose-local.yml run --rm \
  -v /root/legado/arquivos_disco:/legado/arquivos_disco:ro -e DISCO_DIR=/legado/arquivos_disco \
  sac-migrator bun run scripts/import-wiki-legado.ts
```

Result on 22/09/2026: 730 visits corrected to Completed, 11,609 after-service follow-ups
imported, "Processos" page with 8 attachments.

**`fix-papeis-legado.ts` with `REATIVAR_CAMPO=true` was deliberately NOT run:** it
would reactivate dozens of external sales consultant accounts as Viewer
(read access to tickets). That is an access decision for the system owner.

The yearly number N-YYYY and `completed_at` are backfilled inside the migrations themselves.

## Attachments: `apimedia` volume (mandatory)

Without S3 configured (*Settings → Storage*), api-ts writes attachments
to disk, at `/app/media`. Until 22/09/2026 that path **had no volume**: files
lived in the container layer and vanished on every deploy (which recreates the
container), and what was there was the development machine's `apps/api-ts/media`
folder baked into the image.

Now `api-ts` and `sac-migrator` mount the named volume `plane_apimedia` at
`/app/media` (importers write where the API reads), and `apps/api-ts/media/` was removed
from the rsync. Check:

```bash
docker inspect plane-api-ts --format '{{range .Mounts}}{{.Name}} -> {{.Destination}}{{println}}{{end}}'
# plane_apimedia -> /app/media
```

Back up the attachments together with the database:
`docker run --rm -v plane_apimedia:/m -v /root/backups:/b alpine tar czf /b/media-$(date +%F).tgz -C /m .`

The database has more file records (`file_assets`) than files on disk:
the binaries of the legacy service desk attachments were never copied (old pending item, see
`.claude/MIGRACAO_LEGADO.md`).

## Mandatory rebuild of the migration images

`db-migrate`, `seeder`, `chat-migrate` and `sac-migrator` use the same Dockerfiles
as api-ts/chat-backend, but are **not rebuilt along with** the runtime
services. If you only rebuild api-ts/chat-backend, the importers keep
running the old code.

## Importers (see `.claude/MIGRACAO_LEGADO.md`)

```bash
docker compose -f docker-compose-local.yml run --rm sac-migrator
docker compose -f docker-compose-local.yml run --rm sac-migrator bun run scripts/migrate-sac-responsaveis.ts
docker compose -f docker-compose-local.yml run --rm sac-migrator bun run scripts/migrate-sac-files.ts
docker compose -f docker-compose-local.yml run --rm chat-backend bun run scripts/migrate-sac-chat.ts
```

All are idempotent. The legacy MySQL (10.1.2.32) is reachable from the server.

The `sac-migrator` service is the same for the three api-ts importers — only the
`command` changes. **Order matters**: `migrate-sac.ts` first (creates entities and
users), otherwise the assignees come in without an agency and without a link to a user.

## Database reset (test environments only)

```bash
docker compose -f docker-compose-local.yml stop api-ts chat-backend
docker exec plane-plane-db psql -U plane -d postgres -c "DROP DATABASE IF EXISTS plane WITH (FORCE);"
docker exec plane-plane-db psql -U plane -d postgres -c "CREATE DATABASE plane OWNER plane;"
# then: db-migrate → chat-migrate → seeder → importers
```

Back up first, if in any doubt:
`docker exec plane-plane-db pg_dump -U plane -d plane --clean --if-exists | gzip > /root/backups/plane-$(date +%F-%H%M).sql.gz`

## Collaborative page editing (`live` service)

The project page (wiki) editor is collaborative: the browser opens a
WebSocket to the `apps/live` service (Hocuspocus/Yjs), which reads and writes the
page description through the API. With that service down, the page **opens and lets you
type**, but with the red banner **"Connection lost — We are having trouble
connecting to the server. Your changes will be synced and saved every
10 seconds."** in the header.

There are **three** pieces, and missing any one reproduces the same banner:

| piece | where | what happens if missing |
|---|---|---|
| `live` service | `docker-compose-local.yml` | nobody answers the WebSocket |
| `/live/` route | `apps/proxy-ts/nginx.conf` | the handshake falls to the web app and returns HTML |
| `VITE_LIVE_BASE_PATH=/live` | **web build** | the browser tries `ws://origin/collaboration` |

### The variable is BUILD-time, not runtime

`VITE_LIVE_BASE_PATH` is embedded in the bundle by Vite (`define: process.env`),
like `VITE_API_BASE_URL` and `VITE_ADMIN_BASE_PATH`. Restarting the container
changes nothing: you must **rebuild web**.

```bash
VITE_LIVE_BASE_PATH=/live pnpm --filter web build
# check AFTER the build (it must show up, with /live inside):
grep -o 'VITE_LIVE_BASE_PATH:"[^"]*"' apps/web/build/client/assets/*.js
```

If the search returns nothing, or returns `VITE_LIVE_BASE_PATH||""`, the bundle
came out without the path and the banner comes back.

### Building `live` — and the `pnpm deploy` trap

`Dockerfile.live.local` only COPIES (same pattern as web and admin). But live's `dist`
does **not embed the dependencies** (`express`, `@hocuspocus/*`,
`@plane/editor`, `sharp`…) and pnpm's `node_modules` is a web of symlinks
that Docker's `COPY` does not follow. That is why the `pnpm deploy` step exists, which
materializes that tree in `apps/live/.deploy`:

```bash
pnpm turbo run build --filter=live                     # generates apps/live/dist
rm -rf apps/live/.deploy
pnpm --filter live deploy --legacy --prod apps/live/.deploy
pnpm install                                           # ← MANDATORY, read below
```

> **`pnpm deploy --prod` PRUNES the whole workspace's `node_modules`.** After
> it, `apps/web/node_modules`, `packages/*/node_modules` etc. are empty and
> any following build dies with
> `ERR_PNPM_OUTDATED_LOCKFILE` / `pnpm install --production`. The fix is a
> normal `pnpm install` — so **run `pnpm deploy` last**, after the
> web and admin builds, and always with `pnpm install` right behind it.
>
> `--legacy` is also mandatory: without it pnpm 10+ refuses
> (`ERR_PNPM_DEPLOY_NONINJECTED_WORKSPACE`).
>
> `.deploy` only needs to be redone when `apps/live/package.json` changes.

The image uses `node:22-bookworm-slim`, **not Alpine**: `sharp` and the other native
binaries come resolved by the host (Debian/glibc) and on Alpine's musl the
process dies on the first `import`.

### Service variables

| variable | value on the server | why |
|---|---|---|
| `PORT` | `3100` | live's express port |
| `API_BASE_URL` | `http://proxy` | live builds paths **without** `v1` (`/api/users/me/`); the proxy's nginx translates to `/api/v1/...` |
| `LIVE_BASE_PATH` | `/live` | must match the build's `VITE_LIVE_BASE_PATH` |
| `LIVE_SERVER_SECRET_KEY` | `plane-live-secret` | protects only `/live/pdf-export/` and `/live/convert-document/`; never goes to the browser |
| `REDIS_URL` | `redis://plane-redis:6379/` | without it each replica would have its own copy of the document |
| `CORS_ALLOWED_ORIGINS` | site origins | applies to HTTP routes; WebSocket does not go through CORS |

`live` **must not** go into the proxy's `depends_on` as a reverse dependency
(`live` → `proxy` → `live` is a cycle). Not a problem: nginx resolves the name on
every request (`resolver` + upstream in a variable), so the startup order
does not matter.

### Check afterwards

```bash
docker compose -f docker-compose-local.yml ps live          # Up
curl -s -o /dev/null -w "%{http_code}\n" http://10.1.2.12/live/health/   # 200

# what really matters: the handshake must return 101
curl -s -i -N --max-time 8 \
  -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
  "http://10.1.2.12/live/collaboration?documentType=project_page" | head -3
# HTTP/1.1 101 Switching Protocols
```

`200` instead of `101` = nginx answered without passing the upgrade along (missing
`proxy_http_version 1.1` + `Upgrade`/`Connection` in the `/live/` location).
`404`/HTML = the `/live/` route does not exist and the request fell to the web app.

## backup-manager plugin

The **Backup Manager** plugin (its own repository, `~/dev/backup-manager-plugin`) runs
alongside Plane: the frontend is a `.zip` uploaded to the registry (`POST /api/v1/plugins/`) and the
backend is a separate stack, with its own Postgres, Redis and MinIO.

Its deploy has a script and recipe **in the plugin repository**:
`backup-manager-plugin/deploy-homolog.sh` and the "Deploy to staging" section of the README
there. None of it goes into Plane's `./deploy-homolog.sh`.

```bash
SSHPASS='<root password>' PLANE_API_KEY='<an admin API key>' ./deploy-homolog.sh
```

What stays on the server (10.1.2.12), outside Plane's compose:

| container | port | what for |
|---|---|---|
| `backup-backend` | internal 8090 | plugin backend, on the `plane_dev_env` network (api-ts reaches it by name) |
| `backup-manager-bm-postgres-1` | internal | the plugin's own database (`bm_*`) |
| `backup-manager-bm-redis-1` | internal | BullMQ queues |
| `backup-manager-bm-minio-1` | 9010 / 9011 | the plugin's S3 storage (Plane already uses 9000/9001) |
| `backup-manager-bm-nginx-1` | 8091 | only `/v1/ingest/*`, `/v1/webhooks/*` and `/health` |

Contact points with Plane:

- `PLUGIN_BRIDGE_SECRET` in the root `.env` signs the `/api/v1/plugin-sdk/backend/*` proxy.
  The plugin's `.env` (`/root/backup-manager-plugin/infra/.env`, chmod 600) has the **same**
  value, copied on the server itself.
- `manifest.backend.baseUrl` is internal: `http://backup-backend:8090`. That is why the backend
  joins the docker network of Plane's compose (`plane_dev_env`).
- Plugin permissions (`backup-manager.view/request/download/delete/admin`) are
  granted per role in the `plugin_permission_grants` table (no screen yet). They are
  granted to role 20 (administrator) and, without `delete`/`admin`, to 18 (project
  manager). Instance admins get all of them by definition.
- Upload requires an instance admin, superuser or the IT group (`requireUploader`), and the
  version must be greater than the installed one.

`api-ts` keeps the plugin's non-secret config (`plugin_configs`, `instance` scope) and the
plugin backend reads a local copy: the plugin itself syncs on open, with a
logged-in administrator.

### Large plugin proxy response arrived corrupted

`POST /api/v1/plugin-sdk/backend/...` with a ~169 KB response reached the browser with a
`Content-Length: 0` stuck at the end of the JSON (`Unexpected non-whitespace character after
JSON at position 169086`). The proxy ALWAYS returned the body as a stream (`resp.body`), Bun
answered `Transfer-Encoding: chunked` and nginx, which spoke **HTTP/1.0** with api-ts,
appended that remainder to the body. Fixed on both sides:

- `apps/api-ts/src/utils/proxy-response.ts`: only continuous-stream responses (SSE) keep
  streaming; the rest goes with a known length.
- `apps/proxy-ts/nginx.conf`: `proxy_http_version 1.1` + `Connection ""` in the
  `/api/v1/` and `/api/(.*)` locations.

The second part only takes effect once the proxy is rebuilt (`build proxy` + `up -d proxy`).

## Post-deploy validation

```bash
curl -o /dev/null -w "%{http_code}\n" http://10.1.2.12/                    # 200
curl -o /dev/null -w "%{http_code}\n" http://10.1.2.12/api/v1/health/      # 200
curl -o /dev/null -w "%{http_code}\n" http://10.1.2.12/chat-api/health/    # 200
curl -o /dev/null -w "%{http_code}\n" http://10.1.2.12/live/health/        # 200
```

The root `./e2e-smoke.sh` (25 checks) runs against any environment.
`API` is the **origin**, not the prefix — the script already appends `/api/v1` and `/auth`:

```bash
API=http://10.1.2.12 CHAT=http://10.1.2.12/chat-api WEB=http://10.1.2.12 \
PSQL="sshpass -p PASSWORD ssh -o StrictHostKeyChecking=no root@10.1.2.12 docker exec -i plane-plane-db psql -U plane -d plane -tA" \
./e2e-smoke.sh
```

> Passing `API=.../api/v1` makes every URL become `/api/v1/api/v1/…` (404), and
> **forgetting `PSQL`** makes the migrated-data checks query the LOCAL
> database — they pass without touching the server. Always check both.
>
> **No quotes inside `PSQL`.** The script expands `$PSQL` unquoted to
> split the arguments, and bash does word splitting but does **not** remove quotes
> in that expansion: `-p 'password'` reaches sshpass as `'password'` with the quotes,
> ssh fails silently and the three checks in section 4 report "error" as if the migrated
> data had vanished.

## Requirements-gathering AI (ghost text + analysis on save)

Feeds the routes of the `apps/api-ts/src/modules/ia-requisitos/` module:

| route | when | service |
|---|---|---|
| `POST /api/v1/workspaces/:slug/ia/sugestao-de-requisito/` | while typing | `POST {base}/sugerir` |
| `POST /api/v1/workspaces/:slug/ia/analise-de-chamado/` | on clicking save | `POST {base}/analisar` |
| `POST /api/v1/workspaces/:slug/ai-assistant/improve-text/` | on "Improve with AI" | `POST {base}/melhorar` |
| `GET\|PATCH /api/v1/workspaces/:slug/ia/configuracao/` | what each workspace decides | — (database) |

The variables below apply to the SERVER (address, format, credential) and go
in the root `.env` — `docker-compose-local.yml` already passes them to `api-ts`. What
each workspace turns on or off lives in the database, in the next section.

| variable | what it is for | default |
|---|---|---|
| `IA_REQUISITOS_URL` | service base address (e.g. `http://10.1.2.189:8101`) | empty → feature **off** |
| `IA_REQUISITOS_FORMATO` | `aviao`, `openai`, `llamacpp` or `ollama` | `aviao` |
| `IA_REQUISITOS_CHAVE` | credential; **never** reaches the browser | empty |
| `IA_REQUISITOS_MODELO` | model name, for the formats that ask for it | empty |
| `IA_REQUISITOS_TIMEOUT_MS` | wait cap for suggestion and analysis | `5000` |
| `IA_REQUISITOS_ENABLED` | extra switch, to turn off without losing the configuration | `true` |
| `IA_REQUISITOS_OCR_URL` | text extraction from screenshots | `${IA_REQUISITOS_URL}/ocr` |
| `IA_REQUISITOS_OCR_TIMEOUT_MS` | OCR wait cap | `1500` |

**Off is the default.** Without `IA_REQUISITOS_URL` the suggestion answers `200` with
`{"sugestao": "", "faltando": []}` and the analysis with `{"aceitacao": null, …}`;
nobody notices a difference when writing a ticket. The same goes for a service that is down,
an error, a timeout and a nonexistent format — **working does not depend on the AI
being up**, so there is no scenario where the AI takes down the editor or blocks
saving.

### Switching provider

It is just changing an environment variable and restarting `api-ts` — no code changes:

```bash
# local model (default)
IA_REQUISITOS_URL=http://10.1.2.189:8101
IA_REQUISITOS_FORMATO=aviao
IA_REQUISITOS_CHAVE=<the key from capi_api.py>

# any service that speaks the OpenAI protocol (vLLM, LM Studio, OpenRouter…)
IA_REQUISITOS_URL=https://api.openai.com
IA_REQUISITOS_FORMATO=openai
IA_REQUISITOS_CHAVE=sk-...
IA_REQUISITOS_MODELO=gpt-4o-mini

# llama.cpp served directly
IA_REQUISITOS_URL=http://10.1.2.189:8083
IA_REQUISITOS_FORMATO=llamacpp

# ollama
IA_REQUISITOS_URL=http://10.1.2.189:11434
IA_REQUISITOS_FORMATO=ollama
IA_REQUISITOS_MODELO=qwen2.5:7b
```

```bash
docker compose -f docker-compose-local.yml up -d --force-recreate api-ts
docker compose -f docker-compose-local.yml logs api-ts | grep ia-requisitos
```

Getting the format name wrong **does not bring the server down**: it falls back to the
off behavior and logs `[ia-requisitos] IA_REQUISITOS_FORMATO="…" não existe` in the
log — the first thing to check when the suggestion "vanished".

A new provider is **one file in `apps/api-ts/src/modules/ia-requisitos/provedores/`
and one line in the map** of `provedores/index.ts`. Each provider implements the three
methods of the interface: `sugerir` (ghost text), `analisar` (analysis on save)
and `melhorar` (the "Improve with AI" button).

> The credential stays only in the server process. If it shows up in
> `apps/web/.env` or in any frontend bundle, it is in the wrong place — the
> browser talks only to Plane.

### Analysis on save

`POST /api/v1/workspaces/:slug/ia/analise-de-chamado/` runs the full acceptance
checklist, applies the rules of Lesson 18-3 and the five whys, and returns the
score. Same permission as the sibling route (whoever can open a ticket in the project), same
LGPD trail — events are told apart by `metadata.operacao`
(`sugestao` or `analise`) on the Audit screen.

```jsonc
// request
{
  "campo": "chamado",          // "chamado" | "comentario"
  "titulo": "…", "descricao": "…", "comentario": "…",
  "project_id": "…",           // or issue_id of an existing ticket
  "issue_id": "…", "tipo": "correcao", "entity_id": "…",
  "contexto": { }              // reserved for what the screen knows and the database does not yet
}
```

```jsonc
// response — always 200
{
  "aceitacao": 62,             // 0–100, or null when there was NO score
  "analisado": true,           // the same, spelled out
  "blocos": [{"bloco": "Números", "percentual": 0, "faltando": ["Falta um exemplo numérico."]}],
  "porques": ["Por que o total sai errado? …"],
  "feedback": "short text saying what to improve",
  "sugestoes": ["snippet ready to paste"]
}
```

**`aceitacao: null` is the case that matters most.** AI off, down, with an
error, too slow or an unusable response → `null` and `analisado: false`, with
200. What blocks saving is the SCREEN, and only with a score in hand: **even in
`exigir` mode the route blocks nothing** — locking the ticket because a service is
unavailable would be worse than not having the feature.

In the native provider (`aviao`) the score comes from the service's deterministic checklist.
In the other formats it is **recalculated as the average of the blocks** the model
itself returned, so the screen's gauge never contradicts the list right below
it; a model that does not return the requested JSON results in an empty analysis.

### Improve with AI

`POST /api/v1/workspaces/:slug/ai-assistant/improve-text/` is the button that already
existed in the description and the comment box. It chooses who improves the text
**in this order** (`apps/api-ts/src/modules/ai/melhoria-de-texto.ts`):

1. **The workspace's default, active `AiProvider`** — whoever registered a large model in
   *Settings → AI Providers* keeps using it with the same prompt as
   before. Nothing changes for those who already used it.
2. **Requirements AI** — `POST {base}/melhorar`, with `{"texto", "campo",
   "contexto"}` and response `{"texto", "mudou", "avisos", "aceitacao"}`. The
   Lesson 18-3 methodology is not in the prompt: the service knows how to apply it.
   In the generic formats (`openai`, `llamacpp`, `ollama`) it travels in the prompt,
   as in the other routes.
3. Neither: `400` with "No AI provider configured".

**The author decides, not the server** (Part 3 of the contract). The route delivers the
proposal and the data for the screen to show the author's text and the AI's side by side,
with the diff; it does not veto because of a guard suspicion or a checklist score.

```jsonc
// response — 200
{
  "response": "<p>the AI's proposal</p>",   // the "after" of the diff
  "original": "<p>what the author wrote</p>",
  "mudou": true,
  "avisos": {                               // guard suspicions: they inform, they do not veto
    "perdidos":   ["4.2.1"],                // may have disappeared from the original
    "inventados": []                        // may not come from the original
  },
  "aceitacao": {"antes": 12, "depois": 68}  // reference, or null when there was no score
}
```

`mudou: false` is the honest case of the service not having produced a proposal: it comes with
`200` and a `detail` saying so — never "content updated" without having
updated. Only the native format (`aviao`) produces `avisos` and `aceitacao`; in the
generic ones they arrive absent and stay that way (empty lists and `null`), because
guard and checklist are the service's computations, not the model's opinion.

Unlike suggestion and analysis, here **failure becomes an error on screen** (`502`):
whoever clicked is waiting for the text, and showing "improved" without having improved anything
would be worse. The wait cap is its own (`IA_REQUISITOS_MELHORIA_TIMEOUT_MS`, 30
s), not the suggestion's. LGPD trail on both paths, told apart by
`metadata.servico` (`ai-provider` or `ia-requisitos`) and with
`metadata.operacao = "melhoria"`.

The body accepts optional `project_id`/`issue_id`; when given, the context is
taken from the database and the project permission is required, as in the sibling routes.

### Per-workspace configuration

Lives in `WorkspaceSetting`, key `ia_requisitos` — a key/value table that already
exists, **no migration**. Read on every call: turning on and off takes effect immediately, without
restarting `api-ts`.

| key | what it is for | default |
|---|---|---|
| `fantasma_ativo` | the ghost text while typing | `true` |
| `analise_ativa` | the analysis on save | `true` |
| `analise_em_comentarios` | the analysis also in the comment box | `true` |
| `modo` | `avisar` \| `exigir` \| `silencioso` | `avisar` |
| `minimo_aceitacao` | minimum score; only used in `exigir` mode | `70` |
| `mostrar_indicador` | the % gauge in the modal | `true` |
| `melhoria_ativa` | "Improve with AI" may fall back to the requirements AI | `true` |

- **avisar** (warn) — shows the analysis and lets you save anyway. This is the default.
- **exigir** (require) — below `minimo_aceitacao` the SCREEN blocks saving, with what is
  missing in plain view. Must never be the default for whoever installs Avião.
- **silencioso** (silent) — analyzes and stores, without interrupting.

`melhoria_ativa` set to `false` returns the button to the old behavior: without a registered
`AiProvider` it goes back to warning that there is no provider. The settings screen
does not have this switch yet — it exists for whoever needs to
turn off text output through the API.

```bash
# read: any workspace member (the screen needs to know whether to show the indicator)
curl -H "X-Api-Key: $TOKEN" http://localhost:8000/api/v1/workspaces/quality/ia/configuracao/

# write: only whoever administers the workspace (level 20); partial, send only what changed
curl -X PATCH -H "X-Api-Key: $TOKEN" -H "Content-Type: application/json" \
  -d '{"modo": "exigir", "minimo_aceitacao": 85}' \
  http://localhost:8000/api/v1/workspaces/quality/ia/configuracao/
```

The read adds `ia_disponivel`, which says **whether** a provider is configured
on the server — never which one, where, or with what key. It lets the screen avoid
promising a feature that will never respond.

A missing key falls back to the default in the table above; a wrong-typed value, a nonexistent
mode or a percentage outside 0–100 are corrected on read, and unreadable
content in the database **does not bring the route down** — it becomes the defaults and logs the warning.

The seeder (`apps/api-ts/scripts/seed.ts`) ensures the configuration in the `quality`
workspace is **on, `avisar` mode**. It runs on every `docker compose up` and only creates
what is missing: an adjustment an administrator made on screen is not undone.

## HTTPS proxy (10.1.2.8) — Nginx Proxy Manager

`plane.qualitysistemas.inf.br` resolves to **10.1.2.8**, an Nginx Proxy Manager
(container `reverse-proxy-app-1`, host 92) that forwards to 10.1.2.12:80.
The same machine serves several company systems — touching it there affects more people.

Host 92 needs `proxy_buffering off` in `location /`. Without it nginx
holds back the SSE events and real time dies **only over HTTPS**: through the direct IP
it works, which makes the problem look like the application's. Symptom measurement —
12 s listening to `/api/v1/workspaces/quality/realtime/stream/`:

| path | received |
|---|---|
| `http://10.1.2.12` | 246 bytes (connect + event) |
| `https://plane.qualitysistemas.inf.br` | **0 bytes** |

```nginx
location / {
  proxy_http_version 1.1;
  proxy_buffering off;      # ← without this SSE does not get through
  proxy_cache off;
  proxy_read_timeout 3600s;
  include conf.d/include/proxy.conf;
}
```

> **The right way is to paste this into the host's _Advanced_ tab in the panel** (`http://10.1.2.8:81`).
> Editing `/data/nginx/proxy_host/92.conf` directly works right away, but
> Nginx Proxy Manager regenerates the file from its database as soon as
> someone saves the host through the interface — and real time drops again, without warning.

### WebSocket over HTTPS: nothing to do (measured on 24/08/2026)

`/live` is a WebSocket, and the natural suspicion was that it needed one more
setting on host 92 — as happened with SSE. **It does not.** The host already
passes the upgrade along and already keeps the connection open; the `proxy_read_timeout 3600s` in the
recipe above covers the WebSocket along with SSE, and Hocuspocus also sends a
ping every ~30 s.

```bash
curl -s -i -N --http1.1 --max-time 10 \
  -H "Connection: Upgrade" -H "Upgrade: websocket" \
  -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
  "https://plane.qualitysistemas.inf.br/live/collaboration?documentType=project_page"
# HTTP/1.1 101 Switching Protocols   ← openresty, via 10.1.2.8
```

Project page opened through `https://plane.qualitysistemas.inf.br`, **idle for 220 s**:
the `wss://` did not drop once and the banner did not appear. If it ever drops
at around 60 s, then it is host 92's `proxy_read_timeout` — and the fix is
the same recipe, in the _Advanced_ tab, never in the file.

## Pitfalls already solved (do not reintroduce)

- **Chat Prisma client**: generated in `apps/chat-backend/generated/`, **outside
  `src/`**, because compose mounts `./apps/chat-backend/src:/app/src` and the volume
  hid the image's client (`Cannot find module '@/generated/prisma'`). The
  Dockerfile copies `/app/generated` and `/app/bunfig.toml`.
- **Service desk importer with a populated database**: comment dedupe is done in
  memory (a single `SELECT`). `issue_comments` has no index on
  `(external_source, external_id)`; the per-row `findFirst` made reimport
  O(n²) (~8 h). If it ever becomes necessary to dedupe in the database, create the index first.
- **Blank god-mode**: the admin is served at `/god-mode/`, but Vite embeds the
  asset path in the build. Without `VITE_ADMIN_BASE_PATH=/god-mode` they come out
  as `/assets/…`, nginx matches the web app and returns HTML instead of JS/CSS
  (`Failed to load module script … MIME type "text/html"`). Check after the
  build: `grep -o '"/god-mode/assets/[^"]*"' apps/admin/build/client/index.html`.
- **User who changed e-mail in the legacy system**: the identity is the service desk id
  (`username = sac_<id>`), not the e-mail — otherwise `create` blows the `username`
  unique constraint and brings down the whole migration.
