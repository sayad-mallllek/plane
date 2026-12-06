# My widget

Minimal project for a home page widget. The SDK comes along in
`vendor/widgets-aviao.tgz` (downloaded from the instance itself).

```bash
npm install
npm run dev        # http://localhost:5173 with test data (dev/dados-de-teste.ts)
npm run empacotar  # builds and generates widget.zip
```

1. Edit `src/index.tsx` (the component) and `manifest.json` (name, version, permissions).
2. In `npm run dev`, the selector at the top shows the widget at each card size.
3. `npm run empacotar` generates `widget.zip`.
4. On the home page, open **Manage widgets > Upload my widget** and choose the zip.
   The widget appears only for you.
5. For everyone to see it, ask whoever administers the instance to **Make global** in
   Settings > Widgets > From users.

On each new upload, increase `version` in `manifest.json`: the same name and version do not
get in twice.

To update the SDK, download it again from `https://<your instance>/sdk/widgets-aviao.tgz`,
replace the file in `vendor/` and run `npm install`.
