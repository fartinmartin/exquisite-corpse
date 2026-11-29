# @ecc/firestore — the data layer

All Firestore reads and writes live here. The app and scripts import namespaces;
nothing else touches `firebase-admin` query objects.

`main`/`types` point at `dist/` (NodeNext ESM). Build with
`pnpm --filter @ecc/firestore build` or run `pnpm dev` in the package for watch
mode.

## Domains

```
src/
  index.ts      exports * as Sections, Corpses, Likes, Admin, Thumbs, Drawing,
                Records, Client, Integrity, Audit + the types from types.ts
  client.ts     lazy firebase-admin app + Firestore instance, credentials
  records.ts    field masks, query building, doc ↔ type mapping, hidden filter
  sections.ts   Sections namespace + SectionNotFoundError, DrawingTooLargeError, …
  corpses.ts    Corpse assembly, by-section lookup, featuredIn
  likes.ts      guest (token) and authenticated (DID) likes
  thumbs.ts     drawing(s) for a thumb + the stored legacy thumb fallback
  drawing.ts    legacy → canvas-paint adapter (Drawing.toDrawingData)
  admin.ts      admin hide/unhide/list/delete
  integrity.ts  read-only consistency report (featuredIn mismatches)
  audit.ts      adminActions log with undo for hide/unhide
  fixtures.ts   in-memory sample data for ECC_FIXTURES=1
  types.ts      Section, Corpse, LikeState, Collection, …
```

## Conventions

- **Namespaces** — every file exports `export * as Sections from "./sections.js"`.
- **Errors as values** — `errore.createTaggedError` classes live in the domain
  file (`SectionNotFoundError`, `ThumbNotFoundError`, `NotFoundError`), are
  re-exported through the namespace, and are returned, never thrown.
- **Field masks** — reads go through `Records`, which names exactly the fields it
  needs: a drawing is up to ~900 KB, a thumb is base64, and `likedBy` is
  unbounded. Don't `select()`/read whole docs casually.
- **Hidden items** — public queries filter `hidden == false`; Firestore never
  matches documents missing the field, which is why `scripts` has `migrate:hidden`.

## Legacy drawings

The 2020 app stored `sections.drawing` as `{ [pathIndex]: PointCommand[] }`. New
drawings store canvas-paint `DrawingData`; `Drawing.toDrawingData()` normalizes
both shapes at read time. Don't write the legacy shape.

The adapter covers: 544×181 desktop coordinates vs the ~1080 space mobile saves
were normalized into (switched on by bounds), commands with no coordinates
(`clear`), fills, and JSON-export timestamp/ref shapes. Points past the panel edge
are left alone so framing matches the live site. Converted data is ~2.5× larger
than the legacy arrays, so `Sections.save` refuses drawings that would push a
document over ~900 KB (Firestore's limit is 1 MiB).

## Credentials

Accepted in this order by `Client`:

1. `FIREBASE_SERVICE_ACCOUNT` — the whole service-account JSON, raw or
   base64-encoded (preferred for hosts like Netlify; the project id comes from the
   JSON).
2. `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` + `FIREBASE_PROJECT_ID` — the
   individual fields from `packages/app/.env.schema`.
3. Application Default Credentials (local `gcloud`, or `GOOGLE_APPLICATION_CREDENTIALS`).

`FIREBASE_SERVICE_ACCOUNT` is parsed in memory and never logged. Credentials live
in 1Password: varlock resolves the refs for `pnpm dev`; one-off scripts use
`op read`. The only time a service-account `.json` exists is between key creation
and copying it into 1Password — delete it afterwards.

The emulator needs `FIRESTORE_EMULATOR_HOST` + `GCLOUD_PROJECT` and no
service-account variables. `FIRESTORE_DATABASE_ID` targets a named database
(e.g. `ecc-staging`).
