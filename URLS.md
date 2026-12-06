# Environment URLs

Staging: `https://plane.qualitysistemas.inf.br` (same thing at `http://10.1.2.12`).
Workspace: `quality`. Wherever `<slug>` appears, use `quality`.

This file is written by hand: when you create a new screen, add its line here.
Everything below is live at 10.1.2.12.

## No login (client, candidate, TV)

| What it is | URL | How to get in |
|---|---|---|
| Client portal | `/portal?workspace=<slug>` | portal account (e-mail and password), with "forgot password" |
| Client chat (embeddable widget) | `/chat-api/client?system=<sistema>&name=<nome>` | none; accepts metadata about the client's computer via query |
| Chat WebSocket | `/chat-ws` | used by the widget and the agent screen |
| Transcript of a conversation | `/<slug>/chat-view/<protocolo>` | link shared by the team |
| Résumé submission through the website | `/trabalhe-conosco?workspace=<slug>` | none (switched on/off on the Résumés screen) |
| TV panel: IT | `/<slug>/painel/ti?key=<chave>` | panel key |
| TV panel: Quality | `/<slug>/painel/qualidade?key=<chave>` | panel key |
| TV panel: Service | `/<slug>/painel/atendimento?key=<chave>` | panel key; tabs rotate on their own |
| TV panel: Map | `/<slug>/painel/mapa?key=<chave>` | panel key |
| TV panel: Backups | `/<slug>/painel/backups?key=<chave>&uf=<UF>&dias=<1 a 30>` | panel key |
| Interactive Backups panel | `/<slug>/painel/backups?interativo=1&entidade=<busca>&sistema=<1,3,4,8>&situacao=<em-dia,atrasado,nunca>&ordem=<atraso,entidade,problema>&dias=<1 a 30>` | Plane login (or panel key with `?interativo=1`) |

Panel keys are created in *Settings → TV panels*. There is the GENERAL key,
which opens every panel, and keys restricted to chosen panels; the key is shown once,
at creation. Anyone already signed in to Plane opens the panel without any key.

## Inside Plane (with login)

| Screen | URL |
|---|---|
| Home page (personal dashboard with the message board) | `/<slug>/` |
| Workspace tickets | `/<slug>/workspace-views/all-issues` |
| Global requests (triage) | `/<slug>/global-intake` |
| Technical visits | `/<slug>/visits` |
| Service (chat) | `/<slug>/chat` |
| Bulk messaging | `/<slug>/chat/disparo` |
| Contacts (responsible people) | `/<slug>/contatos` |
| E-mail list for bulk messaging | `/<slug>/contatos/emails` |
| Message board | `/<slug>/mural` |
| Wiki | `/<slug>/wiki` |
| Ombudsman | `/<slug>/ouvidoria` |
| Anonymous report | `/<slug>/denuncias` |
| Résumés | `/<slug>/curriculos` |
| After-service follow-up | `/<slug>/pos-atendimento` |
| Satisfaction (follow-up report) | `/<slug>/pos-atendimento/satisfacao` |
| Reports | `/<slug>/reports` |
| Useful links (the addresses in this list, ready to copy) | `/<slug>/links-uteis` |
| Installed plugins | `/<slug>/plugins/<slug-do-plugin>` |
| Manage plugins (upload, enable, permissions and configuration) | `/<slug>/settings/plugins` |

### Workspace settings

`/<slug>/settings/...`: `members`, `roles` (roles and permissions), `email` (SMTP),
`chat`, `portal` (client accounts), `storage`, `auditoria`, `sla`, `plugins`,
`ia-requisitos`, `print`.

## Administration and services

| What it is | URL |
|---|---|
| God mode (instance admin) | `/god-mode/` |
| API | `/api/v1/...` (health: `/api/v1/health/`) |
| Authentication | `/auth/...` |
| Chat (API) | `/chat-api/` (health: `/chat-api/health/`) |
| Collaborative editing | `/live/` (health: `/live/health/`; WebSocket at `/live/collaboration`) |
| Real time (SSE) | `/api/v1/workspaces/<slug>/realtime/stream/` |

## Integrations that receive external calls

| Caller | URL | Authentication |
|---|---|---|
| Z-API (WhatsApp) | `/chat-api/providers/zapi/webhook/<slug>/` | provider token, when configured |
| FreePBX (phone calls) | `/chat-api/workspaces/<slug>/telefonia/ligacoes/` | service token (`X-Api-Token`) |
| Chat bot → API | `/api/internal/chat/workspaces/<slug>/...` | `X-Service-Token` (`CHAT_SERVICE_TOKEN`) |
| Plugin backend | `/api/v1/plugin-sdk/backend/*` | user session + bridge signature |

## Notes

- **Plugin store:** removed. It was a showcase, with a catalog hard-coded in the source and an "install"
  button that did not install. Installing is done in *Settings → Plugins*, by uploading the `.zip`.
- **Phones** (`/<slug>/telefones`): being removed, because Contacts already covers it.
