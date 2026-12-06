# @ecc/core — shared domain, no environment

Canvas composition, server-side image rendering and admin token signing. Compiles
to `dist/` (NodeNext ESM); build with `pnpm --filter @ecc/core build` (the app's
build does it too).

Nothing here imports `$app/*`, `@netlify/*`, `file`/`document` globals at module
scope, or a native module. That is what makes it usable from the app, from
scripts, and from the frozen atproto branch if that comes back.

## Layout

```
src/
  index.ts   exports * as Compose, Thumb, Og, Admin
  compose.ts stack(), THUMB_WIDTH, OG_WIDTH/OG_HEIGHT, OgImage
  thumb.ts   Thumb.renderThumb(drawings, { key, createCanvas }) → WebP bytes
  og.ts      Og.renderOg(drawings, { key, createCanvas }) → JPEG bytes
  admin.ts   Admin.SESSION_MS / signAdminToken / verifyAdminToken / checkPassword
  browser.ts (subpath @ecc/core/browser) renderDrawing, replay, blit, drawingsToPng
```

## The canvas factory

`Thumb`, `Og` and `Compose.stack` take a `createCanvas` (canvas-paint's
`CanvasFactory`) instead of importing one, so the package never depends on a
native binary:

- server: `@napi-rs/canvas` via `packages/app/src/lib/server/canvas.ts`
- browser: a plain `document.createElement("canvas")` (see `browser.ts`)

Keep this rule when adding rendering code — a native import here breaks the app's
SSR build, and a `document` reference breaks the server.

## Errors

Returned as values, colocated with the code: `Thumb.RenderError` and
`Og.OgRenderError` wrap the cause and are reported by the route that renders.
`Admin` returns booleans; callers turn them into 401s.

## Admin tokens

`signAdminToken`/`verifyAdminToken` take the secret as an argument (never read
`process.env` here). The token is `<issued ms>.<hmac-sha256>`, valid for
`SESSION_MS` (a day). `checkPassword` compares HMACs, not raw strings, so the
comparison is constant-time over equal-length buffers.

## Browser entry

`@ecc/core/browser` is a separate export so the server bundle never pulls
DOM-oriented helpers. `@fartinmartin/canvas-paint` touches `document` at module
scope, so it is imported dynamically inside the functions; callers must be in the
browser when they call them.
