// The Quality brand on the PUBLIC pages (customer portal, work with
// us). They are HTML served by the API itself, without the web bundle, so the
// file comes from here and not from `apps/web/public`.
//
// Served as a file, not embedded in base64: 32 KB on every page load
// is wasteful, and the browser keeps the image for a year. When the art changes,
// change the file AND the route name (e.g. `marca-2.png`), otherwise whoever already visited
// keeps seeing the old one until the cache expires.

const ARQUIVO = new URL("../assets/marca-quality.png", import.meta.url);

/** Quality logo as PNG, with a long cache (the content never changes live). */
export const respostaDaMarca = (): Response =>
  new Response(Bun.file(ARQUIVO), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
