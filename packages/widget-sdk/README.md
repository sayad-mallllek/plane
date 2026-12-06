# @mateusseiboth/widgets-aviao

SDK for home page widgets: React hooks (`useWorkerItems`, `useIntakes`,
`useStats`, `useUsers`, `useEntities`...), data APIs, local storage,
notices, UI and the contract with the platform (permissions, limits, lifecycle,
events and errors). Every data call requires the permission declared in the
widget's `manifest.json`.

## Install

The package is **not on npm**. Each instance serves the SDK and an example project:

```bash
npm install https://<your-instance>/sdk/widgets-aviao.tgz          # the latest version
npm install https://<your-instance>/sdk/widgets-aviao-1.0.0.tgz    # pinned version
```

- `https://<your-instance>/sdk/widget-exemplo.zip`: minimal Vite project that builds
  into an installable widget (with the SDK in `vendor/`).
- The full reference is at `/<workspace>/developers/widgets`, with the commands
  already assembled for the open instance.

From the repository: npm does not install a monorepo subfolder straight from git
(`npm install git+ssh://…` would install the root). Clone, run `npm install && npm run build`
in this folder and install `dist/publico/widgets-aviao.tgz`.

## Build

```bash
pnpm --filter @mateusseiboth/widgets-aviao build
```

1. `vite build`: `dist/index.mjs` and `dist/index.cjs` (React is left out).
2. `tsc --emitDeclarationOnly`: the `.d.ts` files in `dist/`.
3. `scripts/gerar-referencia.ts`: `referencia.json`, the reference read from the code
   by the TypeScript compiler. Descriptions, parameters, returns, examples (`@example`)
   and permissions (`@permission`) come from the JSDoc; manifest, permissions, lifecycle,
   events, errors and limits, from `src/contrato.ts`.
4. `scripts/empacotar.ts`: `dist/publico/widgets-aviao-<version>.tgz`,
   `dist/publico/widgets-aviao.tgz` (`npm pack` format, with the `publishConfig`
   applied) and `dist/publico/widget-exemplo.zip` (the `exemplo/` folder with the tarball).

The web build (`apps/web/vite.config.ts`) copies `dist/publico/` to `public/sdk/`,
which becomes `build/client/sdk/`. Without the packaged SDK, the web build fails.

## Rules for changing the SDK

- Every public export needs JSDoc, and every hook and API method needs `@param`,
  `@returns` and `@example`. The `tests/referencia.test.ts` test fails an export missing
  from the reference, an item without a description and a stale `referencia.json`: run
  `pnpm run referencia` (or the build) and commit the JSON.
- The permissions and limits in `src/contrato.ts` mirror the api-ts validation; the test
  `apps/api-ts/tests/unit/widget-contrato-do-sdk.test.ts` checks both sides.
- The widget receives `react`, `react/jsx-runtime` and this SDK from the platform
  (`apps/web/core/lib/plugin-module-runtime.ts`): the widget bundle must leave them
  as `external`.

```bash
bun test                  # reference, packager, workspace_slug
./node_modules/.bin/tsc --noEmit
```
