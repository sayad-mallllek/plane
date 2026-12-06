# TV Panels (W18, revised in W22)

Date: 2026-09-23 · Worker W18; revised on 2026-09-22 by W22 (Leaflet map,
§8, and panel open to any workspace member, §3).

WALL screens, full screen, that open **without login** with one API key per
TV, or with the session of someone already logged in.
They replace the old `/:workspaceSlug/painel/:setor`, which required login and only had
IT and Quality.

Legacy reference: `siteintranet/intranet/painel/` (IT and Quality
panel), `siteintranet/intranet/chatger/` (service tabs) and
`siteintranet/backup/relatorio_backup.php` (backups).

## 1. The five screens

| URL | What it shows |
| --- | --- |
| `/:slug/painel/ti` | Pending, Assigned, In development, Done and Sent |
| `/:slug/painel/qualidade` | Verify, Analyze, Approve and Approved, with a percentage |
| `/:slug/painel/atendimento` | The 6 chat tabs, switching by themselves, and the agents sidebar |
| `/:slug/painel/mapa` | Mato Grosso do Sul with each entity's open tickets |
| `/:slug/painel/backups` | Entities without a backup and the uploads of the period |

URL parameters (a TV only knows how to open an address): `?key=` the panel key,
`?intervalo=` the seconds between rotations of the service tabs (default 15),
`?som=1` to leave the sound-alert button blinking (the browser still requires
a click), `?uf=` and `?dias=` on the backups panel, and the filters of the
interactive backups panel (`?interativo=1`, `?entidade=`, `?sistema=`, `?situacao=`,
`?ordem=`, see §9).

All of them live in `/:slug/painel/:painel`, OUTSIDE the workspace layout
(`apps/web/app/(all)/painel/[workspaceSlug]/[painel]/page.tsx`): the page does not
use any store that depends on login.

## 2. File map

```
apps/api-ts/src/modules/painel-tv/
  chaves/       chave.ts (pure: generate, hash, scope, read from the request)
                chave.errors.ts · chave.dao.ts · chave.service.ts
  quadro/       colunas.ts (column mapping, pure) · quadro.dao.ts · quadro.service.ts
  mapa/         mapa.ts (pure) · mapa.dao.ts · mapa.service.ts · dados.ts
                dados/municipios-ms.json · dados/entidades-legado.json
  backups/      fonte.ts (contract + empty source) · legado.ts (legacy rules, pure)
                atrasados.ts · painel-de-backups.ts (pure) · historico.ts (pure)
                mysql.fonte.ts · backups.dao.ts · backups.errors.ts · backups.service.ts
  servidores/   status.ts (contract + pure rule) · status.gateway.ts
  atendimento/  atendimento.service.ts (passes through to the chat)
  rotas-da-tv.ts        /api/v1/tv/:slug/... (key OR session)
  rotas-de-gestao.ts    /workspaces/:slug/tv-panels/... (panel.manage)

apps/chat-backend/src/painel/
  painel-regras.ts (tabs and times, pure) · painel.service.ts · rotas.ts (internal route)

apps/web/core/components/painel-tv/
  painel-helpers.ts (pure) · cores.ts · use-painel-tv.ts · moldura.tsx
  painel-da-tv.tsx (picks the panel by map, no `if`)
  quadro/quadro-tv.tsx · atendimento/atendimento-tv.tsx
  mapa/mapa-tv.tsx · mapa/mapa-de-ms.tsx (Leaflet) · mapa/mapa-de-reserva.tsx (SVG)
  mapa/mapa-helpers.ts (pure) · mapa/mapa-do-painel.css · mapa/dados/ms-municipios.geo.json
  backups/backups-helpers.ts (pure: types, filters, sorting) · backups/backups-tv.tsx
  backups/filtros-de-backup.tsx · backups/historico-de-backups.tsx · backups/use-backups.ts
  gestao/{chaves-de-painel,colunas-do-painel}.tsx
apps/web/core/services/painel-tv.service.ts · core/hooks/use-paineis-de-tv.ts
```

## 3. Panel key

- `PainelChave` model (`panel_keys`, migration `20260923110000_paineis_de_tv`):
  name, scope, active, last used, who created and who revoked. **Only the SHA-256
  hash and the last four characters are stored**; the value appears once,
  at creation, and not even the management screen reads it afterwards.
- Prefix `ptv_` + 32 bytes in base64url.
- Scope: `ti`, `qualidade`, `atendimento`, `mapa`, `backups` or **`todos`** (the
  general key, which is the screen's default and also opens future panels).
- It travels in the `X-Panel-Key` header; the page also accepts `?key=` in the URL,
  because that is how the TV opens it, and the front end then sends it in the header.
- Limit of 120 requests per minute PER IP and PER KEY (`checkRateLimit`).
- Creating and revoking go into the LGPD (Brazilian data protection law) trail (`audit_logs`, entity `panel_key`).
- New action in the matrix: **`panel.manage`** (default: admin only). No check
  by role number.

**Two entry doors** on the data routes, in this order:

1. panel key: opens with no login at all, within the stored scope;
2. Plane session: **any active workspace member** opens it without a key, whatever
   their role.

No key and no session is 401; the session of someone outside the workspace is 403; a key outside
the scope is 403. `resolveUsuarioOpcional` (`middleware/auth.ts`) was extracted from
`authPlugin` precisely for this: it resolves the credential without refusing.

The session door required `report.view` until W22. The product owner changed it: the
panel is the room's TV, what it shows is already on the ticket screens everyone
opens, and requiring the report action left half the team out of a
screen that stays on the wall. What decides now is `requireWorkspaceMember`. Key
MANAGEMENT did not change: it stays under `panel.manage`.

## 4. Routes

Data (read-only, `/api/v1/tv/:slug/...`, mounted BEFORE `apiApp` so they do not
inherit the global `authPlugin`):

| Route | What |
| --- | --- |
| `GET /me/` | workspace name and how the caller got in (key or session) |
| `GET /quadro/:painel/` | `ti` or `qualidade`; accepts `project_ids`, `entity_id` |
| `GET /atendimento/` | passes through to the chat (see §7) |
| `GET /mapa/` | points, sidebars and overdue backups |
| `GET /backups/` | `uf`, `dias` (1 to 30) |
| `GET /backups/historico/` | `entidade` (id in Plane, required), `sistema` (1, 3, 4 or 8), `dias` (1 to 180, default 30) |
| `GET /stream/` | event stream (SSE) of ticket and request |

Management (`/workspaces/:slug/tv-panels/...`, `panel.manage`): `GET/POST keys/`,
`POST keys/:id/revoke/`, `GET/PUT/DELETE columns/:painel/`.

SSE is read through `fetch` (not `EventSource`) so the key travels in the
HEADER: with `EventSource` it would have to go in the URL, and URLs end up in proxy logs
and in history. nginx (`apps/proxy-ts/nginx.conf`) got its own `location`
for `/api/tv/<slug>/stream/`, with no buffering and a long read.

## 5. IT and Quality columns

A column is DATA: `{chave, rotulo, cor, etapas[], responsavel?, concluidoEmDias?,
noTotal?, alerta?}`. `alerta: false` leaves the column's urgent items out of the stalled-customer
banner (IT default: Done, which is already Quality's approval;
In Development is not a Quality column, so there only IT alerts). Each
ticket goes into ONE column, the first that wants it, so the
panel total is the sum of the columns, like the legacy "(11/134)".

Default (`quadro/colunas.ts`). The stage names in parentheses are the stored state names and stay in Portuguese:

| Panel | Columns |
| --- | --- |
| IT | Pending (Pendências/A Fazer, i.e. backlog/to do, WITHOUT an assignee), Assigned (the same WITH an assignee), In development, Done (Em Teste, i.e. in testing), Sent (Concluído, i.e. done, in the last 30 days, outside the total) |
| Quality | Verify (Triagem, i.e. triage), Analyze (Em Análise, i.e. in analysis), Approve (Em Teste), Approved (Concluído in the last 7 days, outside the total) |

The workspace can change the mapping in _Settings > TV panels_ (table
`panel_settings`). An invalid configuration does NOT take the panel down: the default applies.

Card: the system icon (the project's `icon_prop`), the YEARLY NUMBER (N-YYYY) very
large, title on two lines, system, entity and assignees. Urgent =
service desk "stalled customer": red border, pulse and the word written out. A long column
scrolls by itself, goes down, waits and comes back.

## 6. Colors

Categorical palette validated from the data-visualization reference (dark
theme tones), checked for color blindness against the panel background; the values are in
`core/components/painel-tv/cores.ts`. STATUS colors (good, warning, serious,
critical) are reserved and never become a column color. **Color never informs
alone**: a column has a label, a marker has a number, a status has text.

## 7. Service panel

The data comes from the chat. api-ts passes the request through to
`GET /internal/painel/:slug/atendimento/` in chat-backend, authenticated by the
service secret both already share (`CHAT_SERVICE_TOKEN`), so the panel key
rule lives in ONE place only, and the TV talks to a single origin.

Tabs (from `painel-regras.ts`), with the time each one shows:

| Tab | Our status | Time |
| --- | --- | --- |
| In Service | `active` with the agent having already written | stalled since the last message |
| Paused | `paused` | since the pause |
| Not Started | `active` and the agent has not written yet | since opening |
| Waiting | `bot` or `queued` | since opening |
| Inactive | ended today by `inatividade`, `pausa_vencida` or `abandono` | duration |
| Chat Closed | the other ones ended today (`cliente_saiu`, `atendente`, `cliente`, `robo`, `fim_do_dia`) | duration |

A call (`channel = "phone"`) is left out: on the other side there is no one
typing. The sidebar lists who is a member of SOME QUEUE in the workspace
(`chat_queue_members`, pure filter `filterAtendentesEmFila` in
`painel-regras.ts`), with the status (online = connected and visible; invisible =
connected and hidden by the administrator; offline), how many conversations they have
in hand and in how many the customer is waiting for a reply.

Having `chat.atender` is not enough: the TV used to show the whole workspace, almost all
"Offline", because the permission belongs to many people and the queue to few. Anyone online
but outside a queue is also left out, for the same reason: without a queue, the
conversation does not reach them. With no one in a queue, the sidebar shows "No one
in a queue" (W26). The "Agents online" in the footer counts those same people, so the
number matches the list beside it.

## 8. Map panel

- Each marker is a CITY with client entities; the number on top is the sum of the
  open tickets of the entities there. Color by volume band; pulsing
  ring when there is an urgent one; red ring/fill when some server
  in the city is offline; "B" when there is an overdue backup.
- Where an entity lands: 1) the stored coordinate of the legacy entity
  (`dados/entidades-legado.json`); 2) the MS municipality whose name matches
  its city (`dados/municipios-ms.json`, IBGE, with accents and case
  normalized). With neither, it goes to the "No location" list.

### The drawing (W22)

The map is **Leaflet** (`mapa/mapa-de-ms.tsx`), with a TERRAIN base layer:

| Item | Choice |
| --- | --- |
| Tiles | **Esri National Geographic World Map** (`server.arcgisonline.com/.../NatGeo_World_Map/MapServer/tile/{z}/{y}/{x}`); World Topo looked pale on the TV; on top, Esri's transparent `Reference/World_Transportation` layer draws the highways with the BR shields |
| Why | colorful, with rivers, relief shading and vegetation. On a TV, from afar, that is what makes it look like a real map; a street map is white and empty in the interior of MS |
| Dark theme | `filter: brightness(.78) saturate(1.2)` on `.leaflet-tile-pane`, instead of swapping to a dark tile, which would lose the relief |
| Attribution | mandatory, in the corner, through Leaflet's own control |

On top of the tile, everything comes from the SAME GeoJSON that was already in the repository
(`mapa/dados/ms-municipios.geo.json`):

1. **Mask of what is outside** (`buildMascaraDeFora`): a world-sized ring with each
   municipality cut out as a hole. It works because Leaflet paints with `fill-rule: evenodd` and neighboring municipalities
   only TOUCH, never overlap. The state stands out, and the rest still serves as a reference.
2. **Municipal grid** in a 0.5 px stroke: texture, and it helps place the city
   without reading the name.
3. **State outline** (`readContornoDoEstado`): an edge that appears in ONE
   municipality only is a border with whoever is outside; an edge that appears in two is an
   internal border. The result is a drawing of 1,984 segments that Leaflet draws in
   one go. It only matches because the file's coordinates are rounded to 3 decimals.

The viewport is locked to MS: `fitBounds` on the outline and `maxBounds` with 12% slack,
no dragging, no mouse wheel, no keyboard (the TV has no one to put the screen
back in place).

**Markers** are `L.divIcon` with the number of open tickets inside. The color bands
still come from `painel-helpers.ts` (empty/low/medium/high), with a pulsing
ring for urgent, red for an offline server and the "B" badge for an overdue
backup. Neighboring cities are pushed apart by `spreadPontosProximos` before
drawing: each cluster becomes a rosette around the middle point
(`DISTANCIA_MINIMA_EM_GRAUS = 0,22`, about 24 km), because Campo Grande and
Sidrolândia overlapped and one number vanished inside the other. The record
does not change: only the DRAWING position.

**Without internet the map falls back to `MapaDeReserva`** (the SVG drawing with `d3-geo`, which
was the whole map until W21). The TV may be on a network with no outbound access, and a tile map
would be gray exactly there. What decides is `readFonteDoMapa`, pure:

- `navigator.onLine === false` → fallback, right away;
- 3 `tileerror` before the first `tileload` → fallback;
- 8 s with no tile at all → fallback (a network that swallows the request does not fire
  `tileerror`, and without this timer the TV would wait forever);
- a tile that HAS already painted holds the map: an error after that is a coverage hole at
  that zoom, and blanking the screen because of it would be worse.

About the GeoJSON, which both drawings share:

- Source: `servicodados.ibge.gov.br/api/v3/malhas/estados/50` (intermediate
  quality, per municipality), coordinates rounded to 3 decimals.
- **The rings were inverted on purpose.** IBGE's GeoJSON comes with the outer ring
  clockwise; `d3-geo` is SPHERICAL and reads a clockwise ring as "the whole
  world minus this", so with the original rings the fallback map became a
  gray rectangle covering the screen and all markers landed on the same point. When
  regenerating the file, invert each ring (`ring[::-1]`) and check that
  `geoPath(geoMercator()).bounds(malha)` does NOT return something world-sized.
  (Leaflet is PLANAR and does not care about ring direction; d3 is what enforces it.)

## 9. Backups panel

Format of the legacy report: "Entities without a backup for more than N days" (code,
name, city/state, last backup, days overdue) and "Backups sent" (one row
per entity, and inside it each backup with system, date, size and the four
flags: Database, FTP, Backup Error and Restore Error, green when good,
red when not, always with the word beside it).

Only systems 1 (Accounting), 3 (ARH), 4 (SIART) and 8 (Integration); the integration
database group (8, 9, 10, 11, 12, 13, 15, 18, 21, 22 and 23) counts as 8.

**Expiration date**: the legacy report reads it from the service desk's Firebird
(`SAC_ENTIDADE_LIBERACAO`), which we do not have here. The field exists in the contract
(`expira_em`) and arrives `null`; the screen only shows it when there is a source.

### 9.1 Interactive mode (W23)

The backups panel has TWO lives in the same component. On the WALL (panel
key, no one around) nothing is clickable and the lists scroll by themselves, as
always. With someone USING it (Plane session, or `?interativo=1` in the URL)
the filter bar appears, auto-scroll turns off and each row becomes a
button. Infra checks the uploads on screen; the TV stays the same.

**Filters**, all reflected in the URL so the panel can be sent as a link:

| Parameter | What |
| --- | --- |
| `entidade` | quick search by name (accent- and case-insensitive) or by code |
| `sistema` | 1 Accounting, 3 ARH, 4 SIART, 8 Integration |
| `situacao` | `em-dia` (up to date), `atrasado` (overdue, has sent at some point) or `nunca` (never) |
| `ordem` | `atraso` (overdue, default), `entidade` (A to Z) or `problema` (problem) |
| `dias` | the panel window, 1 to 30 |
| `interativo` | `1` turns the bar on even without login |

The rules are PURE (`backups-helpers.ts`, tested in `backups-helpers.test.ts`)
and the counters at the top are recomputed over the filtered list: a number that counts
what is not on screen is a lie. Anyone with no backup at all keeps appearing
with the system filter on, because that system's backup is missing too.

**Per-cell detail**: clicking an entity × system opens the side drawer with
`GET /backups/historico/`. Columns of `backup.envio_autom` that only it uses:
`nome_arquivo`, `host` (the computer that sent it, "IP/port" or the machine
name), `ip_externo` and `versao_backup`, besides `tamanho_banco`,
`datahora_envio` and the four flags.

Two deliberate differences between the drawer and the panel:

- **the BROKEN upload shows up**, marked "With a problem". The panel discards
  `tamanho_banco <= 100` because it does not count as a completed backup; whoever opened the drawer
  came precisely to see what went wrong;
- **only the panel's four systems**. The legacy system stores uploads of others (Gecom,
  for example); showing them here would make the drawer count more backups than the
  grid that opened it. When `sistema` is not sent, the four apply.

**"Request backup"**: the drawer shows the shortcut to the backup plugin page
(`/:slug/plugins/:slug-do-plugin`) when the workspace has an ACTIVE plugin
whose slug contains "backup" and the viewer is logged in. The plugin list is
read by a raw `fetch` (`findPluginDeBackup` in `painel-tv.service.ts`), never by the
product's axios client: it sends anyone who gets a 401 to the sign-in screen, and the panel
also runs with no session at all. There is no request trigger from here: the
backup-manager plugin lives in a separate repository and the action is its own.

## 10. External sources (all injectable, all with an empty provider)

| Source | Variables | Without configuration |
| --- | --- | --- |
| Backups (`backup.envio_autom` in the legacy MySQL) | `LEGACY_BACKUP_DB_URL`, `LEGACY_INTRANET_DB` (DEV only, where the intranet lives in the same MySQL; empty in production: the code is the `id_entidade` itself and the system names are fixed), `LEGACY_BACKUP_TZ` (default `-04:00`) | "No backup data" |
| Server status (bservers gateway) | `GATEWAY_ADMIN_TOKEN`, `GATEWAY_ADMIN_URL` (default the PRODUCTION gateway) | no marker gets a status color |

Traps these sources hold:

- `envio_autom.id_entidade` is the entity code in the **desktop service desk**
  (`entidades.entidades_sac_desktop_id`), which is NOT the legacy id Plane
  stores (`entities.legacy_id` = `entidades.entidades_id`); of the 283 legacy
  records, 242 have the two values different. The translation comes from the intranet
  database.
- The legacy DATETIME comes without a time zone; it is stored in `-04:00`, and the read has to
  say so instead of letting the driver decide.
- `tamanho_banco > 100`: the legacy report discards smaller uploads (empty database
  or broken file); they do not count as a completed backup.
- The legacy MySQL **does not accept TLS** (`ssl` off on purpose).
- **The gateway is always the PRODUCTION one**, including in staging: the real bservers
  only connect to it, and pointing staging at
  `gwsocketlocal` would leave the whole map without server status.
- **The gateway token never goes to the browser.** What talks to the gateway is
  api-ts, with its own credential, and the panel receives the result already digested by the
  route the key authenticates. The query is HTTP (`GET /admin/clients.list` with
  `x-admin-token`), cached in memory for 20 s.
- An entity the gateway does not know has NO information, never "offline":
  a red marker is an accusation, and accusing for lack of data is worse than staying silent.

## 11. Static data and how to regenerate it

- `apps/api-ts/src/modules/painel-tv/mapa/dados/entidades-legado.json`: per
  migrated entity, its code in the desktop service desk and the address coordinate
  (source: `servermonitor.psm_adresses`, a MySQL POINT). Generated by
  `bun run scripts/gerar-coordenadas-das-entidades.ts` with
  `LEGACY_MONITOR_DB_URL` and `LEGACY_INTRANET_DB`. This is LOCATION and
  REGISTRATION data: a city does not move, so the versioned copy works and the panel
  does not depend on the legacy MySQL to draw.
- `municipios-ms.json`: the 79 MS municipalities (IBGE) with the seat's coordinate.

## 12. Real time

The product's same SSE bus (`utils/realtime.ts`), filtered for ticket and
request. The TV also reloads every 60 s as a safety net (a proxy that
cuts the stream, a network that drops), and the footer shows "Live" and how long ago
the data arrived. The stream reconnects by itself every 5 s when it drops: the screen stays
on all day and no one reloads it.

## 13. Decisions

- **The old panel is gone.** `/:slug/painel/:setor` (with login) and the
  `tv-panel/` report were removed; the column mapping, which was fixed
  in code there, became a workspace setting.
- The shortcuts live on the **Reports** screen, one card per panel, opening in a new
  tab, with "Copy link" and the shortcut to the keys. The link WITH the key appears
  on the Settings screen, at creation; after that not even the server knows the key.
- An invalid key always returns the same refusal ("invalid or revoked"): saying
  "it exists, but it is revoked" helps whoever is guessing.
- Cards per column limited to 60 in the response; the header COUNT is the
  real one. No panel draws 500 cards, but the number has to be right.
- Map count by `groupBy`, never relation `_count` (the 56 s dashboard trap
  recorded in the team's style).
- **The panel opens to the whole team** (W22): seeing the panel no longer requires
  `report.view`, being an active workspace member is enough. Creating and revoking a key
  stays under `panel.manage`.
- **The map became Leaflet** (W22), with a terrain tile and the previous SVG drawing
  kept as a fallback for when there is no internet. One new dependency
  (`leaflet`, in the `pnpm-workspace.yaml` catalog); no
  `leaflet.markercluster`, because spreading by rosette solves the
  overlap with pure, testable code.

## 14. Tests

- api-ts, pure: `painel-chave`, `painel-chave-service` (DAO and audit
  mocked), `painel-quadro`, `painel-mapa`, `painel-backups`,
  `painel-de-backups`, `painel-historico-de-backups`, `painel-servidores`
  (gateway with injected `fetch`).
- api-ts, contract: `tests/contract/paineis-de-tv.test.ts` (18): key
  management, the two entry doors (including a regular member WITHOUT `report.view` and
  someone logged in from outside the workspace), scope, revocation, columns and each data route;
  `tests/contract/historico-de-backups.test.ts` (8): the history's two entry
  doors, key scope, the refused fields and the window.
- chat-backend: `tests/painel-regras.test.ts` (pure) and `tests/painel.db.test.ts`
  (tabs against the database and the internal route's secret).
- web: `core/components/painel-tv/painel-helpers.test.ts`,
  `core/components/painel-tv/mapa/mapa-helpers.test.ts` (marker size,
  spreading of neighboring cities, choice between tiles and fallback, mask and
  state outline) and `core/components/painel-tv/backups/backups-helpers.test.ts`
  (filters, sorting and reading of the interactive panel's URL parameters).
  Run with `bun test core/components/painel-tv`.

## 15. Demo data

`apps/api-ts/scripts/dados-demo-w18.ts` (systems with an icon, entities in
MS cities and tickets in every stage) and
`apps/chat-backend/scripts/dados-demo-w18.ts` (conversations in the six statuses).
They serve to check the panels in the browser; they do not touch real data.

## 16. Open items

1. **Entity expiration date** on the backups panel (source in the service desk's
   Firebird, see §9).
2. `GATEWAY_ADMIN_TOKEN` has not been configured in any environment yet: server
   status on the map stays without color until someone fills it in. The provider, the rule
   and the tests are already ready.
3. The backups panel reads a window of 1 to 30 days; the development database
   stopped in 2022, so in staging everything shows as overdue and "Backups
   sent" is empty. This is expected.
4. The map's ticket count uses the ticket's entity; a ticket without an
   entity does not appear at any point (it appears in the stage panels).
5. "Request backup" is only the SHORTCUT to the plugin page (§9.1). Triggering the
   request from here depends on the backup-manager plugin exposing the action through the
   gateway; the plugin is in a separate repository.
