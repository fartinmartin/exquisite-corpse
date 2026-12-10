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
  actor-bound repo per DID. The server holds the club's repo.
- `src/fixtures.ts` — `seedFixtures`/`fixtureDrawing` for `ECC_FIXTURES=1`.
- `src/rkeys.ts` — TIDs and the derived CID used in the memory phase.

## Draw orchestration and loom asks

One loom handler writes one actor's repo. A draw needs two: the section in the
artist's repo (or the club's, for a guest) and the corpse in the club's. The
client therefore calls two loom contexts inside one app mutation — never a
foreign publish. This is the L1 seam; the durable outbox path in Phase 6 still
needs loom's answer.

Other open seams, all logged in `docs/plans/loom-backend.md`:

- **L5** — the memory repo returns no CID, so the index derives one from the
  record JSON. A real PDS supplies the authoritative CID.
- **L8** — random visible siblings and like counts scan the index. Replace with
  the loom primitive when it lands.
- **L11** — publishes do not attach the lexicon: loom's validator cannot resolve
  `com.atproto.repo.strongRef` or a blob JSON field yet. The Phase 2 tests
  validate the JSON and sample records.

## "Reset likes" (D8)

Only the frozen `legacyLikes` columns are cleared. Like records live in other
people's repos and are never touched by an admin action.

## Dependency on loom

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
