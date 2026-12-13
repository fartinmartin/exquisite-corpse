# @ecc/core — shared domain and runtime entries

Build with `pnpm --filter @ecc/core build` after building `@ecc/lexicons`. NodeNext emits `dist/` including `server/`. The app's build does both in order.

Keep the root browser-safe. Loom, Postgres, PDS and OAuth code stays under `@ecc/core/server` (see `src/server/AGENTS.md`). The app and scripts own platform configuration.

## Layout

```
src/
  index.ts   Shapes and lexicon types
  shapes.ts  shared measurements, palette, swatches and motion
  server/    @ecc/core/server
  render.ts  @ecc/core/render exports Compose, Thumb and Og
  compose.ts stack(), THUMB_WIDTH, OG_WIDTH/OG_HEIGHT, OgImage
  thumb.ts   Thumb.renderThumb(drawings, { key, createCanvas }) → WebP bytes
  og.ts      Og.renderOg(drawings, { key, createCanvas }) → JPEG bytes
  browser.ts (subpath @ecc/core/browser) renderDrawing, replay, blit, drawingsToPng
```

## The canvas factory

`Thumb`, `Og` and `Compose.stack` take a `createCanvas` (canvas-paint's
`CanvasFactory`) instead of importing one, so the package never depends on a
native binary:

- server: `@napi-rs/canvas` via `apps/ecc/src/lib/server/canvas.ts`
- browser: a plain `document.createElement("canvas")` (see `browser.ts`)

Keep this rule when adding rendering code — a native import here breaks the app's
SSR build, and a `document` reference breaks the server.

## Errors

Returned as values, colocated with the code: `Thumb.RenderError` and
`Og.OgRenderError` wrap the cause and are reported by the route that renders.

## Browser entry

`@ecc/core/browser` is a separate export so the server bundle never pulls
DOM-oriented helpers. `@fartinmartin/canvas-paint` touches `document` at module
scope, so it is imported dynamically inside the functions; callers must be in the
browser when they call them.
