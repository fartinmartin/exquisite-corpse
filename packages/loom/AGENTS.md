# @ecc/loom — the loom index and backend

The data layer for the atproto rebuild: loom tables, loom functions, and the
client the app calls. It replaces `@ecc/firestore` for new code; Firestore stays
only for the Phase 8 import.

## Layout

- `src/model.ts` — the index tables (`sections`, `corpses`, `likes`,
  `auditActions`) and the loom app. Every row carries its `did`, `rkey`, `uri`
  and `cid`; `hidden`, `hiddenBy` and `legacyLikes` are app-only columns.
- `src/functions.ts` — the loom queries and mutations: save/assemble, reads,
  random sibling, like/unlike, hide cascade, delete, audit, summaries, integrity.
- `src/client.ts` — `createClient(backend, { clubDid })`, the namespaces the app
  uses: `Sections`, `Corpses`, `Likes`, `Admin`.
- `src/backend.ts` — `createMemoryBackend`, a memory store with one
  actor-bound repo per DID. The server holds the club's repo. It takes the OAuth
  `auth` and a `personal` resolver so a signed-in artist writes to their own PDS.
- `src/oauth.ts` — `createOAuth` (loom's `atprotoOAuth`, sqlite or memory
  stores), `loopbackConfig`, `personalRepos`, handle ↔ DID helpers, and the
  session-cookie helpers the app uses. `tests/oauth.test.ts` signs in against a
  Vivarium (`VIVARIUM_URL=http://localhost:2583 pnpm test`; skipped without it).
- `src/pds.ts` — the club on a real PDS: `clubCredential` (app-password session that renews itself), `clubPdsRepo`, `publishLexicons`, and `rebuildIndex` (pages `listRecords` over the club and every known artist repo into the index, in place, pruning rows whose record is gone). `tests/pds.test.ts` runs it against a Vivarium. `vivariumTransport` (in `oauth.ts`) answers handle verification from the box; dev and tests only.
- `src/fixtures.ts` — `seedFixtures`/`fixtureDrawing` for `ECC_FIXTURES=1`.
- `src/records.ts` — `assertValidEccRecord`: every record is checked against its published lexicon (with `strongRefLexicon`) before it is written.

## Draw orchestration and loom asks

One loom handler writes one actor's repo. A draw needs two: the section in the
artist's repo (or the club's, for a guest) and the corpse in the club's. The
client therefore calls two loom contexts inside one app mutation — never a
foreign publish (L1: this is loom's endorsed shape; `serviceRepoResolver` routes
the club DID to the credential the server holds). The two writes are not atomic.

- A draw takes the thirds the artist drew against as section URIs, checks them
  (wrong third → `SiblingSectionError`, before anything is saved), and falls
  back to a random visible section for one that is gone. A third nobody has
  drawn yet is filled with the new drawing. Corpse titles are a word from each
  third's title.
- Record keys are `nextTid()`; CIDs are what the repo returns (`cidForRecord`
  and `cidForBlob` hooks on the memory repo). `insert` throws on an existing
  id, so never reuse a key.
- Public views treat a hidden section as missing. `panelKey` (on corpse index
  rows) changes whenever what the public sees in any third changes; the app
  puts it in thumb and OG URLs, because a corpse's own CID does not change when
  a third is hidden or deleted.
- Listing queries take `sort: "date" | "likes"` and rank every match before
  paging; likes are `legacyLikes` plus like records (`countBy`).

- A drawing over `MAX_DRAWING_BYTES` (900 KB) is refused before it is
  uploaded (`DrawingTooLargeError`); the lexicon's blob `maxSize` says the same.
- `deletions` remembers records an admin deleted from the index but not from
  their owner's repo. `Admin.ingestSection` is the rebuild's entry point and
  skips them; a rebuild must never truncate `deletions`, `hidden` or the audit
  log.

Open seams are logged in `docs/plans/loom-backend.md` (Edges hit): a PDS
adapter's own `lexicon` check takes one document, and `random()` cannot skip a
row.

## "Reset likes" (D8)

Only the frozen `legacyLikes` columns are cleared. Like records live in other
people's repos and are never touched by an admin action.

## Dependency on loom

Rebuilding never truncates: app-only columns live on the same rows as the record columns, so an in-place rebuild keeps them and a rebuild into an empty index loses them.

Until L7 ships an npm alpha, `@loom-sdk/app` is a `link:` to `../loom`. It needs
a built sibling checkout (`packages/*/dist`), which is also why the tests load
loom's built dist. `pnpm install` without the sibling fails; nothing deploys
before the alpha.

## Commands

```bash
pnpm --filter @ecc/loom build
pnpm --filter @ecc/loom check
pnpm --filter @ecc/loom test
```
