# Replacing the rebuild with loom's read model

**Status:** not started, owner decision (2026-12-28). Nothing here has been run.

## Resume here

Loom can now do what `Pds.rebuildIndex` does by hand: views take `blobs` and `excludedBy`, and `repoIndex` with `materialize` and `reconcile` walks the repos. ECC has not switched, because the existing index does not fit the new shape and switching the code alone would lose two behaviours. Decide whether it is worth a data step, then do it after the Phase 8 cutover delta, not before.

## Why the code cannot just be swapped

- **Deletions are keyed wrongly.** `excludedBy` excludes a record when the exclusion table has a row whose _id_ is the record's row id (the view's `key`). `removeItem` inserts `deletions` rows with a generated id and keeps the record in `uri`. Under `excludedBy` every existing deletion would be ignored, and the next walk would bring every admin-deleted record back.
- **One deletions table, two key spaces.** Section and corpse row ids are record keys. A shared table keyed by record key would let a deleted section exclude a corpse or another repo's section with the same key. TIDs and Firestore ids make that unlikely, not impossible: any client can pick a record key.
- **Existing rows are not the mirror's.** `reconcile` only removes rows that carry loom's marker, and only `materialize` and `ctx.records` write it. Every section row, every imported corpse and every row from before this change has none. `materialize` adopts a row whose record still exists (it rewrites it and adds the marker). A row whose record was deleted or never published stays for good, where `pruneUnseen` removes it today.
- **The import stops working on adopted rows only if it moves too.** `ctx.records.put` refuses a row without the marker, so the import still publishes and upserts with `ctx.db`. Leave it that way until the cutover delta has run.

## Migration path

1. Back up the database.
2. Add two tables, `sectionExclusions` and `corpseExclusions`, whose row id is the record key. Copy every `deletions` row into the matching one, by `collection`. This only adds rows. Stop if two deletions in one collection share a record key.
3. Make `removeItem` write the exclusion tables, and point the views' `excludedBy` at them.
4. Add views for `sections` (with `blobs.drawingJson`, decoding through `parseDrawing(..., { source: "blob" })` and limited to `MAX_DRAWING_BYTES`) and reuse the `likes` and `corpses` views. Call `Records.assertValidEccRecord` in each `map`, since a read model does not validate against the lexicon.
5. Run `materialize` to `done` for the three views over `repoIndex`, with the same sources as today (the app repo, `artists`, `ECC_REBUILD_DIDS`). Check `skipped`, `failed` and `incomplete` are empty before going on.
6. List the rows of the three record tables that still have no marker. Each is an orphan: its record is gone, or its repo was not in the sources. Check them by hand. **This is the destructive step:** delete only the ones confirmed gone, and only from repos whose walk completed.
7. Replace `rebuildIndex`, the `ingest*` and `pruneUnseen` functions and `Admin.ingest*` with `materialize` and `reconcile`, and move `saveSection` to `ctx.records`. Drop `deletions` once a rebuild has run cleanly against production data.

`itemState`, `artists` and `auditActions` are keyed independently of the record rows and need nothing.
