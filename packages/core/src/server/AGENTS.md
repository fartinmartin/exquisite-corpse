# @ecc/core/server — the loom index and backend

The data layer for the atproto rebuild: loom tables, loom functions, and the
client the app calls. It replaces `@ecc/firestore` for new code; Firestore stays
only for the Phase 8 import.

## Layout

- `src/server/model.ts` — the index tables and the loom app. **Record-derived**
  (wiped and rebuilt from the repos): `sections`, `corpses`, `likes`; each row
  carries its `did`, `rkey`, `uri` and `cid`. **App-only** (never wiped, never
  written by a rebuild): `itemState` (`hidden`, `hiddenBy`, `legacyLikes`,
  keyed by record uri; a row exists only while something is set), `deletions`,
  `artists`, `auditActions`. Reads join `itemState` in by uri (`loadStates`,
  `toSection(row, state)`).
- `src/server/functions/` — the Loom handlers for gallery, likes, moderation, repo rebuild and legacy import. `index.ts` assembles the handler map; its keys are used by Loom to call handlers.
- `src/server/client.ts` — `Client.create(backend, { appDid })` exposes `Sections`, `Corpses`, `Likes`, `Admin` and `Import`.
- `src/server/backend.ts` — `Backend.createMemory`, loom's `memoryAdapters` with one
  actor-bound repo per DID (the server holds the app's repo; it takes the OAuth
  `auth` and a `personal` resolver so a signed-in artist writes to their own
  PDS), and `Backend.createPostgres` (`postgresAdapters` over one shared
  `createPoolDatabase`; real repos required; returns `publishing`, the queue and repos the flush function drains). `chooseStore(env)` and
  `databaseUrl(env)` decide between them. `tests/postgres.test.ts` runs the core
  flows on PGlite, a real Postgres engine in process (loom's own approach).
- `src/server/oauth.ts` — `OAuth.create` (loom's `atprotoOAuth`; Postgres, sqlite or memory
  stores), `configFromEnv`, `networkFromEnv` (the one `AtprotoNetwork` every adapter gets; a Vivarium box when `ECC_PLC_URL` is set), `loopbackConfig`, `personalRepos`, the scopes (`deriveScopes`), and the `ecc` cookie prefix. Handle ↔ DID lookups are loom's `atprotoIdentity`, which returns failures as values. `tests/oauth.test.ts` signs in against a
  Vivarium (`VIVARIUM_URL=http://localhost:2583 pnpm test`; skipped without it).
- `src/server/pds.ts` — `Pds.appRepo` with the app-password session from Loom, lexicon publication, and `rebuildIndex`, which walks `listRecords` over the app and every known artist repo. `tests/pds.test.ts` runs it against a Vivarium.
- `src/server/collections.ts` and `src/server/records.ts` — collection identifiers, record construction, lexicon validation and expected CIDs for import verification.
- `src/server/fixtures.ts` — `Fixtures.seed` and `Fixtures.drawing` for `ECC_FIXTURES=1`.

## Records and rows

Likes and new corpses are written with `ctx.records`, through the views in `model.ts`, so the publish and the row come from one mapping. Rows written that way carry loom's mirror marker; rows written by `ctx.db` (sections, the import, the rebuild, and everything from before) do not, and `ctx.records.delete` leaves those alone and `ctx.records.put` refuses them. That is why `unlike` also deletes the row and the import still publishes and upserts by hand. Replacing the rebuild with `repoIndex` and `materialize` needs a data migration: see `docs/plans/loom-rebuild-migration.md`.

## Draw orchestration and loom asks

One loom handler writes one actor's repo. A draw needs two: the section in the
artist's repo (or the app's, for a guest) and the corpse in the app's. The
client therefore calls two loom contexts inside one app mutation — never a
foreign publish (L1: this is loom's endorsed shape; `serviceRepoResolver` routes
the app DID to the credential the server holds). The two writes are not atomic.

- A draw takes the sections the artist drew against as section URIs, checks them
  (wrong section → `SiblingSectionError`, before anything is saved), and falls
  back to a random visible section for one that is gone. A section nobody has
  drawn yet is filled with the new drawing. Corpse titles are a word from each
  section's title.
- Record keys are `nextTid()`; CIDs are what the repo returns (`cidForRecord`
  and `cidForBlob` hooks on the memory repo). `insert` throws on an existing
  id, so never reuse a key.
- Public views treat a hidden section as missing. `panelKey` (on corpse index
  rows) changes whenever what the public sees in any section changes; the app
  puts it in thumb and OG URLs, because a corpse's own CID does not change when
  a section is hidden or deleted.
- Listing queries take `sort: "date" | "likes"` and rank every match before
  paging; likes are `legacyLikes` plus like records (`countBy`).

- A drawing over `MAX_DRAWING_BYTES` (900 KB) is refused before it is
  uploaded (`DrawingTooLargeError`); the lexicon's blob `maxSize` says the same.
- `Sections.tryDraw` returns tagged sibling and size errors to the app. Loom mutation handlers continue to throw on failure so their transaction aborts.
- `deletions` remembers records an admin deleted from the index but not from
  their owner's repo. `Admin.ingestSection` is the rebuild's entry point and
  skips them; a rebuild must never touch `deletions`, `itemState`, `artists` or
  the audit log. `tests/app-state.test.ts` wipes the record tables, rebuilds,
  and checks all of them are intact and applied to the rebuilt rows.

Open seams are logged in `docs/plans/loom-backend.md` (Edges hit): a PDS
adapter's own `lexicon` check takes one document, and `random()` cannot skip a
row.

## "Reset likes" (D8)

Only the frozen `legacyLikes` columns are cleared. Like records live in other
people's repos and are never touched by an admin action.

## Dependency on loom

Rebuilding only writes the record-derived tables, so the app-only tables survive a wipe of those (see Layout).

`@loom-sdk/app` is pinned in `packages/core/package.json`; import from it or its subpaths only. `pnpm run loom:local` is for experiments only and is reverted with `pnpm run loom:npm`.

## Commands

```bash
pnpm --filter @ecc/core build
pnpm --filter @ecc/core check
pnpm --filter @ecc/core test
```
