# Widget grid home

The home page is a grid of widgets. Each card (Message board, My tickets,
Profile, Tasks, Tickets by system, Activity, Details) is a **native
widget**, and marketplace widgets enter the same grid as **installed
widgets**. Both have the same contract and the same treatment: move, turn on,
turn off and resize.

## Where everything is

| What                                                            | File                                                                         |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Widget contract (`TWidgetDaHome`, `TPropsDoWidget`)             | `apps/web/core/components/home/grade/tipos.ts`                               |
| Native catalog (the order is the default layout)                | `apps/web/core/components/home/grade/catalogo.ts`                            |
| Pure rules (catalog x saved merge, move, size, keyboard)        | `apps/web/core/components/home/grade/grade-rules.ts` (+ `.test.ts`)          |
| Grid, drag and drop, screen reader announcement                 | `grade/grade-de-widgets.tsx`, `grade/item-da-grade.tsx`                      |
| "Manage widgets" modal                                          | `grade/gerenciar-widgets.tsx` (opened by `useHome().toggleWidgetSettings`)   |
| Installed widget becoming a catalog entry                       | `grade/widget-instalado.tsx`                                                 |
| Data (preferences + installed, optimistic saving)               | `apps/web/core/hooks/use-grade-da-home.ts`                                   |
| Preferences API                                                 | `apps/api-ts/src/modules/home/widgets.{rules,service,dao}.ts`                |

## Contract

```ts
type TWidgetDaHome = {
  chave: string; // saved in each person's preferences: do NOT rename
  titulo: string; // name in "Manage widgets" and in accessibility labels
  descricao: string; // one short sentence, no dash
  tamanhoPadrao: "1/3" | "1/2" | "2/3" | "1/1";
  origem: "nativo" | "instalado";
  componente: ComponentType<{ workspaceSlug; userId; chave; tamanho }>;
};
```

Height is free: the widget takes what its content needs, and the widget's last card
stretches to the row height. The component draws its own card
(`CartaoDoPainel` from `home/painel/cartao.tsx`, with its own skeleton and empty state).
The control bar (handle, size, hide) belongs to the grid and sits over the top edge
of the card; the widget does not need to reserve space for it.

## Creating a native widget

1. Write the component in `apps/web/core/components/home/painel/` (or in a
   folder of its own), receiving at least `{ workspaceSlug }`. Use `CartaoDoPainel`
   to inherit the look approved in light and dark themes.
2. Register an entry in `WIDGETS_NATIVOS` (`grade/catalogo.ts`) with a `snake_case`
   key (the API rejects any other format).
3. Done: whoever never touched the home sees the widget at the catalog position; whoever already
   arranged theirs sees the new widget at the END of the grid, on and at the default size.

Removing a widget from the catalog is safe: its saved preference is ignored on
read and disappears on the next save.

## Installed widget (marketplace)

A widget uploaded at `/settings/widgets` and activated shows up for everyone with the key
`widget:<id>`, at the end of the grid. The `manifest.json` may optionally
declare:

```json
{ "title": "Support queue", "defaultSize": "1/2" }
```

- `title`: card title (without it, `name` is used).
- `defaultSize`: `1/3`, `1/2`, `2/3` or `1/1` (without it, `1/2`). A value outside the
  list rejects the package on upload (`validateManifest`).

The package's component receives the `size` prop with the card's current size
(`WidgetHomeProps` in `@mateusseiboth/widgets-aviao`), to adapt the content.
The `WidgetManifest` and `WidgetSize` types are also in the SDK.

`DynamicWidget` loads the package through `loadPluginModule`
(`core/lib/plugin-module-runtime.ts`): `react`, `react/jsx-runtime`, `react-dom` and
`@mateusseiboth/widgets-aviao` from the bundle become the host's module (the SDK arrives already
initialized with the widget id and the workspace). The widget bundle must leave them
as `external`. The SDK shim re-exports `Object.keys` of the module: a new SDK export
reaches the widget without a hand-written list.

Known limitation: the SDK configuration (`X-Widget-Id`, workspace) is global to the
module. With two widgets installed on the same home, the last `initializeSDK` applies
to both; a widget without the other's permission gets a 403 at the gateway.

## Per-user widgets ("my widget")

`widgets.owner_user_id` null = global; filled in = the person's widget (migration
`20261009130000_widgets_do_usuario`, `ON DELETE CASCADE`: deleting the person must not
publish the package to everyone).

| Route                                   | Who                                        | What                                           |
| --------------------------------------- | ------------------------------------------ | ---------------------------------------------- |
| `POST /api/v1/widgets/mine/`            | active member of some workspace            | uploads their own (same validation and limits) |
| `GET /api/v1/widgets/mine/`             | any logged-in person                       | the ones they uploaded that are still private  |
| `DELETE /api/v1/widgets/mine/:id/`      | owner                                      | removes (someone else's answers 404)           |
| `GET /api/v1/widgets/`                  | any logged-in person                       | home: global + mine                            |
| `GET /api/v1/widgets/?scope=global`     | any logged-in person                       | Global tab                                     |
| `GET /api/v1/widgets/?scope=users`      | `requireUploader` (admin or IT)            | Users tab, with `owner`                        |
| `POST /api/v1/widgets/:id/make-global/` | `requireUploader`                          | becomes global; 409 if name+version are already global |
| `DELETE /api/v1/widgets/:id`            | instance admin; uploader on a user's one   | removal by administration                      |

- Another person's private widget answers 404 on `GET /:id` and on the package
  (`/:id/assets/*`, with `Cache-Control: private`), and 403 at the SDK gateway.
- A name+version conflict is per scope: two people can have the same pair. The
  private bundle lives at `usuarios/<id>/...` in storage.
- Code: `apps/api-ts/src/modules/widget/{index,widget.service,widget.dao,widget.rules}.ts`.
  Tests: `tests/contract/widgets-do-usuario.test.ts`, `tests/unit/widget-escopo.test.ts`.
- Screen: "Manage widgets" has **Upload my widget**, a **Mine** badge and a trash can on your
  own (`hooks/use-meus-widgets.ts`); `/settings/widgets` has the Global and
  Users tabs (`components/widgets/widget-list-de-usuarios.tsx`).

## SDK served by the instance and generated reference

The package is not on npm. The SDK build generates `dist/publico/` (versioned tarball,
`widgets-aviao.tgz` and `widget-exemplo.zip`) and the web build copies it to `/sdk/`
(plugin `copySdkDosWidgets` in `apps/web/vite.config.ts`; `public/sdk/` is git-ignored).
The page `/<workspace>/developers/widgets` reads `packages/widget-sdk/referencia.json`
(generated by the TypeScript compiler from the JSDoc and `src/contrato.ts`) and
builds the commands from the origin (`components/developers/widgets/comandos-do-sdk.ts`).
Details and rules for changing the SDK: `packages/widget-sdk/README.md`.

## Preferences (API)

`GET /api/workspaces/:slug/home-preferences/` and `PUT` on the same path, with
`{ widgets: [{ chave, ordem, tamanho, ligado }] }`. The screen always sends the whole
list. Saved in `workspace_user_properties.display_filters.home_widgets`
(per person and per workspace); the rest of `display_filters` (e.g. `quick_links`) is
preserved.

- The old format `display_filters.widget_preferences`
  (`{ [key]: { is_enabled, sort_order } }`, highest `sort_order` first) is
  converted on read with `tamanho: null`; the next `PUT` deletes the old one. The old keys
  (`my_work_items`, `recents`...) no longer exist in the catalog, so whoever had
  them falls back to the default layout.
- A validation error comes back as `errors: [{ path: "widgets[0].tamanho", message }]`.
- If the installed list fails to load, the screen preserves on save the
  `widget:*` preferences it cannot display (`toPreferencias(layout, orfas)`).

## Drag and drop

Uses the `@atlaskit/pragmatic-drag-and-drop` the repository already has (no new
lib). Each item is `draggable` (by the handle) and a drop target with the nearest
edge (`closest-edge`); a `monitorForElements` on the grid decides the destination.
Keyboard: with the handle focused, arrows move one slot among the visible ones and Home/End
go to the ends. Each move is announced in an `aria-live` region.
