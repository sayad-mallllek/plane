# Useful links

Date: 2026-09-22 · Worker W21.

A page that GATHERS the addresses the team needs to give to clients, candidates and TVs, so
nobody has to look for them (or paste a link that does not open). Screen at
`/<slug>/links-uteis`, item "Useful links" in the workspace sidebar.

## 1. The decision that holds everything up: relative path

The API returns a relative **PATH** (`/portal?workspace=quality`), never a full address.
The screen builds `origin + path`, using `window.location.origin`.

Without that, the team would copy `http://localhost:3000/portal?...` from a development
environment and send it to the client. There is a test, on both sides, that no path
carries `http`/`localhost`.

```
GET /api/v1/workspaces/:slug/links-uteis/   → { grupos: TGrupoDeLinks[] }
```

## 2. Where each thing lives

| Layer | File |
| --- | --- |
| Catalog (pure, no database) | `apps/api-ts/src/modules/links-uteis/links-uteis.ts` |
| Context (configuration + permission) | `apps/api-ts/src/modules/links-uteis/links-uteis.service.ts` |
| Workspace systems | `apps/api-ts/src/modules/links-uteis/links-uteis.dao.ts` |
| Route | `apps/api-ts/src/modules/links-uteis/index.ts` |
| Reading the enabled chat (single source) | `apps/api-ts/src/utils/chat-config.ts` |
| Web service | `apps/web/core/services/links-uteis.service.ts` |
| Hook | `apps/web/core/hooks/use-links-uteis.ts` |
| Address building (pure) | `apps/web/core/components/links-uteis/helpers.ts` |
| Card | `apps/web/core/components/links-uteis/cartao-de-link.tsx` |
| Page | `apps/web/app/(all)/[workspaceSlug]/(projects)/links-uteis/page.tsx` |
| Sidebar item | `packages/constants/src/workspace.ts` (`links-uteis`) |

Tests: `apps/api-ts/tests/unit/links-uteis.test.ts` (catalog),
`apps/api-ts/tests/contract/links-uteis.test.ts` (route and permissions),
`apps/web/core/components/links-uteis/helpers.test.ts` (address building).

## 3. The card format

```ts
type TCartaoDeLink = {
  chave, titulo,
  descricao,   // what it is for, in one line
  quemUsa,     // who can use it
  caminho,     // ready link; empty when there is a field or a warning
  campo,       // { rotulo, exemplo, prefixo, sufixo, opcoes } — the screen builds prefix+value+suffix
  aviso,       // missing configuration; WITH a warning there is no link
};
```

Three states, never mixed:

1. **Ready link** (portal, panels, webhooks, god mode).
2. **Link with a field**: the address only exists after the person picks a value.
   Closed list (the chat `system`, with the workspace's systems) or free field
   (the transcript's protocol). The screen escapes the value with `encodeURIComponent`.
3. **Warning instead of a link**: configuration is missing. Saying "sign-ups are turned off"
   is worth more than handing over an address that answers 403.

## 4. Who sees what

| Group | Rule |
| --- | --- |
| For the client, For the candidate, TV panels, Useful internal | every workspace member |
| Integrations (Z-API, FreePBX) | `chat.configurar` (they require a token, so only whoever configures the chat) |
| "God mode" card | instance administrator (`isInstanceAdmin`/`isSuperuser`) |

The page **did not create a new action** in `ACTION_CATALOG`: it only gathers addresses, and the
filtering is done on the server with actions that already existed. The route only requires
`requireWorkspaceMember`.

## 5. The addresses, checked against the code

| Card | Path | Where it is |
| --- | --- | --- |
| Client portal | `/portal?workspace=<slug>` | `apps/api-ts/src/modules/portal`, nginx `location ~ ^/portal` |
| Client chat | `/chat-api/client?workspace=<slug>&system=<IDENT>` | `apps/chat-backend/src/index.ts` `.get("/client")`; without `?workspace=` the page refuses |
| Work with us | `/trabalhe-conosco?workspace=<slug>` | `apps/api-ts/src/modules/trabalhe-conosco` |
| TV panels | `/<slug>/painel/<setor>` | web route + `SETORES_DO_PAINEL` |
| Z-API webhook | `/chat-api/providers/zapi/webhook/<slug>/` | `apps/chat-backend/src/webhook/zapi.ts` |
| FreePBX calls | `/chat-api/workspaces/<slug>/telefonia/ligacoes/` | `apps/chat-backend/src/ligacoes/routes.ts` |
| Transcript | `/<slug>/chat-view/<protocolo>` | web route |
| God mode | `/god-mode/` | nginx `location /god-mode` |

## 6. TV panels: the list comes from the panel catalog, not from here

`buildPaineis` walks **`SETORES_DO_PAINEL`** (`apps/api-ts/src/modules/reports/painel-tv/painel-tv.ts`)
and uses the `titulo` of the panel's own strategy. Today they are `ti` and `qualidade`.

A new department (service, map, backups) **shows up on its own** as soon as it enters that map:
nothing to change here. And a department that does not exist yet never becomes a card, so the
page does not promise a URL that answers 404.

The cards lead to the address **without `?key=`**: today the panel opens for whoever is logged
in. When panel key management arrives, add the key to the card and adjust `quemUsa`.

## 7. Pitfalls

- **Enabled chat** comes from `Instance.configurations.chat.enabled`, read by `readChatConfig()`
  (`@utils/chat-config`). The `GET /workspaces/:slug/chat-config/` route now uses the same
  reader: it was the same question answered in two places.
- **A workspace with no registered system** does not generate a chat link: `system=` would be
  empty and the pre-chat would open without a system. The card warns instead of handing over the link.
- **Résumé submission** is `curriculo_config.site_enabled`, turned on in the Résumés screen.
  There is also the public route `GET /trabalhe-conosco/api/config?workspace=<slug>` for whoever
  needs the status outside Plane.
- **In development without nginx**, `/portal`, `/trabalhe-conosco` and `/chat-api/*` do not
  answer on the vite address: the proxy is what serves those paths. The cards are still
  correct; it is the environment that does not have the port open.
