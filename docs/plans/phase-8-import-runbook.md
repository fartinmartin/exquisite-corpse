# Phase 8 import runbook

**Status (2026-12-13):** stages 1–3 complete on `ecc-loom`. The club repo and index verified twice: 249 sections, 240 corpses, 72 legacy likes, 4 hidden items, 3 audit entries. No skips or missing panels. A second write pass reported all 492 entries unchanged. Archive: `~/ecc-firestore-export-2026-12-13.json`. Bulk report: `~/ecc-import-report-2026-12-13T21-18-55-580Z.json`.

**Resume here:** verify publishing after OAuth access-token expiry. At owner-approved cutover, run Stage 4 with a fresh export and the updated importer. Firestore remains live until then.

**Local decoder rehearsal (2026-12-14):** Reimported this archive into a disposable Postgres 16 index and a local Vivarium repo, verified 25 sampled records, and rebuilt the index with 249 sections and 240 corpses, zero skips. A post-rebuild dry run found all 492 archived items unchanged, and a direct rebuild left both local repo heads unchanged. With a signed-in allowlisted account, `/admin/health` reported zero broken panels. In Chromium, 26 old URLs returned 301s and their destinations painted 46 panels, including all six `ecc-legacy-v1` drawings. Separately, rendering the same archive through the Firestore and Loom thumbnail pipelines produced byte-identical WebP files for 20 visible corpses and all six compact sections. A fresh admin could sign in to a closed site and reopen it.

**Deployed rehearsal (2026-12-15):** `87dcde6` is on [`ecc-loom`](https://ecc-loom.netlify.app) as deploy `6b2159cc29e695e5642e7d0b`. Chromium followed 11 old URLs and painted 21 panels, including the six compact drawings. All 11 fresh share images and WebP thumbnails rendered; the six compact thumbnails matched the Firestore reference pixel for pixel. The minute flush returned 200 and logged zero pending entries and zero recovery failures. The signed-out admin gate and confidential OAuth metadata passed. The owner signed in and reported no broken drawings in `/admin/health`. Publishing after a real OAuth access-token expiry is still open.

Six legacy drawings exceeded 900 kB when expanded. `LegacyBlob` stores their commands as JSON tuples and checks exact reconstruction before publishing. Each of the six was verified against the real blob and index. The index still holds ordinary canvas-paint data. Using an older importer would skip these six and break 53 panels across 51 corpses.

For a manual Netlify upload without a Git push, build a clean revision on Linux x64 and run `pnpm --filter @ecc/components exec svelte-kit sync` before `pnpm build` if install hooks were skipped. In the staging copy only, use the workspace root as the Netlify base and point `publish`, `functions.directory`, and `build.edge_functions` at the corresponding paths under `apps/ecc`. With `--filter @ecc/app --no-build`, the root base lets the CLI find the SvelteKit output and trace pnpm dependencies. Check a draft for both `sveltekit-render` and the scheduled `flush`, the two edge rate limits, and a fresh server-rendered image before publishing.

The old Firestore content (sections, corpses, likes, hidden flags, audit log) goes into the club repo and the loom index **before** the cutover, in three stages, while the live site keeps running on Firestore. Firestore is only ever read. At the cutover the same script runs again and imports only what is new (stage 4).

| Stage | What                                                | Where it writes                                    |
| ----- | --------------------------------------------------- | -------------------------------------------------- |
| 1     | `export:firestore`: Firestore to one JSON file      | `~/ecc-firestore-export-<date>.json`, nothing else |
| 2     | Rehearsal: one or two corpses                       | the club repo and the index of `ecc-loom`          |
| 3     | Bulk import of everything                           | the same                                           |
| 4     | Cutover delta: the same command with a fresh export | the same                                           |

## Before you start

Once, from the `loom` worktree (the scripts run the built packages):

```bash
cd ~/code/fartinmartin/exquisite-corpse-loom
pnpm install && pnpm build
```

The import runs as the club account against the database `ecc-loom` uses. Put the values in your shell for this session (they are not written anywhere; `read -rs` keeps secrets out of the screen and the history):

```bash
export ECC_SERVICE_DID=did:plc:...                  # the club account's DID (same as ECC_SERVICE_DID on ecc-loom)
export ECC_SERVICE_PDS=https://...                  # its PDS (same as ECC_SERVICE_PDS on ecc-loom)
export ECC_SERVICE_HANDLE=exquisitecorpse.club      # its handle, or set ECC_SERVICE_IDENTIFIER
read -rs "ECC_SERVICE_PASSWORD?app password: "; export ECC_SERVICE_PASSWORD
read -rs "ECC_DATABASE_URL?database url: "; export ECC_DATABASE_URL   # the connection string of the database ecc-loom uses (its NETLIFY_DB_URL)
```

`ECC_OAUTH_SECRET` is not needed: the import acts as the club account and signs nobody in. `varlock` passes the environment through, so the same values work from `apps/ecc/.env.local` (git-ignored) if you prefer. A missing variable stops the script before anything happens, and names which one.

Every command below is a dry run unless it has `--write`, and `--write` is refused unless `--confirm-account` equals `ECC_SERVICE_DID`, so a stale shell cannot hit another account.

## Stage 1: export Firestore (read-only)

```bash
pnpm --filter @ecc/scripts export:firestore
```

This reads `sections`, `corpses` and `adminActions` through the Firestore credentials 1Password gives `varlock` (the same ones `integrity` uses), calls no write API, and writes `~/ecc-firestore-export-<date>.json` (mode 600, refused if the path is inside a git repo or already exists; `--out <path>` and `--force` change that). It reads the file back before it finishes.

Check the manifest and keep the file somewhere safe (it is the whole site):

```bash
head -c 400 ~/ecc-firestore-export-*.json
```

Write down the counts: expect about 250 sections, about 250 corpses and a few hundred admin actions (the June audit counted 246 sections). The file keeps drawings exactly as stored; thumbnails and `likedBy` (guest cookie ids) are left out on purpose.

```bash
ARCHIVE=~/ecc-firestore-export-2026-12-12.json   # the file you just wrote
```

## Stage 2: rehearse one or two items on `ecc-loom`

**2a. Look at everything first, with nothing touched** (no environment needed):

```bash
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --offline
```

Read the end of the output:

- `not imported`: items that cannot be migrated, each with its reason (a drawing that does not convert, a drawing over the 900 kB lexicon limit, a corpse with none of its sections). Nothing is dropped silently.
- `corpses written with a tombstone panel`: a corpse whose section is gone from Firestore or cannot be imported. It is written anyway, with that panel pointing at the missing section, so the site shows the panel as "this section is gone" and the corpse stays in the gallery (the plan's design for broken corpses). `--missing-sections skip` leaves such corpses out instead. A corpse with no section at all is always left out.
- `imported with an adjustment`: a title cut to 200 characters, a missing date (`2020-01-01` stands in), a blank drawing.

**2b. Pick the items.** Two corpses, one with likes and, if there is one, one that is hidden:

```bash
node -e 'const a=JSON.parse(require("fs").readFileSync(process.argv[1]));const c=a.corpses;console.log("liked: ",c.filter(x=>x.likes>0&&!x.hidden).slice(0,2).map(x=>x.id).join(","));console.log("hidden:",c.filter(x=>x.hidden).slice(0,1).map(x=>x.id).join(","))' $ARCHIVE
ONLY=<id>,<id>
```

A corpse id brings its three sections. A section id imports just that section.

**2c. Dry run against the index** (reads the database, writes nothing):

```bash
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --only $ONLY
```

It lists each item (`would create`), its size, and the PDS writes it would make.

**2d. Write them:**

```bash
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --only $ONLY --write --confirm-account "$ECC_SERVICE_DID"
```

It signs in as the club account, checks the session is `ECC_SERVICE_DID`'s before the first write, and puts each record under its Firestore id (section first, then the corpse pinned to the sections' CIDs). The audit log is not part of a rehearsal. A report is left in `~/ecc-import-report-<time>.json`.

**2e. Verify:**

```bash
pnpm --filter @ecc/scripts verify:import --archive $ARCHIVE --only $ONLY
```

Every line should say `ok`, then `VERIFIED`: the records are in the repo and the index with matching CIDs, the legacy likes and hidden flags match the archive, and each item round-trips (the drawing blob decodes to the converted drawing, the corpse's strongRefs resolve, the index row says what the record says).

**2f. Look at it in the admin UI**, https://ecc-loom.netlify.app/admin, signed in as the allowlisted account:

- Totals: corpses and sections went up by what you imported; `likes` includes the old counts; `hidden` includes a hidden item.
- Browse → corpses: search an id. The title, artist name (old name, or none), like count and hidden state match the live site. Open it: all three panels are drawn, and look like `https://exquisitecorpse.club/gallery/corpse/<id>`.
- Public: `https://ecc-loom.netlify.app/corpse/<id>` shows the same, with the old likes; `/gallery` lists it (unless hidden); `https://ecc-loom.netlify.app/gallery/corpse/<id>` redirects (301) to it. Thumbs and the share image render.
- Data check (`/admin/health`): no broken panels for the rehearsal items (unless you rehearsed a tombstone on purpose).
- OAuth refresh: after signing in on the rehearsal site, leave the session idle until its access token expires. Return in the same browser without signing in again, save a rehearsal drawing, and verify the section reached the artist's PDS. A successful sign-in or a drawing saved before expiry does not exercise refresh.
- Do not press "reset all likes" while rehearsing: it clears the old counts (a re-run restores them).

**2g. Prove a re-run changes nothing.** Run 2d again. Expect every line `unchanged` and `0 PDS writes`. If it says `updated` instead, the PDS computes different CIDs than the script (the summary says so); that is harmless (a put), but note it in the plan's Edges table.

**2h. Undo.** Preferred, from the terminal (dry run first; it deletes only these ids, keeps a section another imported corpse still uses, and refuses more than 20 ids):

```bash
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --undo --only $ONLY
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --undo --only $ONLY --write --confirm-account "$ECC_SERVICE_DID"
```

Or from `/admin`: browse, open the corpse, delete it, then each of its sections (a section's delete dialog lists the corpses it would leave with a gap). Either way the record leaves the club repo and the index row goes. A re-run imports them again (an admin delete of an imported item does not stick).

## Stage 3: bulk import

```bash
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --write --confirm-account "$ECC_SERVICE_DID"
pnpm --filter @ecc/scripts verify:import --archive $ARCHIVE --sample 25
```

**Expected counts** (the dry run prints them):

|              | written                                                                                                                                           |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| sections     | archive sections − `not imported` sections                                                                                                        |
| corpses      | archive corpses − `not imported` corpses − corpses it leaves out (the summary lists them)                                                         |
| audit        | every admin action in the archive (ids `legacy-<id>`, original times; the club account stands in as the admin, the old password admin had no DID) |
| legacy likes | the sum of `likes` over the imported sections and corpses                                                                                         |

Rehearsal items already there show as `unchanged` (or `updated` if you changed them), not as new.

**Pacing.** The PDS allows about 5000 write points an hour (a create is 3, a blob upload counts on top). The script counts a section as 4 and a corpse as 3 against a local ceiling of 4000 an hour (`--budget`, 0 to switch it off), writes in chunks of 25 with a 2 s pause (`--chunk`, `--pause-ms`), and prints one line per item, so `| tee` or `tail -f` is safe. About 250 sections and 250 corpses cost about 1750 points: one pass, a few minutes.

**If it stops** (exit code 2, with `RATE LIMITED` or `STOPPED at the write budget`): the PDS refused more writes, or the local ceiling was reached. Nothing is half written. Wait up to an hour, then run the printed command, which is the same command plus `--skip-existing`. `--wait` sleeps through the ceiling instead of stopping. `--limit N` stops after N PDS writes, for doing it in slices. Exit code 1 means an item failed (it is listed, the rest went on, and the corpses that needed it wait for the next run instead of getting a tombstone). Ctrl-C finishes the current item and stops cleanly.

**Finish with a plain run** (no `--skip-existing`), which also brings hidden flags and like counts in line:

```bash
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --write --confirm-account "$ECC_SERVICE_DID"
```

Expect everything `unchanged` and `0 PDS writes`. Then `verify:import` once more, and look at `/admin` (totals, data check, activity now shows the old log) and a handful of old URLs.

## Stage 4: the cutover delta

At the cutover, after setting the live site to `read-only` and before switching:

```bash
pnpm --filter @ecc/scripts export:firestore --out ~/ecc-firestore-export-cutover.json
ARCHIVE=~/ecc-firestore-export-cutover.json
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE
pnpm --filter @ecc/scripts migrate:loom --archive $ARCHIVE --write --confirm-account "$ECC_SERVICE_DID"
pnpm --filter @ecc/scripts verify:import --archive $ARCHIVE --sample 25
```

The dry run shows only what is new (`create`), changed (`update`) or has a new like count or hidden flag (`state-updated`); everything else is `unchanged` and costs no PDS write. For hidden flags and legacy like counts the archive wins: Firestore is still where moderation and likes happen until the switch. Likes made on the new site since the bulk import are like records and are not touched. Admin deletes done on the new site to imported items are undone by the re-run.

## Reference

| Flag                                 | Meaning                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------ |
| `--archive <file>`                   | required                                                                 |
| `--write --confirm-account <did>`    | write; without `--write` it is a dry run                                 |
| `--offline`                          | dry run without the database: analyses the archive only                  |
| `--only a,b`                         | these corpse or section ids (a corpse brings its sections; no audit log) |
| `--undo --only a,b`                  | delete what the import wrote for these ids                               |
| `--skip-existing`                    | skip anything already in the index (resume)                              |
| `--limit N`                          | stop after N PDS writes                                                  |
| `--chunk N`, `--pause-ms N`          | writes per chunk (25), pause between chunks (2000)                       |
| `--budget N`, `--wait`               | PDS write points per hour (4000, 0 = none); sleep instead of stopping    |
| `--missing-sections tombstone\|skip` | corpses with a section that cannot be imported (default `tombstone`)     |
| `--show N`, `--report <path>`        | dry-run lines per kind (10); where to write the JSON report              |

Exit codes: 0 done, 1 something failed, 2 stopped by a rate limit or the budget, 130 interrupted.

The script does not publish the lexicons (the app does at boot) and writes only the club account's repo and the loom index. It never touches Firestore.
