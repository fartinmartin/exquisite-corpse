# @ecc/lexicons — schemas and types

Valibot schemas are the **source of truth**. The atproto JSON lexicons in
`generated/` are derived from them, not the other way around. The package is
shared with the frozen atproto branch, so shapes are named after the records
(`club.exquisitecorpse.section`), not after Firestore collections.

## Adding or changing a record type

1. Edit/add a schema in `src/schemas/`
2. Export from `src/index.ts`
3. `pnpm lexicons:generate` (or `pnpm --filter @ecc/lexicons generate`) to
   regenerate `generated/*.json` — gitignored, produced at build time
4. `pnpm --filter @ecc/lexicons build`

## Key schemas

- `DrawingDataSchema` — mirrors canvas-paint's `paint.save()` output exactly:
  `width`, `height`, `version`, `paths[]` of `{ mode, points[], cap?, join?,
  tolerance?, scale? }`, optional `bgColor`/`margin`. This is what gets stored in
  the `drawing` field.
- `SectionRecordSchema` — the full `club.exquisitecorpse.section` record. The
  `render` blob field is omitted here (server-managed, not validated client-side).
- `CorpseRecordSchema` — a completed corpse (three sections + metadata).
- `SectionTypeSchema` — `"top" | "mid" | "bot"`.

## Standard Schema

Valibot is Standard Schema compliant, so schemas pass directly to remote function
validators — no adapter:

```ts
import { DrawingDataSchema } from "@ecc/lexicons";
import { query } from "$app/server";

export const getDrawing = query(DrawingDataSchema, async (drawing) => { ... });
```
