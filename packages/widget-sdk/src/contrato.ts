/**
 * The widget's contract with the platform: permissions, upload limits, lifecycle,
 * events and gateway errors. It is pure data (no imports) for the reference
 * generator (`scripts/gerar-referencia.ts`) and for the api-ts test that
 * checks the server validation still matches what is written here.
 */

/**
 * Permissions a widget can request in `manifest.json`, with what each one
 * grants. A request outside this list rejects the package on upload. The gateway responds
 * 403 to a call to an API whose permission the manifest did not declare.
 */
export const WIDGET_PERMISSIONS = {
  "worker-items.read": "List and read tickets (workerItemsApi, useWorkerItems, useWorkerItem).",
  "intakes.read": "List and read triage requests (intakesApi, useIntakes, useIntake).",
  "actions.read": "List tickets in the summarized actions view (actionsApi, useActions, useAction).",
  "stats.read": "Read totals and statistics by period and by entity (statsApi, useStats).",
  "users.read": "Read the signed-in person and the members of the space (usersApi, useUsers, useCurrentUser).",
  "entities.read": "List and read entities, the clients served (entitiesApi, useEntities, useEntity).",
} as const;

/** One of the keys of `WIDGET_PERMISSIONS`. */
export type WidgetPermission = keyof typeof WIDGET_PERMISSIONS;

/**
 * Upload limits of a package. The sizes are the server defaults and
 * can be changed by the instance (variables `WIDGET_MAX_ZIP_SIZE` and
 * `WIDGET_MAX_BUNDLE_SIZE`).
 */
export const WIDGET_LIMITS = {
  /** Maximum size of the uploaded `.zip`, in bytes (10 MB). */
  zipMaxBytes: 10 * 1024 * 1024,
  /** Maximum size of the entry file (`entry`) inside the zip, in bytes (5 MB). */
  bundleMaxBytes: 5 * 1024 * 1024,
  /** Accepted format for `version`: semver `major.minor.patch`, digits only. */
  versionPattern: "^\\d+\\.\\d+\\.\\d+$",
  /** Maximum length of `title`, in characters. Any excess is cut. */
  titleMaxLength: 80,
  /** Maximum length of `name` and `author`, in characters. Any excess is cut. */
  nameMaxLength: 255,
  /** Uploads per minute per person (global and "my widget" combined). Above that: 429. */
  uploadsPerMinute: 5,
  /** Items per page in gateway listings: default. */
  pageSizeDefault: 20,
  /** Items per page in gateway listings: maximum accepted in `limit`. */
  pageSizeMax: 100,
} as const;

/** Stages of a widget's life on the home page, in the order they happen. */
export const WIDGET_LIFECYCLE = [
  {
    stage: "envio",
    description:
      "The zip goes through manifest and limit validation. The widget enters active: global (uploaded in the administration) or mine (uploaded by the person themselves, only on their home page).",
  },
  {
    stage: "carregar",
    description:
      "The home page fetches the widget, calls initializeSDK with its id and the open space, and imports the entry file as an ES module. react, react-dom, react/jsx-runtime and @mateusseiboth/widgets-aviao are provided by the platform itself.",
  },
  {
    stage: "montar",
    description:
      "The module's default export is rendered inside the card, with the WidgetHomeProps props (size). A load failure or render error shows a notice in place of the widget, without bringing down the home page.",
  },
  {
    stage: "atualizar",
    description:
      "When the person changes the card size, the component receives the new size. Reordering the cards does not reload the package.",
  },
  {
    stage: "desmontar",
    description:
      "Hiding the widget in Manage widgets or leaving the home page unmounts the component. Clean up timers and subscriptions in the useEffect return.",
  },
] as const;

/** Events the SDK fires to the platform (on `window` and via `postMessage` to the parent window). */
export const WIDGET_EVENTS = [
  {
    name: "widget:notification",
    origin: "notificationsApi",
    payload: "{ type: 'success' | 'error' | 'warning' | 'info', message: string }",
    description: "Asks the platform for a notice (toast).",
  },
  {
    name: "widget:ui",
    origin: "uiApi",
    payload:
      "{ source: 'widget-sdk', event: 'modal:open' | 'modal:close' | 'drawer:open' | 'drawer:close' | 'confirm:open', config?: ModalConfig | DrawerConfig | ConfirmConfig }",
    description: "Asks the platform to open or close a modal, a drawer or a confirmation.",
  },
] as const;

/** Error responses of the gateway (`/api/v1/widget-sdk/*`) and of package upload. The body is `{ detail }`. */
export const GATEWAY_ERRORS = [
  { status: 400, when: "Missing X-Widget-Id header (the SDK sends it on its own after initializeSDK)." },
  { status: 400, when: "Missing workspace_slug on a data route (the SDK sends the open space)." },
  { status: 400, when: "stats.period without start_date or end_date." },
  { status: 400, when: "Upload: invalid zip, invalid manifest, missing entry file or above the limit." },
  { status: 401, when: "Session expired or missing." },
  { status: 403, when: "Widget does not exist, is inactive or is private to another person." },
  { status: 403, when: "The manifest did not declare the permission of the API called." },
  { status: 403, when: "The person is not part of the given space." },
  { status: 404, when: "Record not found or outside the systems the person can see." },
  { status: 409, when: "Upload: the same name and version already exist in the same scope." },
  { status: 429, when: "Upload: more than 5 packages per minute." },
] as const;
