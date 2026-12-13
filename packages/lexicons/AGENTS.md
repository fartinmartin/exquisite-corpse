# @ecc/lexicons — schemas and types

Valibot schemas are the **source of truth**. The atproto JSON lexicons in
`generated/` are derived from them, not the other way around. The package is
shared with the frozen atproto branch, so shapes are named after the records
(`club.exquisitecorpse.section`), not after Firestore collections.

## Adding or changing a record type

1. Edit/add a schema in `src/schemas/`
2. Export from `src/index.ts`
3. `pnpm lexicons:generate` (or `pnpm --filter @ecc/lexicons generate`) to
   regenerate `generated/*.json` — **committed**, because it is the document
   published to the app repo
4. `pnpm --filter @ecc/lexicons build`

## Key schemas

- `DrawingDataSchema` — mirrors canvas-paint's `paint.save()` output exactly:
  `width`, `height`, `version`, `paths[]` of `{ mode, points[], cap?, join?,
  tolerance?, scale? }`, optional `bgColor`/`margin`. It is stored in the index
  and normally published as the section's `drawing` JSON blob. Oversized 2020
  drawings use `LegacyBlob` (`ecc-legacy-v1`) on the wire only; import and
  rebuild expand them back into `DrawingData`. Floats never live in a record field.
- `SectionRecordSchema` — `club.exquisitecorpse.section`: `type` (top/mid/bot),
  `title`, optional free-text `artist`, the `drawing` blob and `createdAt`.
- `CorpseRecordSchema` — `club.exquisitecorpse.corpse`: three
  `com.atproto.repo.strongRef`s (`top`/`mid`/`bot`), `title`, `createdAt`.
- `LikeRecordSchema` — `club.exquisitecorpse.like`: a `subject` strongRef and
  `createdAt`.
- `StrongRefSchema`, `BlobRefSchema` — the two atproto reference shapes as they
  appear in record JSON.
- Index shapes in `src/schemas/app.ts` (`SectionIndexSchema`,
  `CorpseWithPanelsSchema`, `LikeStateSchema`, `GalleryPageSchema`,
  `AuditEntrySchema`, …) describe what the app reads from the loom index. They
  replace the Firestore-era types in `packages/firestore/src/types.ts` for new
  code.

## Tests

```bash
pnpm --filter @ecc/lexicons test
```

The test validates `generated/*.json` with loom's lexicon validator, then
validates sample records built from a fixture drawing. Until L7 ships an npm
alpha, it loads loom from the linked checkout's built `@loom-sdk/atproto`
package (`../loom/packages/atproto/dist/repo/index.js`); set
`ECC_LOOM_ATPROTO` to point elsewhere.

## Standard Schema

Valibot is Standard Schema compliant, so schemas pass directly to remote function
validators — no adapter:

```ts
import { DrawingDataSchema } from "@ecc/lexicons";
import { query } from "$app/server";

export const getDrawing = query(DrawingDataSchema, async (drawing) => { ... });
```
