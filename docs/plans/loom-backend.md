# Plan: loom as the atproto backend

Hand this whole file to the executing agent. It runs in phases with owner gates; the agent stops and reports at the end of every phase. A second agent works in the loom repo; the two cooperate through files, not by editing each other's repos.

**Status (2026-12-10):** decisions confirmed with the owner; not started. Run [2027-adopt-design.md](2027-adopt-design.md) first; this plan builds on `2027` after that lands.

## Goal

Rebuild exquisite corpse club's data layer on [loom](/Users/Martin/code/loom), our own local-first atproto framework, atproto-native from the start:

- **The records are the truth.** Sections, corpses and likes are atproto records. Our loom database is an index of them that can be rebuilt from the repos.
- **Anonymous drawing stays; signing in is optional.** Guests draw into the club's repo with a typed artist name. Signed-in artists draw into their own repo. Liking requires signing in. Admin signs in with atproto and is checked against a DID allowlist.
- **ECC is loom's stress test.** Every atproto rough edge we hit (missing API, awkward pattern, workaround) is a finding for loom. Report it as a loom ask; don't quietly route around it in ECC.
- **Build without migration in mind.** The `loom` branch starts from empty data (fixtures, then a local PDS). Bringing the Firestore data over is a one-time script that runs when `loom` goes to the live branch.

Out of scope here (Phase 9 describes them): HappyView/Tap as the AppView, Jetstream, labels/reports, claiming old name-signed drawings.

## Decisions (confirmed 2026-12-10)

| # | Decision |
|---|---|
| D1 | New branch `loom`, cut from `2027` after the design adoption is committed. `firestore` and `2027` aren't modified by this plan until the Phase 8 merge, which the owner does. |
| D2 | Guests draw into the **club repo** (`artist` is a free-text field). Signed-in artists draw into **their own repo** through loom OAuth. Corpses are always written to the club repo, because the club assembles them. |
| D3 | **The PDS records are authoritative.** The loom DB is an index: write-through when our app writes, and rebuildable with `listRecords` over the club repo plus every DID that has signed in. Admin state (hidden, audit log) and the legacy like counts are app data that only exist in the index. |
| D4 | **Moderation is view-only.** Hide filters our index and site only and is reversible (hiding a section still hides the corpses it's in, in our view). Delete removes the item from the index and, if the record is in the club repo (a guest section or any corpse), deletes the record too. We never touch records in other people's repos. |
| D5 | Stay on **Netlify**. The loom store is **Netlify DB** (Postgres). The outbox is flushed by a scheduled function. Thumbs, OG images, site mode, rate limits and the image CDN keep working as they do now. |
| D6 | The full drawing JSON is in the index row and is published as a **JSON blob** that the section record references. No floats in records, and no record size problems. Thumbs and OG images are still rendered from the drawing at view time; there are no stored images. |
| D7 | Lexicons: `club.exquisitecorpse.section` (type, title, artist?, drawing blob, createdAt), `club.exquisitecorpse.corpse` (top/mid/bot `strongRef`s, title, createdAt) and `club.exquisitecorpse.like` (subject `strongRef`, createdAt). Written explicitly, generated from the Valibot schemas, committed, and published to the club repo. Requires a `_lexicon` DNS TXT record (owner). |
| D8 | **Liking requires signing in.** A like is a `club.exquisitecorpse.like` record in the liker's repo. Migrated items keep a frozen `legacyLikes` count in the index; the displayed count is `legacyLikes` plus the like records. Admin "reset likes" goes away or only resets `legacyLikes`; the agent proposes which in Phase 3. |
| D9 | URLs: `/@<handle>` is the artist page, `/@<handle>/<rkey>` is a section, and a guest section is `/@<clubhandle>/<rkey>`. `/c/<rkey>` is a corpse. `/gallery` stays as the wall. A DID works wherever a handle does (`/@did:plc:…`). The old `/gallery/corpse/<id>` and `/gallery/section/<id>` URLs redirect (301) once the migrated items exist under their Firestore ids as rkeys. |
| D10 | Admin signs in with atproto OAuth and is checked against a DID allowlist (`ECC_ADMIN_DIDS`), replacing `ECC_ADMIN_PASSWORD`. The audit log records the admin's DID. |
| D11 | ECC installs loom from **npm, as alpha releases** (`@loom-sdk/*@0.x-alpha`). Until the first alpha is out, local development links `../loom`; nothing deploys before then. |
| D12 | **No migration while building.** Phase 8 is a one-time import, run when `loom` goes to the live branch: site set to read-only, import, switch, verify, reopen. Firestore is never written to, so it stays the rollback path. |
| D13 | Index ingest is **write-through plus a `listRecords` rebuild**. Records created outside our site are ignored for now. Phase 9 documents HappyView as the future AppView. |

## How it fits together

- **Writes, guest:**
  - The draw mutation inserts the section row into the club repo and assembles a corpse row from two random visible siblings, also in the club repo.
  - The outbox publishes the drawing blob, then the section record, then the corpse record. The corpse holds strongRefs, which need the sections' CIDs (see L5).
- **Writes, signed in:**
  - The same flow, except the section goes into the artist's repo through their OAuth session.
  - One mutation therefore publishes into two repos (see L1).
- **Likes:** a signed-in user's like mutation writes a like row and record into their own repo. Unliking deletes it.
- **Reads:** come from the index only (gallery, random picks, corpse and section pages, artist pages). Hidden items are filtered out of every public query.
- **Rebuild:** `listRecords` over the club repo plus known DIDs, through loom's read-model `reconcile` (see L4).
- **Broken corpses:** a section can disappear from its owner's repo (deleted by the artist, or the account is gone). If it was edited, its CID no longer matches the corpse's strongRef. The corpse stays public and shows a **tombstone** in that third: a plain sheet in the site's own style that says the third was taken back by its artist, with the other two thirds intact. Thumbs and OG images render the tombstone too. The index marks the panel `missing` (or `changed`; the agent proposes whether a changed section shows its new version or a tombstone, and the default is a tombstone, because a strongRef pins a version). Admin lists these in the integrity check. The tombstone's look goes to the owner for design review, like the sign-in UI.
- **Thumbs and OG images:** rendered from the drawing(s). The cache key becomes the record CID (one CID for a section; the three panel CIDs for a corpse) instead of `thumbVersion`. The URLs stay under `/thumbs/...` and `/og/...`, but they take an at-uri form or are keyed by `collection/did/rkey`; the agent proposes which in Phase 4.

## Hard rules

- **Separate repos:**
  - The ECC agent never edits `/Users/Martin/code/loom`, and the loom agent never edits this repo. Reading across repos is fine.
  - Requests go through "Cooperating with loom".
- **Branches and worktrees:**
  - Work in the worktree `../exquisite-corpse-loom` on branch `loom`.
  - Never touch `firestore` or `2027`, the main checkout's working tree, the other worktrees, or any `archive/*` tag.
- **Accounts:**
  - Never write to production Firestore. Phase 8 only reads it.
  - Never publish to the real club account before Phase 8. Use Vivarium accounts (`pnpm run dev:pds` in loom), then a throwaway test account the owner provides.
- **Owner actions:** never deploy to production, change Netlify settings, create databases, accounts, npm packages or DNS records. Those are owner gates. List exactly what's needed and stop.
- **Git:**
  - Don't push unless the phase says so. No force-push or history rewrites.
  - No `Co-authored-by:` trailers.
  - Commit messages are lowercase, imperative and scoped (`loom:`, `lexicons:`, `app:`, `auth:`, `scripts:`, `docs:`).
- **Conventions:**
  - Valibot is the source of truth for shapes, in `@ecc/lexicons`.
  - Packages export namespaces.
  - Packages return `errore` values; convert them to `error(…)` at SvelteKit boundaries.
  - App imports use `#lib/…` with the extension.
  - Use Svelte 5 runes. Any `.svelte` edit goes through the Svelte MCP tools or the `svelte-code-writer` skill.
  - New packages never import `$app/*`, `@netlify/*` or native modules.
- **Writing:** never hard-wrap Markdown prose.
- **Edges and surprises:**
  - **When you hit an atproto or loom edge, log it**: add a row to "Edges hit" below and, if it blocks you, a loom ask. Don't build a private workaround unless the owner says to.
  - If reality differs from this plan, stop and report.

## Cooperating with loom

**Files:**
- On the ECC side, the "Loom asks" and "Edges hit" tables below are the source of truth.
- On the loom side, the loom agent:
  - records its decisions in `docs/internal/plans/exquisite-corpse.md` (a status line plus one section per ask);
  - adds one short `Now` item to `docs/internal/roadmap.md`. The roadmap is at about 3,990 of its 4,000-character limit, so it has to trim something to fit.
- Loom works on its `work` branch and runs `pnpm run check:pr` for each slice (plus `check:publish` when exports or manifests change). It opens PRs to `main` per its `AGENTS.md`.
- ECC consumes loom alpha releases from npm (D11), or the linked local checkout before the first release. Each report records the loom version or commit it ran against.

**Handoff prompt for the loom agent.** The owner starts it and pastes this, plus the asks table:

> You're working in `/Users/Martin/code/loom` under its `AGENTS.md`. Exquisite corpse club (`/Users/Martin/code/fartinmartin/exquisite-corpse`; read `docs/plans/loom-backend.md`) is rebuilding its backend on loom, and it's deliberately a stress test of loom's atproto DX. It's also the consumer several roadmap items wait on (06 PDS index, Labels/Reports, a real Postgres deployment, publish readiness). Read ECC's plan and `examples/apps/sk-06-cookbook` (the closest example).
>
> For each ask, decide one of:
> - already supported: document it, test it, and say where it lives;
> - will build: do it on `work` with unit and Vivarium tests;
> - won't do: say why, and what you recommend instead.
>
> Prefer fixing the DX in loom over recommending app-side workarounds. Record decisions in `docs/internal/plans/exquisite-corpse.md` and add one `Now` roadmap item within the 4,000-character limit. Don't edit the ECC repo.
>
> When an ask is done, report the commit SHA or alpha version, the API to use, and the test that proves it. L7 (npm alpha) is the owner's go-ahead. Prepare it (manifests, `check:publish`, provenance), and stop before anything that needs the npm org or a login.
>
> The uncommitted deletion of `docs/internal/plans/roadmap-autopilot.md` in the loom tree isn't yours; leave it.
>
> Movieclub is a second consumer with its own asks (`M#`); see "Second consumer: movieclub" below. Where both apps ask for the same thing, build one answer for both.

**Second consumer: movieclub.** Movieclub (`/Users/Martin/code/fartinmartin/movieclub`, plan in `docs/plans/loom-backend.md` on its `dev` branch) is moving onto loom too, and is also a test of loom's atproto DX. It exercises what ECC doesn't: relational data with permissions, private groups on member Spaces, and invites. How the two apps share the work:

- **IDs.** Movieclub refers to ECC's asks as `ECC-L1`, `ECC-L2`, …. Its own asks are `M1`, `M2`, … and its edges are `E1`, `E2`, …. Keep ECC's numbering as it is.
- **Read each other's tables.** Before filing a new ask, check movieclub's asks and edges tables. If movieclub already asked for it, don't file a duplicate: add a row here saying "second consumer of Mx", with ECC's repro. Asks that both apps need go first on loom. Movieclub already depends on L2 and L3 (it's also going to Netlify DB) and L7 (npm).
- **One loom agent at a time.** Loom has one `work` branch. Both apps' asks go to the same loom agent, routed by the owner. The loom agent keeps one roadmap `Now` item covering both consumers, and one decisions file per app (`docs/internal/plans/exquisite-corpse.md`, `docs/internal/plans/movieclub.md`).
- Neither app's agent edits the other app's repo.

**Loom asks:**

| # | Ask | Why | Blocks | Status / loom ref |
|---|---|---|---|---|
| L1 | **Publish into more than one repo, including a service repo.** One mutation, run by a guest (no DID) or by a signed-in user, must publish the section into the club repo (guest) or the user's repo, *and* the corpse into the club repo. The club's credential is held on the server. Today `target.repo === actor.did` is enforced (`packages/core/src/repo/facade.ts`, `resolver.ts`). | D2 | 3, 6 | open — Phase 3 uses two actor contexts in one app mutation; the outbox path still needs an answer |
| L2 | **Serverless Postgres + scheduled flush.** `createPostgresStore` on Netlify DB (a networked pool) with one pinned connection per transaction. A durable outbox flushed by a scheduled function, with no long-lived process. A recipe in loom's adapters guide. | D5 | 7 | open |
| L3 | **OAuth on serverless.** `atprotoOAuth` with `postgresOAuthStores` on Netlify functions. Client metadata for production, deploy previews (changing hostnames) and a local loopback client for development. Session cookies working with SvelteKit remote functions. | D2, D8, D10 | 5, 7 | open |
| L4 | **Rebuild the index from repos.** A read-model provider that pages `com.atproto.repo.listRecords` over a set of DIDs and collections into the index (backfill and `reconcile`). Write-through rows from the outbox and rebuilt rows must agree, without the `_loomIndex` "remote row" marker fighting the rows our app wrote. | D3, D13 | 6 | open |
| L5 | **Ordered publishes with CIDs.** A corpse record needs `strongRef`s (URI + CID) to section records that are published in the same mutation. That needs an outbox ordering and dependency rule, or a way to fill CIDs in at flush time. | D7 | 6 | open — the memory repo returns no CID, so the index derives one from the record JSON |
| L6 | **Blob-backed fields.** Publish a record whose field is a blob built from row data (the drawing JSON) when the outbox flushes, so the upload and the record land together and the blob isn't garbage-collected. Must work on Postgres without `blobs-fs`. | D6 | 6 | open |
| L7 | **npm alpha.** Publish `@loom-sdk/*` as `0.x-alpha`. The owner decides the npm org, provenance, LICENSE and `private` flag; the loom agent prepares everything else. | D11 | 7 | open — owner |
| L8 | **Query primitives ECC needs.** A random visible row (there's no sort index on Postgres), and a count of like rows per subject, plus `legacyLikes`, for display and "most liked" sorting. Loom-native answers are preferred over app-side scans. | gallery, likes | 3 | open — Phase 3 scans the index for random picks and like counts |
| L9 | **Handle ↔ DID resolution.** A cached resolver for `/@handle` routes, so handle changes don't break links. Exposed on the loom identity port if it isn't already. | D9 | 4 | open |
| L10 | **Bulk import with publish.** The Phase 8 one-time import: about 500 records written into the club repo with given rkeys, in chunks, idempotent, with index rows that match. | D12 | 8 | open |
| L11 | **Validate records with external refs and blobs.** `assertValidLexiconDoc`/`assertValidRecord` compile only the one document (`new Lexicons([doc])`), so a record lexicon that refs `com.atproto.repo.strongRef` (corpse thirds, like subjects) cannot be validated; a blob field validates only as a `BlobRef` (CID instance), not as record JSON. `recordLexicon` also can't express refs, blobs or `defs`. | D7 | 2, 6 | open |

**Edges hit** (the ECC agent appends a row every time; the loom agent reads this table):

| Date | Phase | Edge | Workaround used (if any) | Loom ask |
|---|---|---|---|---|
| 2026-12-10 | 3 | One loom handler writes one actor's repo, but a signed-in draw also needs the corpse in the club repo. | The `@ecc/loom` client calls two loom contexts (artist, then club) inside one app mutation; no foreign publish. | L1 |
| 2026-12-10 | 3 | The memory repo returns no CID on publish. | The index derives a CIDv1 (dag-cbor, sha-256) from the record JSON; a real PDS supplies the authoritative CID. | L5 |
| 2026-12-10 | 3 | No random-row or grouped-count primitive, so random siblings and like counts scan the index. | App-side scan over the small index; replace with the L8 primitive. | L8 |
| 2026-12-10 | 3 | Attaching the published lexicon still fails on strongRef/blob fields (L11), so publishes carry no `lexicon`. | Publish without it; the Phase 2 tests validate the lexicons and sample records. | L11 |
| 2026-12-10 | 2 | `assertValidRecord` says "Lexicon not found: lex:com.atproto.repo.strongRef" for corpse and like records; blob fields fail with "Record/drawing should be a blob ref" unless a `BlobRef` with a CID instance is passed. | The test validates the lexicon JSON with loom, then validates the sample records with `@atproto/lexicon` plus the canonical strongRef document and `jsonToIpld`. | L11 |

## Phases

Each phase ends with commit(s) on `loom`, the phase's checks passing, and a report (see "Report format"). Stop after each phase and wait for the owner to say "continue".

### Phase 0: owner inputs (no code)

The decisions are confirmed. Write a short checklist of what the owner needs to provide and when:
- **Now:** start the loom agent with the handoff prompt.
- **Before Phase 5:** a throwaway atproto test account. Vivarium covers local development.
- **Before Phase 7:**
  - Netlify DB for a deploy preview;
  - the npm org for L7;
  - the club account's handle and credentials (decide whether the club handle is `exquisitecorpse.club`);
  - `_lexicon` DNS TXT access for `exquisitecorpse.club`.
- **Before Phase 8:**
  - production Netlify DB;
  - the real club credentials;
  - admin DIDs for `ECC_ADMIN_DIDS`.

### Phase 1: worktree and baseline

```bash
git fetch origin
git log --oneline -1 2027          # must be "docs: 2027 carries the admin re-skin and header hover" or later
git worktree add -b loom ../exquisite-corpse-loom 2027
cd ../exquisite-corpse-loom && pnpm install && pnpm build && pnpm check
```

If the design adoption isn't on `2027`, stop.

Record the baseline `pnpm check`. Then write an inventory into "Resume here":
- every runtime use of `@ecc/firestore` (file, function, domain call);
- every type-only import;
- every route that will move under D9.

### Phase 2: lexicons

1. In `@ecc/lexicons`, write the Valibot schemas for the three record types (D7) and the index shapes the app uses (section, corpse with panels, like state, gallery page, audit action). These replace the types in `packages/firestore/src/types.ts` for the new code.
2. Rewrite `generate-json.ts` to emit valid lexicon JSON for `section`, `corpse` and `like`:
   - the drawing is a `blob` with accept `application/json`;
   - strongRefs use `com.atproto.repo.strongRef`;
   - no float fields.

   Commit the generated JSON (it used to be git-ignored). Delete the stale `corpseId`/`renderedBlob` schemas.
3. Validate the JSON with loom's lexicon validation (`recordLexicon`) in a unit test, using sample records built from fixture drawings.

Checks: `pnpm --filter @ecc/lexicons build`, the tests, and `pnpm lexicons:generate` producing no diff.

### Phase 3: `@ecc/loom` with the memory store

Needs L1 and L8 (an answer or a loom build). Use the linked `../loom` checkout until the alpha is out.

1. New package `packages/loom` (`@ecc/loom`), with the same environment split as `core`.
2. `model.ts`:
   - tables `sections`, `corpses`, `likes` and `auditActions`;
   - `publish` mappings per D2, D6 and D7;
   - index fields `did`, `rkey`, `uri`, `cid`, `hidden`, `hiddenBy`, `legacyLikes` (absent on new rows).
3. Functions, written as namespaces in this repo's style (`Sections`, `Corpses`, `Likes`, `Admin`, `Audit`, `Integrity`) on top of loom functions:
   - draw (guest or signed in) and corpse assembly;
   - gallery list (offset paging is fine at this size);
   - random corpse or sibling (L8);
   - like and unlike, plus like state;
   - hide and unhide with the cascade;
   - delete (club records only, per D4);
   - make corpse;
   - audit;
   - an integrity check that lists corpses with tombstoned panels.

   Errors are `errore` values. Decide what "reset likes" means under D8 and write it down.
4. Fixtures: loom memory adapters seeded with generated doodles (reuse the seeding idea from `packages/firestore/src/fixtures.ts`). Turned on with `ECC_FIXTURES=1`.
5. Vitest tests for:
   - a guest draw producing a club section and a corpse;
   - a signed-in draw producing a section in the user's repo and a corpse in the club repo;
   - hide cascade and unhide;
   - delete only touching club records;
   - like toggle (signed in only);
   - legacy plus record counts;
   - random picks;
   - paging;
   - a corpse whose section is missing or changed gets a tombstone panel and stays public.

Checks: `pnpm --filter @ecc/loom test`, `pnpm check`. Log edges.

### Phase 4: app on `@ecc/loom` (fixtures)

1. Replace every `@ecc/firestore` import in `packages/app` with `@ecc/loom` or `@ecc/lexicons`. The app stops depending on `@ecc/firestore`; the package stays in the repo for Phase 8.
2. `lib/server/loom.ts`: one backend per process, created lazily. Remote functions call it with `backend.call` / `backend.as`.
3. Routes per D9:
   - add `/@[handle]` (artist page), `/@[handle]/[rkey]` (section) and `/c/[rkey]` (corpse);
   - `/gallery` stays;
   - turn `/gallery/corpse/[id]` and `/gallery/section/[id]` into 301 redirects;
   - update every internal link, plus the view-transition names and the `drawn` page state the draw reveal uses;
   - handle resolution comes from L9.

   Svelte edits go through the Svelte tools. Keep the design as it is; this phase only moves things.
4. Thumbs and OG images: read drawings from the index and key the cache on CIDs (propose the URL form in the report). Leave the Blobs and CDN caching and the purge on hide as they are.
5. Netlify's `ignore` command: add `../loom` and `../core`, which it doesn't watch today.

Checks:
- `pnpm check` and `pnpm build`;
- a fixtures walkthrough of `/`, `/gallery`, `/draw` (save as a guest), `/c/<rkey>`, `/@<club>/<rkey>`, `/@<club>`, the old-URL redirects, and `/admin` (still on the password until Phase 5);
- thumbs and OG images render;
- a tombstone panel, forced with a fixture corpse whose section is missing, shows on the corpse page and in its thumb. Its look is flagged for owner design review.

### Phase 5: sign-in, likes, admin

Needs L3 for local OAuth and a throwaway account (or Vivarium).

1. Loom `atprotoOAuth`, with the memory OAuth store locally and Postgres later.
2. Minimal sign-in and sign-out UI in the site header, using the current brand primitives. **Flag it for the owner's design review in the report; don't polish it.** Place it where it doesn't compete with `draw`.
3. Draw as a signed-in artist: the section goes to their repo. Show "drawn by @handle" where the artist name shows today.
4. Liking requires signing in: the like button prompts sign-in for guests.
5. Admin: OAuth plus the `ECC_ADMIN_DIDS` allowlist. Remove the password login, `ECC_ADMIN_PASSWORD` and the HMAC cookie from `@ecc/core`'s `Admin`, or leave them for removal later (say which). The audit log records the DID.
6. Update `packages/app/.env.schema`, marking new variables for the owner to fill in. Don't invent 1Password references.

Checks: an end-to-end walkthrough on Vivarium (start `pnpm run dev:pds` in the loom repo and stop it afterwards):
- sign in;
- draw;
- like and unlike;
- a non-allowlisted DID gets refused by admin;
- an allowlisted one gets in.

### Phase 6: publishing and rebuild on Vivarium

Needs L1, L4, L5, L6.

1. Publish the lexicons to the Vivarium club account.
2. Guest draw: in the club repo, the drawing blob is fetchable, the section record validates and the corpse strongRefs resolve.
3. Signed-in draw: the section is in the user's repo and the corpse is in the club repo.
4. Likes: the record is in the liker's repo and disappears on unlike.
5. Hide doesn't touch any record. Delete removes only club records.
6. Rebuild: wipe the index and rebuild it from `listRecords` (club repo plus known DIDs). Compare against the index from before the wipe. Only app-only data (hidden, audit, legacyLikes) may differ, and the report says how that data survives a rebuild: it's kept in separate tables the rebuild doesn't touch.
7. Delete a section record directly in the artist's repo, then edit another one. Each corpse that uses them should show a tombstone in that third: on the corpse page, the section's artist page, the thumb and the OG image. Admin's integrity check should list both.

Checks: all of the above, the loom outbox has no dead letters, and `pnpm check`.

### Phase 7: deploy preview

Needs L2, L3, L7 (an alpha on npm), a preview Netlify DB, the test account as the club, and the owner's go-ahead to push.

1. Switch from the `../loom` link to the alpha packages.
2. Add a scheduled function that runs `flush()`, following the L2 recipe.
3. Push `loom` to `origin/loom` (only now) for a branch deploy. List the environment variables the owner needs to set in Netlify.
4. Set up OAuth client metadata for the preview hostname, following L3.

Checks:
- the preview walkthrough at desktop and phone widths: guest draw, sign in, signed-in draw, like, admin;
- records appear on the test accounts within one flush interval;
- site mode and rate limits still work;
- thumbs cache and purge.

### Phase 8: one-time migration and cutover (owner-led)

Needs L10. The agent writes the script and the runbook, and runs only the steps the owner explicitly hands over.

1. `packages/scripts/src/migrate-to-loom.ts`:
   - Read Firestore (`@ecc/firestore`, read-only). Save the raw export to a JSON archive outside git first.
   - Convert legacy drawings with `Drawing.toDrawingData`.
   - Write every section and corpse into the club repo, using Firestore ids as rkeys and `artist` set from the old name. Corpse strongRefs point at the migrated sections.
   - Carry over: `hidden`/`hiddenBy` → index; likes → `legacyLikes`; audit log → `auditActions`.
   - Idempotent, with `--dry-run`.
2. Rehearse against a staging Firestore copy and the test club account. Counts must match, integrity must be clean, every old `/gallery/...` URL must 301 correctly, and thumbs for 20 random items must match pixel-for-pixel against the Firestore build.
3. Runbook:
   - set production site mode to `read-only`;
   - run the import against production Firestore (read-only), production Netlify DB and the real club account;
   - verify;
   - the owner merges `loom` → `2027` → `firestore` (the agent prepares the PR descriptions);
   - deploy, verify, set site mode `open`.
4. Rollback: redeploy the pre-merge `firestore` commit. Firestore was never written to, so the only loss is what was drawn after cutover. The runbook says how to export that first (records stay in the repos either way).

### Phase 9: follow-ups (don't start; describe for the owner)

- **HappyView as the AppView.** Replace the self-built index with a HappyView instance (loom has a read-model client for it), so other clients' `club.exquisitecorpse.*` records are indexed with history. Default moderation for external records: hidden until reviewed. Note what loom still needs (the HappyView project generator and a pinned instance on loom's roadmap).
- **Jetstream** as a lighter live-only option; it needs a long-running consumer, not a Netlify function.
- **Reports and labels** (`com.atproto.moderation.createReport`, a labeler), using loom's Labels/Reports ports. ECC would be their first consumer.
- **Claiming old drawings.** Let an artist claim a name-signed legacy drawing: copy it to their repo and point the corpse at it (fresh.md "Artists").
- Composite sort indexes if the gallery outgrows offset paging.
- Retire `@ecc/firestore` and the Firestore project.

## Report format (every phase)

1. The phase and its outcome: done, or stopped (and why).
2. Commits (`git log --oneline <prev>..loom`).
3. Checks run, with pass/fail and verbatim errors.
4. Loom: the version or commit used, ask status changes, and **new rows in "Edges hit"**.
5. Owner inputs needed before the next phase (including design review items).
6. Anything surprising, skipped or different from the plan, stated plainly.
7. An updated "Resume here".

## Owner inputs (Phase 0)

- **Now:** start the loom agent in `/Users/Martin/code/loom` with the handoff prompt above, so it can answer L1–L10; ECC can work on Phase 2 (lexicons) while it does.
- **Before Phase 5:** a throwaway atproto test account for OAuth. Vivarium (`pnpm run dev:pds` in loom) covers local development until then.
- **Before Phase 7:** a Netlify DB for a deploy preview, the npm org for L7, the club account's handle and credentials (decide whether the club handle is `exquisitecorpse.club`), and `_lexicon` DNS TXT access for that domain; then the go-ahead to push `loom`.
- **Before Phase 8:** production Netlify DB, the real club credentials, and the admin DIDs for `ECC_ADMIN_DIDS`.

## Resume here

- [x] Phase 0: owner inputs listed above; waiting on the owner to start the loom agent.
- [x] Phase 1: worktree `../exquisite-corpse-loom` on `loom`, cut from `2027` at `1ab1b55`; baseline green.
- [x] Phase 2: three record lexicons and the index shapes; generated JSON committed; 10 unit tests pass.
- [x] Phase 3: `@ecc/loom` memory backend, index tables, draw/assembly, likes, moderation, audit, integrity, fixtures; 9 tests pass.
- [x] Phase 4: the whole app reads `@ecc/loom`. Done: `lib/server/loom.ts` + view adapters; gallery, corpse, section, artist, draw, doodles and admin remotes; `/c/[rkey]`, `/@[handle]/[rkey]`, `/@[handle]`; old URLs 301; links, view transitions and route-id sets; CID-keyed thumbs and OG (`/thumbs|/og/<collection>/<did>/<rkey>`) with purge on hide/delete; guest save end to end; admin (overview, browse, item panel, activity, data check, logout) on the index; tombstone on the corpse page (missing and changed thirds); fixtures walkthrough at 1280 and 390 with no console errors.
Phase 4's checks are done; three items carry into later phases: like records in listing counts and the admin DID (Phase 5), and handle resolution beyond the club (L9). The tombstone renders on the page, in thumbs and in OG cards; its look still needs the owner's review. Netlify's ignore command watches `../loom`, `../core` and `../lexicons`.
- [ ] Phase 5: sign-in, likes and admin OAuth. Blocked on L3; local work needs Vivarium.

**Phase 4, admin slice (2026-12-10):** `/admin` reads and writes the loom index; `@ecc/firestore` and `firebase-admin` are no longer app dependencies, and the old Firestore-id image routes are gone. Data check reports missing/changed panels and unused sections; hide/delete purge loom thumbs; `reset likes` clears legacy counts only. The audit log uses `did:web:exquisitecorpse.club` until OAuth lands in Phase 5.

**Phase 4, public slice (2026-12-10, `loom` at the Phase 4 commit):** the app's public reads and draws run on `@ecc/loom`; `lib/types.ts` keeps the component contracts while `lib/server/loom-views.ts` adapts the index. Loom records use `collection/did/rkey` image URLs versioned by CID. The club-only handle fallback stands in for L9. At this point admin was still Firestore; the admin slice moved it and removed the old image routes.

**Phase 3 (2026-12-10, `loom` at the Phase 3 commit):** `@ecc/loom` owns the index tables and the loom functions; `createClient` is the app-facing surface. A draw calls `saveSection` as the artist (or the club for a guest), then `assembleCorpse` as the club. `ECC_FIXTURES=1` seeds the index through `seedFixtures`, including one corpse with a missing middle for the tombstone path. **Reset likes (D8):** the action now clears only the frozen `legacyLikes` counts; like records are never deleted. The package `link:`s `../loom` until L7, so it needs a built sibling checkout; it is not wired into the app until Phase 4.

**Phase 2 (2026-12-10, `loom` at the Phase 2 commit):** `club.exquisitecorpse.section` uses `type`/`title`/optional `artist`/a `drawing` blob/`createdAt`; `club.exquisitecorpse.corpse` pins `top`/`mid`/`bot` to strongRefs; `club.exquisitecorpse.like` pins `subject`. Sections and corpses use `key: "any"` because Phase 8 writes Firestore ids as rkeys; likes use `key: "tid"`. No record field is numeric. Generated JSON is committed and `pnpm lexicons:generate` is deterministic. The tests need the built sibling loom checkout until L7.

**Phase 1 baseline (2026-12-10, `loom` at `b00322b`):** `pnpm install` ok; `pnpm build` ok (lexicons → firestore → core → app); `pnpm check` 0 errors and 0 warnings in every package.

**Runtime uses of `@ecc/firestore` in `packages/app`:**

- `src/lib/gallery.remote.ts` — `Corpses.list`, `Sections.list`.
- `src/lib/corpses.remote.ts` — `Corpses.get`, `Corpses.random`, `Corpses.randomId`, `Corpses.CorpseNotFoundError`.
- `src/lib/sections.remote.ts` — `Sections.detail`, `Sections.creatures`, `Sections.SectionNotFoundError`.
- `src/lib/likes.remote.ts` — `Likes.state`, `Likes.toggle`, `Likes.LikeTargetNotFoundError`.
- `src/lib/fresh/doodles.remote.ts` — `Sections.list` (three picks, one per third).
- `src/routes/draw/draw.remote.ts` — `Sections.randomByType`, `Sections.save`, `Sections.DrawingTooLargeError`.
- `src/routes/admin/admin.remote.ts` — `Audit.record`, `Admin.summaries`, `Admin.setHidden`, `Admin.previewSectionDelete`, `Admin.previewCorpseDelete`, `Admin.removeSection`, `Admin.removeCorpse`, `Admin.sectionDrawing`, `Corpses.createFromSection`, `Corpses.rebuildThumb`, `Likes.resetAll`.
- `src/routes/thumbs/[collection]/[id]/+server.ts` — `Thumbs.drawings`, `Thumbs.stored`, `Thumbs.ThumbNotFoundError`.
- `src/routes/og/[collection]/[id]/+server.ts` — `Thumbs.drawings`, `Thumbs.ThumbNotFoundError`.
- `packages/scripts` (Phase 8 tooling, not app runtime) — `Client`, `Integrity`, `Corpses`, `Drawing`, `LegacyDrawing`.

**Type-only imports (`import type … from "@ecc/firestore"`):**

- `src/lib/thumbs.ts` — `Collection`.
- `src/lib/fresh/creature-view.svelte` — `CorpseWithSections`.
- `src/lib/fresh/actions.svelte` — `LikeState`.
- `src/lib/fresh/creature-sheet.svelte` — `CorpseWithSections`, `SectionType`.
- `src/lib/fresh/section-player.svelte` — `Corpse`, `CorpseWithSections`, `SectionWithDrawing`.
- `src/lib/corpse/{types.ts,peek.svelte,folds.ts,fold.svelte,playback.ts}` — `SectionType`.
- `src/routes/gallery/+page.svelte` — `Corpse`, `Section`.
- `src/routes/gallery/corpse/[id]/+page.svelte` — `SectionType`.
- `src/routes/admin/browser.svelte` — `Collection`, `SectionType`.
- `src/routes/admin/item-panel.svelte` — `Collection`, `Corpse`, `Section`.
- `src/routes/admin/admin-items.ts` — `Collection`, `Corpse`, `Section`, `SectionType`.
- `src/routes/draw/{+page.svelte,draw.remote.ts}` — `SectionType`.

**Routes that move under D9:**

- `src/routes/gallery/corpse/[id]` → `/c/[rkey]`; `src/routes/gallery/section/[id]` → `/@[handle]/[rkey]`; new artist page `/@[handle]`; `/gallery` stays. The two old routes become 301s.
- Every internal link changes: `src/lib/fresh/creature-view.svelte` (`/gallery/corpse/…`, preload, `goto`), `src/lib/fresh/creature-sheet.svelte`, `src/lib/fresh/section-player.svelte`, `src/routes/gallery/+page.svelte`, `src/routes/gallery/section/[id]/+page.svelte`, `src/routes/draw/+page.svelte` (reveal `goto` and the "meet it" link).
- Route-id sets that must follow: `src/hooks.server.ts` (`PUBLIC_ROUTES`) and `src/routes/+layout.svelte` (`CREATURE_ROUTES`, the draw-reveal settle rule); `src/app.d.ts` (`drawn` state comment).
- Image routes keep their hosts but change their key: `src/routes/thumbs/[collection]/[id]` and `src/routes/og/[collection]/[id]` (decision on the CID/at-uri form is Phase 4).
