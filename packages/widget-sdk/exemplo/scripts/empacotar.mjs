// Combines manifest.json and the build (dist/<entry>) into widget.zip, the file you
// upload in "Manage widgets > Upload my widget" or in Settings > Widgets.
import { readFileSync, writeFileSync } from "node:fs";
import { strToU8, zipSync } from "fflate";

const manifesto = JSON.parse(readFileSync("manifest.json", "utf8"));

const zip = zipSync({
  "manifest.json": strToU8(JSON.stringify(manifesto, null, 2)),
  [manifesto.entry]: readFileSync(`dist/${manifesto.entry}`),
});

writeFileSync("widget.zip", zip);
console.log(`widget.zip ready: ${manifesto.name} ${manifesto.version}`);
