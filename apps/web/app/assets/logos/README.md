# Brand — Avião

Three files, each for a context. All use the same gradient
(`#12315F` → `#2BA6E0`) and the same aircraft geometry, so switching from one to
another does not change the identity.

| File | Where to use |
|---|---|
| `aviao-mark.svg` | Full mark: aircraft + flight route (starting point and arc). Loading screens, login, instance-unavailable screen. |
| `aviao-icon.svg` | Silhouette only, tight framing. Favicon, sidebar, avatars — **below ~48px use this one**: the route's thin strokes turn into noise at small sizes. |
| `aviao-horizontal.svg` | Mark + "Avião" wordmark. Headers and printed documents. The text uses `currentColor`, so it follows the light/dark theme without needing two versions. |

## Favicons

Generated from `aviao-icon.svg` (`apps/web/app/assets/favicon/`). To
regenerate after changing the mark:

```bash
for s in 16 32 180; do inkscape aviao-icon.svg -o fav-$s.png -w $s -h $s; done
inkscape aviao-icon.svg -o fav-48.png -w 48 -h 48
convert fav-16.png fav-32.png fav-48.png favicon.ico
```

> The previous favicons were 1.2 MB copies of the old logo PNG — at each
> of the four sizes. The current ones range from 645 B to 15 KB.

## Loading animation

`core/components/common/plane-flight-loader.tsx` makes the airplane cross the screen
from end to end, with a trail and a dashed route. It is used in the `HydrateFallback` of
`app/root.tsx` — the screen that appears before the application hydrates. The keyframes
live in `styles/plane-loader.css` (plain CSS, to animate on the very first paint) and
respect `prefers-reduced-motion`.

For inline loading states (panels, modals) keep using `LogoSpinner`, which
shows the mark with a light float.
