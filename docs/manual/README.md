# User manual

- **`manual.md`**: the source. Edit here.
- **`manual-aviao.pdf`**: the deliverable, generated from the `.md`.
- **`estilo.css`**: typography and page breaks of the PDF.
- **`gerar-pdf.sh`**: `pandoc → HTML → headless Chrome → PDF` pipeline.
- **`img/`**: screenshots (80), taken from the 10.1.2.12 environment: the app, the
  workspace settings and god-mode.
- **`capturas.json`**: inventory of the captures + what the sweep found
  (JS errors, 404 routes and English phrases in the interface).
- **`demo-dados.mjs`**: creates (and later deletes) the demo data used in some
  captures.

## Regenerating the PDF

```bash
cd docs/manual && ./gerar-pdf.sh
```

Requires `pandoc` and `google-chrome`/`chromium`. The Markdown `\newpage` becomes a
page break in the PDF.

## Regenerating the captures

`capturar.mjs` walks through the screens and `capturar-layouts.mjs` switches layout
(kanban, calendar, spreadsheet, timeline). Together they:

1. log in,
2. visit every route,
3. take a capture of each screen,
4. **sweep all visible text looking for English**. The criterion is the
   presence of an English function word (the, your, add, settings...) in a phrase
   without accents, not a fixed list of terms, which was what let things like
   "All work items" slip through. It was written for the Portuguese UI; with the
   English UI it flags almost everything,
5. record JavaScript errors, HTTP 5xx responses and routes that fall to the 404.

The result of the sweep goes to `capturas.json`. Expected noise: names of
entities migrated from the SAC ("CAMARA MUNICIPAL DE ... DO SUL") match the word
"do" (back when the sweep looked for English).

To run it (Playwright is not a dependency of the monorepo):

```bash
mkdir -p /tmp/pw && cd /tmp/pw && npm i playwright && npx playwright install chromium
cp <repo>/docs/manual/capturar*.mjs .          # ESM ignores NODE_PATH:
                                               # the script has to sit next to
                                               # Playwright's node_modules
BASE=http://10.1.2.12 OUT=<repo>/docs/manual/img node capturar.mjs
node capturar-layouts.mjs
```

Login for the captures: `EMAIL`/`SENHA` (default `mateus@qualitysistemas.com.br`).

## Demo data

Some screens only exist with data in them: the support conversations, the urgent
ticket banner and the bot queues/menu. `demo-dados.mjs` creates that content,
with the conversations following the bot's real flow (problem → confirmation →
menu number), and then removes it by an exact list of identifiers.

```bash
cd docs/manual
DATABASE_URL="postgresql://plane:plane@10.1.2.12:5432/plane" bun demo-dados.mjs criar
# ... capture the screens ...
DATABASE_URL="postgresql://plane:plane@10.1.2.12:5432/plane" bun demo-dados.mjs apagar
```

> The fictitious phone numbers use area code 99 (`5599900...`) because the
> `5567999` prefix collides with hundreds of real contacts migrated from the SAC,
> and removal is by id list, never by prefix.

## When changing `packages/*`

The `web` build consumes the **`dist/` of the `@plane/*` packages**, not `src/`.
Changed `packages/constants` and the screen is still the same? You need
`pnpm --filter @plane/constants build` before `pnpm --filter web build`.

## When changing the interface

If a screen changes layout, redo the matching capture and update the part of
`manual.md` that describes it: the manual is written on top of what the image
shows.
