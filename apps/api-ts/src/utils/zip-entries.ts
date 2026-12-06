// Normalization of the paths of an extension ZIP (plugin or widget).
//
// A package can come in two forms: with the files at the ZIP root, or
// wrapped in a directory (dist/manifest.json, meu-plugin/plugin.js…).
// Blindly removing the first segment of every path solves the second case
// and BREAKS the first: "assets/logo.svg" became "logo.svg", breaking any
// bundle reference to subfolders — and a nested `entry` could no longer be
// found, returning 400 on a valid ZIP.
//
// We only remove the root directory when the whole ZIP is inside it.

export function normalizeZipEntries(files: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const isDirEntry = (p: string) => p.endsWith("/");
  const paths = Object.keys(files).filter((p) => !isDirEntry(p) && p.split("/").filter(Boolean).length > 0);
  const isWrapped =
    paths.length > 0 &&
    paths.every((p) => p.split("/").filter(Boolean).length > 1) &&
    new Set(paths.map((p) => p.split("/").filter(Boolean)[0])).size === 1;

  const out: Record<string, Uint8Array> = {};
  for (const [filePath, data] of Object.entries(files)) {
    if (isDirEntry(filePath)) continue; // directory entry, not a file
    const parts = filePath.split("/").filter(Boolean);
    if (!parts.length) continue;
    const key = isWrapped ? parts.slice(1).join("/") : parts.join("/");
    if (key) out[key] = data;
  }
  return out;
}
