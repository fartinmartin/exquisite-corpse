# @ecc/app — SvelteKit app

This checkout runs the atproto app. Production stays on the `firestore` branch until cutover. The Phase 8 bulk load is complete; keep the scripts for the final delta.

## SvelteKit 3 config

All config is passed to the `sveltekit()` plugin in `vite.config.ts`; there is no
`svelte.config.js`. Import app code with `#lib/…` and the file extension
(`#lib/server/admin.ts`). Redirects to another origin need `{ external: true }`.
TypeScript stays on 6 (SvelteKit 3's peer range).

Two experimental flags are enabled:

- `compilerOptions.experimental.async` — `await` in components and `$derived`
- `experimental.remoteFunctions` — `.remote.ts` files (`query`, `command` from `$app/server`)

## Remote functions vs endpoints

Mutations are remote `form`s (or `command`s with no form); reads are `query`; `+server.ts` is for raw HTTP only (external callers, images, redirects other services follow). Sign-in and sign-out are the `login` and `logout` forms in `lib/auth/auth.remote.ts`; spread them onto a `<form>`, give `return` a hidden input, and redirect through `safeReturn`. Kept as `+server.ts`: `oauth/callback`, `oauth-client-metadata.json`, `og/*`, `thumbs/*`, `api/budget`. Kept as `+page/+layout.server.ts`: `admin` (guard), `draw` (site state from `platform`), and the `gallery/*` old-URL redirects. Smoke scripts read remote form actions off the rendered page (`?/remote=<hash>/<name>`; send `Accept: text/html`, or SvelteKit answers as JSON) and resolve command/query IDs from the current Vite-transformed module path.

## Data flow

- **Reads** — `query` in a `*.remote.ts`: page-local ones sit next to their routes (`draw`, `gallery`, artist and section pages), while shared ones belong in the nearest common tree (`lib/corpse/{corpses,likes}.remote.ts`, `lib/auth/viewer.remote.ts`, `routes/admin/admin.remote.ts`). Public data comes from `@ecc/core/server` through the lazy backend in `lib/server/loom.ts` (started at boot by the `init` hook, so a server with no backend fails at startup); `lib/server/loom-views.ts` maps index shapes to the view types in `lib/types.ts`.
- **Writes** — `command` in the same place, called from event handlers. Every
  visitor-facing write calls `requireWritable()` first (`src/lib/server/writable.ts`);
  it can't live in the `handle` hook because remote requests carry a
  client-controlled page URL.
- **Images** — `/thumbs` and `/og` are keyed `<collection>/<did>/<rkey>?v=<render>-<cid>[-<panelKey>]`
  (`lib/thumbs.ts`). A corpse's `panelKey` changes when a section is hidden or
  deleted, and `lib/server/render-source.ts` is the one place that decides what
  a render shows. A render is stored only under the current `?v=`; hide and
  delete call `forgetThumbs` for the item and every corpse it is in.
- **SSR** — page data uses `$derived(await query(...))` **without** a
  `<svelte:boundary pending>` wrapper: a boundary with a `pending` snippet renders
  only that snippet on the server. Use boundaries only for intentionally
  client-loaded UI.
- **Auth-less identity** — `hooks.server.ts` sets `ecc_guest_handle` on `/draw`;
  it is the default artist name. Signed-in likes are records; legacy counts live in the index.
- **Caching** — `hooks.server.ts` marks public pages and the public remote
  queries (`listGallery`, `getSection`, `getCorpse`, `getArtist`) as
  CDN-cacheable; per-visitor state (like counts) comes from `getLikeState` after
  hydration.
- **Sign-in** — atproto OAuth through loom (`OAuth.create` from `@ecc/core/server`, wired in `lib/server/loom-backend.ts`). The `login` remote form (`lib/auth/auth.remote.ts`) starts it; `/oauth/callback` sets the session cookie (`__Host-ecc_session` over https, `ecc_session` on the http loopback; httpOnly; the browser never sees an atproto token); the `logout` remote form revokes the grant. `OAuth.create` is loom's `createSignIn`: begin, callback and logout are `signIn.begin`, `complete` and `end`, which return failures as values; `/oauth-client-metadata.json` serves `signIn.metadata`. Whether cookies are `Secure` comes from the app's configured origin (`ECC_OAUTH_REDIRECT_URI`), not from the request. Locally the client is atproto's loopback one on `http://127.0.0.1:$PORT`; set `ECC_OAUTH_CLIENT_ID` and `ECC_OAUTH_REDIRECT_URI` for previews and production. Remote functions read the session with `getActor(event)` (`lib/auth/session.server.ts`), which is `signIn.actor(event.cookies)`. The header's viewer (`lib/auth/viewer.svelte.ts`) is fetched in the browser after hydration so cached public pages stay the same for everyone. A signed-in draw writes the section to the artist's own PDS; the corpse always goes to the app repo.
- **Admin** — `/admin` is open to a signed-in account whose DID is in
  `ECC_ADMIN_DIDS` (`src/lib/server/admin.ts`); anyone else sees the door page
  (`admin/access.svelte`). `requireAdmin(cookies)` guards admin remote commands
  and returns the DID the audit log records. The backstage reads and writes the
  loom index. `scripts/signin-smoke.mjs` is the HTTP smoke test against a
  Vivarium.
- **Site mode** — open / read-only / closed, stored per deploy in Netlify Blobs
  (`src/lib/server/site-mode.ts`) and changed from `/admin` or the budget hook.

## Data

The whole app reads `@ecc/core/server`, through the lazy backend in `lib/server/loom.ts`; `@ecc/firestore` is no longer an app dependency (it stays in the repo for the Phase 8 import). `lib/server/loom-backend.ts` (`openBackend`, no `#lib` or `$app` imports, so the scheduled function can import it) picks the store with `Backend.chooseStore`: with `NETLIFY_DB_URL` (injected by Netlify Database) or `ECC_DATABASE_URL` it is Postgres (`Backend.createPostgres` and `OAuth.create` on one shared `Backend.createPoolDatabase(pg.Pool)`), which needs `ECC_SERVICE_PDS` and refuses `ECC_FIXTURES=1`; without one it is the memory store, which the server refuses to start on unless `ECC_FIXTURES=1` (seeded by `Fixtures.seed`).
A Postgres index is not rebuilt at boot (`ECC_REBUILD_ON_BOOT=1` does it once).
`netlify/functions/flush.ts` is a scheduled function (every minute) that boots the
same backend, drains the publish queue (`publishQueue.drain`, bounded well
inside Netlify's 30-second limit) and calls `recoverEffects()`; Netlify runs
scheduled functions only for the published production deploy, never branch
deploys or previews.

## Routes and shell

- `/` home (a random corpse), `/gallery` (the wall), `/corpse/[rkey]` (a corpse),
  `/@[handle]` (an artist), `/@[handle]/[rkey]` (a section), `/draw`, `/admin`.
  The old `/gallery/corpse/[id]` and `/gallery/section/[id]` URLs are 301s.
  Handles resolve through loom's cached identity adapter (`resolveHandles` in `lib/server/loom.ts`); a DID without a verified handle links as itself.
- The root layout loads shared styles and Recursive. `routes/(site)` owns the public header and doodles, `(auth)` the OAuth callback and metadata endpoints, and `(images)` the OG and thumbnail endpoints. `/admin` has its own layout and sidebar. Route groups appear in route IDs, not URLs.
- Page UI and private helpers live beside the route: the draw surface, tools, `DrawSession` and peek beside `/draw`; the section player beside `/@[handle]/[rkey]`; the browse, activity and health trees beside their admin pages. `lib/corpse` owns shared composition and playback, `lib/auth` owns sign-in, viewer context and session helpers, and `lib/site` holds shared navigation and gestures. `@ecc/components` owns reusable UI, base CSS and controls. Root `boot()` seeds the viewer.

## Drawing (canvas-paint)

`@fartinmartin/canvas-paint` touches `document` at module scope, so it is imported **dynamically inside `$effect`** (see `src/routes/(site)/draw/surface.svelte`). Only the active canvas mounts a `Paint` instance.

Paint measures its own canvas before CSS applies and can initialize at the document
width (1080px) instead of the CSS width. `surface.svelte` calls
`paint.resize({ target })` after creating it, and on host resize.

## Rendering

Display, replay and download use `Drawing` from `@ecc/core/browser` (`Drawing.render`, `Drawing.replay`, `Drawing.blit`, `Drawing.toPng`); the pixels come from `render()` / `drawPaths()` in `canvas-paint/render`. Shared sizes and colors come from `Shapes` in `@ecc/core`.

Server images come from `@ecc/core` too, but the app supplies the canvas:

```ts
import { Thumb } from "@ecc/core/render";
import { serverCanvas } from "#lib/server/canvas.ts";

await Thumb.render(drawings, { key, createCanvas: await serverCanvas() });
```

`src/lib/server/thumbs.ts` keeps only the Netlify Blobs cache (`readCached`,
`writeCached`, `forgetThumbs`); `src/lib/thumbs.ts` builds URLs. Bump
`RENDER_VERSION` in `lib/thumbs.ts` whenever rendered output changes — it is part
of every thumb/OG URL and blob key.

## Dev

```bash
pnpm dev                  # varlock injects secrets, then vite
ECC_FIXTURES=1 pnpm dev   # in-memory sample data, no Firebase credentials needed
```

Fixture mode seeds the loom index (`packages/core/src/server/fixtures.ts`) when
`ECC_FIXTURES=1`. Firestore emulator: set `FIRESTORE_EMULATOR_HOST` +
`GCLOUD_PROJECT` instead of the service-account variables (only the scripts
package still talks to Firestore).

## Deploy

Netlify (SSR functions) via `@sveltejs/adapter-netlify`; `netlify.toml` at the repo
root sets `base = apps/ecc` and Node 24 (loom's `engines`). `@ecc/core` installs
`@loom-sdk/*` from npm (L7 done), so the build no longer needs a sibling checkout. The `firestore` branch is production. Netlify
holds `FIREBASE_SERVICE_ACCOUNT` and `ECC_ADMIN_PASSWORD`; Firebase keeps the data
but no longer serves the app. `netlify/edge-functions/` rate limits saves and likes.
