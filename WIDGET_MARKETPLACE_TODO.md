# Widget Marketplace — Implementation Plan

> File synchronized with the assistant's internal tracking.
> Each step must be marked with `[x]` when completed.

---

## Phase 1 — Backend: Database and Core Module

### 1.1 Prisma Schema

- [x] **1.1.1** Add the `Widget` model to `schema.prisma`
  - Fields: `id`, `name`, `description`, `version`, `author`, `entryFile`, `manifest` (Json), `permissions` (String[]), `status` (enum), `storageKey`, `createdById`, `createdAt`, `updatedAt`, `deletedAt`
  - Enum `WidgetStatus`: `ACTIVE`, `INACTIVE`, `PENDING_APPROVAL`, `ARCHIVED`
  - Relation to `User` (createdBy)
- [x] **1.1.2** Add the `WidgetVersion` model to `schema.prisma`
  - Fields: `id`, `widgetId`, `version`, `storageKey`, `manifest` (Json), `changelog`, `createdAt`
  - Relation to `Widget`
- [x] **1.1.3** Run `bunx prisma migrate dev` and generate the client

---

### 1.2 Widget Module — Asset Storage

- [x] **1.2.1** Create the `widget-storage.ts` utility in `apps/api-ts/src/utils/`
  - Support for local storage (disk), MinIO and S3 via the `WIDGET_STORAGE_DRIVER` environment variable
  - Common interface: `put(key, buffer)`, `get(key)`, `delete(key)`, `getUrl(key)`
- [x] **1.2.2** Create the `widget-zip.ts` utility in `apps/api-ts/src/utils/`
  - `extractZip(buffer)` → returns `{ manifest, entryBuffer }`
  - Validate the presence of `manifest.json` and the entry file
  - Validate the maximum ZIP size (env `WIDGET_MAX_ZIP_SIZE`, default 10 MB)
  - Validate the maximum JS bundle size (env `WIDGET_MAX_BUNDLE_SIZE`, default 5 MB)
- [x] **1.2.3** Create the `widget-manifest.ts` utility in `apps/api-ts/src/utils/`
  - Validate required fields: `name`, `version`, `author`, `entry`, `permissions`
  - Validate the semver version format (`major.minor.patch`)
  - Validate that permissions belong to the defined allowlist

---

### 1.3 Widget Module — CRUD Endpoints

- [x] **1.3.1** Create `apps/api-ts/src/modules/widget/index.ts`
- [x] **1.3.2** `POST /api/v1/widgets/` — Widget upload (multipart ZIP)
  - Authentication: requires an instance admin
  - Flow: extract ZIP → validate manifest → store assets → create `Widget` + `WidgetVersion` in the database
  - Initial status: `PENDING_APPROVAL`
  - Returns: serialized `Widget` record
- [x] **1.3.3** `GET /api/v1/widgets/` — Listing with filters
  - Filters: `name`, `author`, `status`, `version` (query params)
  - Cursor-based pagination (platform standard)
- [x] **1.3.4** `GET /api/v1/widgets/:id` — Get widget by ID
- [x] **1.3.5** `PUT /api/v1/widgets/:id` — Update metadata (name, description)
  - Does not allow changing `version`, `entryFile`, `manifest` through this endpoint
- [x] **1.3.6** `POST /api/v1/widgets/:id/activate` — Change status to `ACTIVE`
- [x] **1.3.7** `POST /api/v1/widgets/:id/deactivate` — Change status to `INACTIVE`
- [x] **1.3.8** `DELETE /api/v1/widgets/:id` — Logical removal (soft delete via `deletedAt`)
- [x] **1.3.9** `GET /api/v1/widgets/:id/assets/*` — Serve the widget files (JS bundle)
  - Check that the widget is `ACTIVE`
  - Proxy / stream the file from storage
  - Appropriate cache headers (`Cache-Control`, `ETag`)
- [x] **1.3.10** Register the module in `apps/api-ts/src/index.ts`

---

## Phase 2 — Backend: SDK Gateway

> Widgets never access internal APIs directly. All traffic goes through the `/api/widget-sdk/` gateway.

### 2.1 Gateway Module

- [x] **2.1.1** Create `apps/api-ts/src/modules/widget-sdk-gateway/index.ts`
- [x] **2.1.2** Gateway authentication middleware: validates that the request comes from an active widget (header `X-Widget-Id`)
- [x] **2.1.3** Authorization middleware: validates that the requested permission is in the widget's manifest

---

### 2.2 WorkerItems API

- [x] **2.2.1** `GET /api/widget-sdk/worker-items` — List (pass-through to the work-item module, workspace-scoped)
  - Params: `page`, `limit`, `search`, `entityId`, `status`, `assigneeId`
  - Returns: `{ data, page, total, totalPages }`
- [x] **2.2.2** `GET /api/widget-sdk/worker-items/:id` — Get by ID
- [x] **2.2.3** `GET /api/widget-sdk/worker-items/stats` — Aggregated statistics

---

### 2.3 Intakes API

- [x] **2.3.1** `GET /api/widget-sdk/intakes` — List (filters equivalent to the intake module)
- [x] **2.3.2** `GET /api/widget-sdk/intakes/:id` — Get by ID
- [x] **2.3.3** `GET /api/widget-sdk/intakes/stats` — Statistics

---

### 2.4 Actions API

- [x] **2.4.1** `GET /api/widget-sdk/actions` — List actions
- [x] **2.4.2** `GET /api/widget-sdk/actions/:id` — Get by ID
- [x] **2.4.3** `GET /api/widget-sdk/actions/stats` — Statistics

---

### 2.5 Stats API

- [x] **2.5.1** `GET /api/widget-sdk/stats/overview` — Overview (`workerItemsTotal`, `workerItemsOpen`, `workerItemsClosed`, `intakesTotal`, `actionsTotal`)
- [x] **2.5.2** `GET /api/widget-sdk/stats/entity/:entityId` — Statistics per entity
- [x] **2.5.3** `GET /api/widget-sdk/stats/period` — Statistics per period (`startDate`, `endDate`)

---

### 2.6 Users API

- [x] **2.6.1** `GET /api/widget-sdk/users/me` — Current user
- [x] **2.6.2** `GET /api/widget-sdk/users` — List users
- [x] **2.6.3** `GET /api/widget-sdk/users/:id` — Get by ID

---

### 2.7 Entities API

- [x] **2.7.1** `GET /api/widget-sdk/entities` — List entities
- [x] **2.7.2** `GET /api/widget-sdk/entities/:id` — Get by ID

---

### 2.8 OpenAPI

- [x] **2.8.1** Configure Elysia Swagger in the gateway module
- [x] **2.8.2** Add schemas/tags to all gateway endpoints
- [x] **2.8.3** `GET /api/widget-sdk/docs` — Serve the interactive OpenAPI documentation

---

## Phase 3 — Frontend: Administration Panel

- [x] **3.1** Create the `/settings/widgets/` route in `apps/web/app/`
- [x] **3.2** Create the `WidgetListPage` component — table of widgets with status and actions (activate, deactivate, remove)
- [x] **3.3** Create the `WidgetUploadModal` component — ZIP drag-and-drop with a preview of the parsed manifest
- [x] **3.4** Create the `WidgetDetailPanel` component — show details, permissions, versions, history
- [x] **3.5** Create `WidgetService` in `apps/web/core/services/widget.service.ts`
  - Methods: `list`, `getById`, `upload`, `update`, `activate`, `deactivate`, `remove`
- [x] **3.6** Create the MobX store `widget.store.ts` in `apps/web/core/store/`
- [x] **3.7** Create the hooks `useWidgets` and `useWidget` in `apps/web/core/hooks/`

---

## Phase 4 — Frontend: Dynamic Widget Loader

- [x] **4.1** Create `WidgetRegistryService` in `apps/web/core/services/widget-registry.service.ts`
  - `fetchWidget(id)` — fetches metadata and the bundle URL
  - `resolveAssetUrl(id, path)` — resolves asset URLs
- [x] **4.2** Create the `DynamicWidget` component in `apps/web/core/components/widgets/DynamicWidget.tsx`
  - Props: `widgetId: string`, `props: Record<string, unknown>`
  - Downloads the bundle via `import(/* @vite-ignore */ url)`
  - Renders the component exported as `default`
  - Shows `<Skeleton />` while loading
  - Shows `<WidgetErrorFallback />` on error
- [x] **4.3** Create the `WidgetErrorFallback` component with a friendly error message
- [x] **4.4** Inject `window.WidgetSDK` before the bundle runs (call `initializeSDK()` from the SDK package)

---

## Phase 5 — SDK: `@empresa/widget-sdk` Package

### 5.1 Package Structure

- [x] **5.1.1** Create the `packages/widget-sdk/` package in the monorepo
  - `package.json`, `tsconfig.json`, `vite.config.ts` (library mode, output `dist/index.js` + `dist/index.d.ts`)
  - Fields: `name: "@empresa/widget-sdk"`, `main`, `types`, `exports`
- [x] **5.1.2** Configure the build to emit complete typings (`tsc --emitDeclarationOnly`)
- [x] **5.1.3** Add to the turborepo pipeline (`turbo.json`)

---

### 5.2 SDK Core

- [x] **5.2.1** Create `src/sdk.ts` — `WidgetSDKClient` class that receives `baseUrl` and `widgetId`
- [x] **5.2.2** Create `src/http.ts` — internal HTTP client with an authentication interceptor (sends `X-Widget-Id`)
- [x] **5.2.3** Create `src/init.ts` — `initializeSDK({ baseUrl, widgetId })` function that builds `window.WidgetSDK`

---

### 5.3 SDK APIs

- [x] **5.3.1** `src/api/worker-items.ts` — `find`, `findById`, `stats`
- [x] **5.3.2** `src/api/intakes.ts` — `find`, `findById`, `stats`
- [x] **5.3.3** `src/api/actions.ts` — `find`, `findById`, `stats`
- [x] **5.3.4** `src/api/stats.ts` — `overview`, `byEntity`, `period`
- [x] **5.3.5** `src/api/users.ts` — `current`, `find`, `findById`
- [x] **5.3.6** `src/api/entities.ts` — `find`, `findById`
- [x] **5.3.7** `src/api/storage.ts` — `set`, `get`, `remove` (localStorage namespaced by widgetId)
- [x] **5.3.8** `src/api/notifications.ts` — `success`, `error`, `warning`, `info` (integrates with the platform's toast system via postMessage or callback)
- [x] **5.3.9** `src/api/ui.ts` — `modal`, `drawer`, `confirm`, `typography`, `button` (wrappers of platform components via postMessage)

---

### 5.4 Types & DTOs

- [x] **5.4.1** `src/types/worker-item.ts`
- [x] **5.4.2** `src/types/intake.ts`
- [x] **5.4.3** `src/types/action.ts`
- [x] **5.4.4** `src/types/stats.ts`
- [x] **5.4.5** `src/types/user.ts`
- [x] **5.4.6** `src/types/entity.ts`
- [x] **5.4.7** `src/types/pagination.ts` — `PaginatedResponse<T>` interface
- [x] **5.4.8** `src/types/index.ts` — barrel export

---

### 5.5 React Hooks

- [x] **5.5.1** `src/hooks/useWorkerItems.ts`
- [x] **5.5.2** `src/hooks/useWorkerItem.ts`
- [x] **5.5.3** `src/hooks/useIntakes.ts`
- [x] **5.5.4** `src/hooks/useIntake.ts`
- [x] **5.5.5** `src/hooks/useActions.ts`
- [x] **5.5.6** `src/hooks/useAction.ts`
- [x] **5.5.7** `src/hooks/useStats.ts`
- [x] **5.5.8** `src/hooks/useEntities.ts`
- [x] **5.5.9** `src/hooks/useEntity.ts`
- [x] **5.5.10** `src/hooks/useUsers.ts`
- [x] **5.5.11** `src/hooks/useCurrentUser.ts`

---

### 5.6 Publishing

- [x] **5.6.1** Configure `.npmrc` for the GitLab Package Registry
- [x] **5.6.2** Add a `publish` script to `package.json`
- [x] **5.6.3** Create `WIDGET_SDK_USAGE.md` with installation and basic usage instructions

---

## Phase 6 — Security

- [x] **6.1** Allowlist of valid permissions in the backend (`widget-permissions.ts` file)
- [x] **6.2** Manifest sanitization before persisting to the database
- [x] **6.3** Rate limiting on the upload endpoint (env `WIDGET_UPLOAD_RATE_LIMIT`)
- [x] **6.4** Upload auditing: record in `AuditLog` (existing table) who uploaded, activated, deactivated
- [x] **6.5** Security headers on the served assets: `Content-Security-Policy`, `X-Content-Type-Options`
- [x] **6.6** MIME type validation of the entry file (must be `application/javascript`)

---

## Phase 7 — Tests

- [x] **7.1** Unit tests for `widget-zip.ts` (extraction, structure validation)
- [x] **7.2** Unit tests for `widget-manifest.ts` (required fields, semver, permissions)
- [x] **7.3** Integration tests for the Widget module CRUD endpoints
- [x] **7.4** Integration tests for the SDK gateway endpoints
- [x] **7.5** Unit tests for the SDK hooks (`useWorkerItems`, `useStats`, etc.)
- [x] **7.6** E2E test: widget ZIP upload → activation → dynamic loading in the frontend

---

## Phase 8 — Documentation and Examples

- [x] **8.1** Create `docs/widget-development.md` — complete guide for widget developers
  - Project structure, Vite configuration (library mode), manifest, packaging, upload
- [x] **8.2** Create `examples/widgets/worker-items-dashboard/` — example widget
  - List of worker items with filters, using the `useWorkerItems` hook
  - `src/index.tsx`, `manifest.json`, `vite.config.ts`, `package.json`
- [x] **8.3** Create `examples/widgets/stats-overview/` — example widget
  - Cards with general statistics using `useStats`
- [x] **8.4** Document all manifest fields with examples
- [x] **8.5** Document all SDK APIs with code examples
- [x] **8.6** Document the publishing process to the GitLab Package Registry

---

## Acceptance Criteria

| Criterion | Status |
|---|---|
| Working upload (ZIP → database + storage) | [x] |
| Persisted record with correct metadata | [x] |
| Assets served correctly via `/widgets/:id/assets/*` | [x] |
| Dynamic loader working (`DynamicWidget`) | [x] |
| `window.WidgetSDK` available and working | [x] |
| `/api/widget-sdk/*` gateway operating | [x] |
| OpenAPI generated at `/api/widget-sdk/docs` | [x] |
| React hooks generated and typed | [x] |
| Complete TypeScript typings | [x] |
| Developer documentation created | [x] |
| Working example widget created | [x] |
| Automated tests implemented | [x] |
