# Plan: loom as the atproto backend

Hand this whole file to the executing agent. It runs in phases with owner gates; the agent stops and reports at the end of every phase. A second agent works in the loom repo; the two cooperate through files, not by editing each other's repos.

**Status (2026-12-12):** Phases 0–4 are done and reviewed; Phase 5 (sign-in, likes, admin OAuth) is built and verified on Vivarium, awaiting review; Phase 6 (publishing and rebuild on Vivarium) is built and verified, awaiting review. The app runs on `@ecc/loom` over loom's memory backend with `ECC_FIXTURES=1`, and refuses to start without it until a persistent backend exists (Phase 7). Loom answered L1–L11 on its `work` branch (decisions in loom's `docs/internal/plans/exquisite-corpse.md`); the answers are folded into the table below, and `@ecc/loom` already uses the new APIs. Nothing deploys yet (no persistent backend); the install blocker is gone: `@loom-sdk/*@0.1.0-alpha.0` is on npm (L7, 2026-12-12). `@ecc/loom` now depends on `0.1.0-alpha.2` (`@loom-sdk/atproto/testing` replaces the copied Vivarium harness), `0.1.0-alpha.1` answered L14 (app-owned roll is the intended shape) and L15 (`appPasswordSession`, adopted). No ask is open.

## Goal

Rebuild exquisite corpse club's data layer on [loom](/Users/Martin/code/loom), our own local-first atproto framework, atproto-native from the start:

- **The records are the truth.** Sections, corpses and likes are atproto records. Our loom database is an index of them that can be rebuilt from the repos.
- **Anonymous drawing stays; signing in is optional.** Guests draw into the app's repo with a typed artist name. Signed-in artists draw into their own repo. Liking requires signing in. Admin signs in with atproto and is checked against a DID allowlist.
- **ECC is loom's stress test.** Every atproto rough edge we hit (missing API, awkward pattern, workaround) is a finding for loom. Report it as a loom ask; don't quietly route around it in ECC.
- **Build without migration in mind.** The `loom` branch starts from empty data (fixtures, then a local PDS). Bringing the Firestore data over is a one-time script that runs when `loom` goes to the live branch.

Out of scope here (Phase 9 describes them): HappyView/Tap as the AppView, Jetstream, labels/reports, claiming old name-signed drawings.

## Decisions (confirmed 2026-12-10)

| #   | Decision                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | New branch `loom`, cut from `2027` after the design adoption is committed. `firestore` and `2027` aren't modified by this plan until the Phase 8 merge, which the owner does.                                                                                                                                                                                                            |
| D2  | Guests draw into the **app repo** (`artist` is a free-text field). Signed-in artists draw into **their own repo** through loom OAuth. Corpses are always written to the app repo, because the app assembles them.                                                                                                                                                                        |
| D3  | **The PDS records are authoritative.** The loom DB is an index: write-through when our app writes, and rebuildable with `listRecords` over the app repo plus every DID that has signed in. Admin state (hidden, audit log) and the legacy like counts are app data that only exist in the index.                                                                                         |
| D4  | **Moderation is view-only.** Hide filters our index and site only and is reversible (hiding a section still hides the corpses it's in, in our view). Delete removes the item from the index and, if the record is in the app repo (a guest section or any corpse), deletes the record too. We never touch records in other people's repos.                                               |
| D5  | Stay on **Netlify**. The loom store is **Netlify DB** (Postgres). The outbox is flushed by a scheduled function. Thumbs, OG images, site mode, rate limits and the image CDN keep working as they do now.                                                                                                                                                                                |
| D6  | The full drawing JSON is in the index row and is published as a **JSON blob** that the section record references. No floats in records, and no record size problems. Thumbs and OG images are still rendered from the drawing at view time; there are no stored images.                                                                                                                  |
| D7  | Lexicons: `club.exquisitecorpse.section` (type, title, artist?, drawing blob, createdAt), `club.exquisitecorpse.corpse` (top/mid/bot `strongRef`s, title, createdAt) and `club.exquisitecorpse.like` (subject `strongRef`, createdAt). Written explicitly, generated from the Valibot schemas, committed, and published to the app repo. Requires a `_lexicon` DNS TXT record (owner).   |
| D8  | **Liking requires signing in.** A like is a `club.exquisitecorpse.like` record in the liker's repo. Migrated items keep a frozen `legacyLikes` count in the index; the displayed count is `legacyLikes` plus the like records. Admin "reset likes" goes away or only resets `legacyLikes`; the agent proposes which in Phase 3.                                                          |
| D9  | URLs: `/@<handle>` is the artist page, `/@<handle>/<rkey>` is a section, and a guest section is `/@<apphandle>/<rkey>`. `/corpse/<rkey>` is a corpse. `/gallery` stays as the wall. A DID works wherever a handle does (`/@did:plc:…`). The old `/gallery/corpse/<id>` and `/gallery/section/<id>` URLs redirect (301) once the migrated items exist under their Firestore ids as rkeys. |
| D10 | Admin signs in with atproto OAuth and is checked against a DID allowlist (`ECC_ADMIN_DIDS`), replacing `ECC_ADMIN_PASSWORD`. The audit log records the admin's DID.                                                                                                                                                                                                                      |
| D11 | ECC installs loom from **npm, as alpha releases** (`@loom-sdk/*@0.x-alpha`). Until the first alpha is out, local development links `../loom`; nothing deploys before then.                                                                                                                                                                                                               |
| D12 | **No migration while building.** Phase 8 is a one-time import, run when `loom` goes to the live branch: site set to read-only, import, switch, verify, reopen. Firestore is never written to, so it stays the rollback path.                                                                                                                                                             |
| D13 | Index ingest is **write-through plus a `listRecords` rebuild**. Records created outside our site are ignored for now. Phase 9 documents HappyView as the future AppView.                                                                                                                                                                                                                 |

## How it fits together

- **Writes, guest:**
  - The draw mutation inserts the section row into the app repo and assembles a corpse row from two random visible siblings, also in the app repo.
  - The outbox publishes the drawing blob, then the section record, then the corpse record. The corpse holds strongRefs, which need the sections' CIDs (see L5).
- **Writes, signed in:**
  - The same flow, except the section goes into the artist's repo through their OAuth session.
  - One mutation therefore publishes into two repos (see L1).
- **Likes:** a signed-in user's like mutation writes a like row and record into their own repo. Unliking deletes it.
- **Reads:** come from the index only (gallery, random picks, corpse and section pages, artist pages). Hidden items are filtered out of every public query.
- **Rebuild:** `listRecords` over the app repo plus known DIDs, through loom's read-model `reconcile` (see L4).
- **Broken corpses:** a section can disappear from its owner's repo (deleted by the artist, or the account is gone). If it was edited, its CID no longer matches the corpse's strongRef. The corpse stays public and shows a **tombstone** in that section: a plain sheet in the site's own style that says the section was taken back by its artist, with the other two sections intact. Thumbs and OG images render the tombstone too. The index marks the panel `missing` (or `changed`; the agent proposes whether a changed section shows its new version or a tombstone, and the default is a tombstone, because a strongRef pins a version). Admin lists these in the integrity check. The tombstone's look goes to the owner for design review, like the sign-in UI.
- **Thumbs and OG images:** rendered from the drawing(s). The cache key is the record CID for a section. A corpse's record never changes when a section is hidden or deleted, so its key is the corpse CID plus a hash of what the public sees in each section (the section's CID, or nothing), which `@ecc/loom` computes as `panelKey`. A render is only stored under the current key (anyone can type a `?v=`), and hide and delete purge the corpses a section is in as well as the section. The URLs stay under `/thumbs/...` and `/og/...`, but they take an at-uri form or are keyed by `collection/did/rkey`; the agent proposes which in Phase 4.

## Hard rules

- **Separate repos:**
  - The ECC agent never edits `/Users/Martin/code/loom`, and the loom agent never edits this repo. Reading across repos is fine.
  - Requests go through "Cooperating with loom".
- **Branches and worktrees:**
  - Work in the worktree `../exquisite-corpse-loom` on branch `loom`.
  - Never touch `firestore` or `2027`, the main checkout's working tree, the other worktrees, or any `archive/*` tag.
- **Accounts:**
  - Never write to production Firestore. Phase 8 only reads it.
  - Never publish to the real app account before Phase 8. Use Vivarium accounts (`pnpm run dev:pds` in loom), then a throwaway test account the owner provides.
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
>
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

| #   | Ask                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Why            | Blocks         | Status / loom ref                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | **Publish into more than one repo, including a service repo.** One mutation, run by a guest (no DID) or by a signed-in user, must publish the section into the app repo (guest) or the user's repo, _and_ the corpse into the app repo. The app's credential is held on the server. Today `target.repo === actor.did` is enforced (`packages/core/src/repo/facade.ts`, `resolver.ts`).                                                                                          | D2             | 3, 6           | **answered, in use.** Already supported by design: `backend.as({ did })` is the entry for a fixed actor and a handler still cannot publish into another DID's repo. ECC keeps the two-context draw (section as the artist, corpse as the app). `serviceRepoResolver` routes the app DID to the credential the server holds; `backend.ts` uses it. A cross-repo write is not atomic, so an orphan section is the honest failure. Needs a service-account bearer token in the Netlify environment (owner, Phase 7).                                                   |
| L2  | **Serverless Postgres + scheduled flush.** `createPostgresStore` on Netlify DB (a networked pool) with one pinned connection per transaction. A durable outbox flushed by a scheduled function, with no long-lived process. A recipe in loom's adapters guide.                                                                                                                                                                                                                  | D5             | 7              | **answered, not wired.** `createPoolDatabase(pool)` pins one connection per transaction; `postgresAdapters` plus a scheduled function that calls `backend.flush()` is the recipe. Phase 7 uses it.                                                                                                                                                                                                                                                                                                                                                                  |
| L3  | **OAuth on serverless.** `atprotoOAuth` with `postgresOAuthStores` on Netlify functions. Client metadata for production, deploy previews (changing hostnames) and a local loopback client for development. Session cookies working with SvelteKit remote functions.                                                                                                                                                                                                             | D2, D8, D10    | 5, 7           | **answered, in use (Phase 5).** Loopback client locally, exact metadata URLs for production, a stable branch alias for OAuth previews (a per-PR hostname is a new client identity). `actorFromCookies(backend, event.cookies)` reads the session cookie in a remote function. The grant asks for `repo:club.exquisitecorpse.section`, `repo:club.exquisitecorpse.like` and `blob:application/json` (see Edges hit). Sign-in, signed-in draw, like and unlike and admin are proven against Vivarium; production metadata URLs and `postgresOAuthStores` are Phase 7. |
| L4  | **Rebuild the index from repos.** A read-model provider that pages `com.atproto.repo.listRecords` over a set of DIDs and collections into the index (backfill and `reconcile`). Write-through rows from the outbox and rebuilt rows must agree, without the `_loomIndex` "remote row" marker fighting the rows our app wrote.                                                                                                                                                   | D3, D13        | 6              | **answered, not wired.** `repoIndex` is a read model over `listRecords`, used with `backend.materialize`/`reconcile`; keep app-only columns (hidden, hiddenBy, legacyLikes, audit) outside the projected tables, and note a DID missing from `sources` looks like a deletion. Phase 6. Materialize re-walks and skips undecodable records.                                                                                                                                                                                                                          |
| L5  | **Ordered publishes with CIDs.** A corpse record needs `strongRef`s (URI + CID) to section records that are published in the same mutation. That needs an outbox ordering and dependency rule, or a way to fill CIDs in at flush time.                                                                                                                                                                                                                                          | D7             | 6              | **answered, in use.** No outbox dependency graph: publish the section, take `{ uri, cid }`, then publish the corpse directly. The memory repo gets the PDS's CIDs from `createMemoryRepo(did, { cid: cidForRecord, blobCid: cidForBlob })`; a missing CID now throws instead of being derived.                                                                                                                                                                                                                                                                      |
| L6  | **Blob-backed fields.** Publish a record whose field is a blob built from row data (the drawing JSON) when the outbox flushes, so the upload and the record land together and the blob isn't garbage-collected. Must work on Postgres without `blobs-fs`.                                                                                                                                                                                                                       | D6             | 6              | **answered, in use.** Not an outbox feature: `uploadBlob` and `publish` in the same handler, which `saveSection` already does.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| L7  | **npm alpha.** Publish `@loom-sdk/*` as `0.x-alpha`. The owner decides the npm org, provenance, LICENSE and `private` flag; the loom agent prepares everything else.                                                                                                                                                                                                                                                                                                            | D11            | 7              | **prepared by loom, owner gate.** Manifests, `check:publish` and the runbook are ready; the npm org, `private` flag, version and provenance mode are the owner's.                                                                                                                                                                                                                                                                                                                                                                                                   |
| L8  | **Query primitives ECC needs.** A random visible row (there's no sort index on Postgres), and a count of like rows per subject, plus `legacyLikes`, for display and "most liked" sorting. Loom-native answers are preferred over app-side scans.                                                                                                                                                                                                                                | gallery, likes | 3              | **answered, in use.** `count()`, `random()` and `countBy(field)` on a query. `summaries` counts with them, likes are totalled with `countBy("subjectUri")`, and random corpses use `random()`. They scan the filtered rows, so they are not constant-cost; random with an exclusion (siblings, "another") still collects and filters, since `random()` cannot skip a row.                                                                                                                                                                                           |
| L9  | **Handle ↔ DID resolution.** A cached resolver for `/@handle` routes, so handle changes don't break links. Exposed on the loom identity port if it isn't already.                                                                                                                                                                                                                                                                                                               | D9             | 4              | **answered, not wired.** `atprotoIdentity({ cache })` caches handle and DID lookups, falls back to a stale answer on a transport failure and has `resolveHandleOf(did)` (now verified). `/@handle` still maps the app handle only; wiring it is Phase 5 (artist pages need real handles).                                                                                                                                                                                                                                                                           |
| L10 | **Bulk import with publish.** The Phase 8 one-time import: about 500 records written into the app repo with given rkeys, in chunks, idempotent, with index rows that match.                                                                                                                                                                                                                                                                                                     | D12            | 8              | **answered, Phase 8.** `publish` with a fixed `rkey` is a put, so a re-run is idempotent; `applyWrites` `create` is not idempotent. `ctx.db.<table>.insert` now throws `ConflictError` on an existing id, so the import writes the index with put/update, not insert.                                                                                                                                                                                                                                                                                               |
| L11 | **Validate records with external refs and blobs.** `assertValidLexiconDoc`/`assertValidRecord` compile only the one document (`new Lexicons([doc])`), so a record lexicon that refs `com.atproto.repo.strongRef` (corpse sections, like subjects) cannot be validated; a blob field validates only as a `BlobRef` (CID instance), not as record JSON. `recordLexicon` also can't express refs, blobs or `defs`.                                                                 | D7             | 2, 6           | **answered, in use.** `assertValidRecord(..., { lexicons: [strongRefLexicon] })` validates corpse and like records, and a JSON blob ref validates as returned. `@ecc/loom` checks every record before publishing; the lexicons test uses the same call. A publish target's own `lexicon` field takes one document, so the PDS adapter cannot validate a strongRef record (see Edges hit).                                                                                                                                                                           |
| L12 | **`oauthRepoResolver` keeps a repo handle built from a signed-out grant.** After `signOut` and a new sign-in by the same DID, the resolver (default `ttlMs` 5 minutes) reuses the old session's DPoP key, so the PDS answers `401 DPoP proof key does not match token binding` on `uploadBlob`. Ask: drop the cached handle for a DID when `callback` or `signOut` runs (or key the cache on the grant).                                                                        | D8             | 5              | **fixed (loom `8ed9186a`), in use.** `GuardedClient.onGrantChange` evicts the DID's cached repo; `personalRepos` no longer passes `ttlMs: 0`. The regression test (`packages/loom/tests/oauth.test.ts`, "signing out and back in draws with the new grant") passes on the default TTL against the rebuilt dist.                                                                                                                                                                                                                                                     |
| L13 | **Handles don't resolve on Vivarium.** `oauth.authorize(handle)` and `atprotoIdentity.resolveHandleOf(did)` both need the handle to verify (DNS or `/.well-known/atproto-did`), and a `*.vivarium.test` handle has neither from outside the box. Ask: let Vivarium's DNS/well-known answer be reachable by the identity adapter (a resolver option, or a documented `fetch` rewrite for handle verification), so `@handle` bylines and handle sign-in can be exercised locally. | D9             | 5 (local only) | **answered, in use.** No new loom API: a rewriting `fetch` (DoH as "no record", well-known from the box's `resolveHandle`, plc.directory to the box) is `vivariumTransport` in `@ecc/loom`, passed to both `atprotoOAuth` and `atprotoIdentity`. `/login` takes a handle locally and bylines show `@handle`. A real handle is still unverified until the throwaway account.                                                                                                                                                                                         |
| L14 | **List the DIDs that have signed in.** A rebuild reads the app repo plus every artist repo, but `SessionTable` and the OAuth stores cannot enumerate accounts, so ECC keeps its own `artists` table (written on a signed-in draw or like). Ask: an `accounts()`/`dids()` listing on the session or grant store (memory, SQLite and Postgres), or say that an app-owned roll is the intended shape.                                                                              | D3, D13        | 6              | **answered, adopted (loom `0.1.0-alpha.1`).** No account listing: an app-owned roll is the intended shape. ECC keeps the `artists` table; a total index loss forgets it, so `ECC_REBUILD_DIDS` or `rebuildIndex({ extraDids })` re-seeds it.                                                                                                                                                                                                                                                                                                                        |
| L15 | **A refreshing credential for a service repo.** `pdsRepo({ token })` takes a token function, but the app account (an app password) needs a session that renews itself. Ask: a documented `appPasswordSession`/`createSession` helper with refresh, or confirm the app-side one is the intended shape.                                                                                                                                                                           | D2             | 6, 7           | **answered, in use (loom `0.1.0-alpha.1`).** `appPasswordSession({ service, identifier, password, fetch?, now?, renewBeforeMs? })` from `@loom-sdk/app` replaces the local `appCredential` (deleted). It renews 60s early from the JWT `exp`, tries `refreshSession` then signs in again, shares concurrent calls, and throws a tagged `RepoRequestError` (`kind` xrpc/transport/response, with `status`/`error`). `pds.test.ts` covers the rejected-sign-in mapping.                                                                                               |

**Edges hit** (the ECC agent appends a row every time; the loom agent reads this table):

| Date       | Phase | Edge                                                                                                                                                                                                                                                              | Workaround used (if any)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Loom ask |
| ---------- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 2026-12-10 | 3     | One loom handler writes one actor's repo, but a signed-in draw also needs the corpse in the app repo.                                                                                                                                                             | The `@ecc/loom` client calls two loom contexts (artist, then club) inside one app mutation; no foreign publish.                                                                                                                                                                                                                                                                                                                                                                           | L1       |
| 2026-12-10 | 3     | The memory repo returns no CID on publish.                                                                                                                                                                                                                        | Resolved 2026-12-11: `createMemoryRepo(did, { cid: cidForRecord, blobCid: cidForBlob })` returns a PDS's CIDs; the index derivation is gone.                                                                                                                                                                                                                                                                                                                                              | L5       |
| 2026-12-10 | 3     | No random-row or grouped-count primitive, so random siblings and like counts scan the index.                                                                                                                                                                      | Resolved 2026-12-11 for counts, likes and random corpses (`count`/`random`/`countBy`). Random with an exclusion still collects and filters.                                                                                                                                                                                                                                                                                                                                               | L8       |
| 2026-12-10 | 3     | Attaching the published lexicon still fails on strongRef/blob fields (L11), so publishes carry no `lexicon`.                                                                                                                                                      | `assertValidRecord(..., { lexicons: [strongRefLexicon] })` now validates them, and `@ecc/loom` calls it before each publish. A publish target's own `lexicon` takes one document, so a PDS write cannot do this check itself.                                                                                                                                                                                                                                                             | L11      |
| 2026-12-10 | 2     | `assertValidRecord` says "Lexicon not found: lex:com.atproto.repo.strongRef" for corpse and like records; blob fields fail with "Record/drawing should be a blob ref" unless a `BlobRef` with a CID instance is passed.                                           | The test validates the lexicon JSON with loom, then validates the sample records with `@atproto/lexicon` plus the canonical strongRef document and `jsonToIpld`.                                                                                                                                                                                                                                                                                                                          | L11      |
| 2026-12-11 | 4     | `ctx.db.<table>.insert` throws `ConflictError` on an existing id, so random or reused ids fail.                                                                                                                                                                   | Record keys are `nextTid()`, never random; seeding uses `store.put`. The Phase 8 import needs put/update, not insert (L10).                                                                                                                                                                                                                                                                                                                                                               | L10      |
| 2026-12-11 | 4     | `random()` cannot exclude a row, so "another corpse" and sibling picks still collect the visible rows and filter.                                                                                                                                                 | Collect and filter (small index).                                                                                                                                                                                                                                                                                                                                                                                                                                                         | L8       |
| 2026-12-11 | 4     | A publish target's `lexicon` field validates against one document with no way to pass `lexicons`, so a strongRef record cannot carry it to a PDS adapter.                                                                                                         | Validate in the handler with `assertValidRecord` first; the adapter is not asked to.                                                                                                                                                                                                                                                                                                                                                                                                      | L11      |
| 2026-12-11 | 4     | No loom answer to the cached-image problem: a record's CID does not change when a record it points at is deleted, so an app keying images on the record CID serves stale renders.                                                                                 | `panelKey`, see "How it fits together".                                                                                                                                                                                                                                                                                                                                                                                                                                                   | none     |
| 2026-12-11 | 4     | The `development` export condition makes vitest and `vite dev` load loom's `src`, while `tsc` and `vite build` load `dist`; edits in loom's tree show up in one and not the other.                                                                                | Rebuild loom's dist before running ECC's build; expect the dev server to reload as loom files change.                                                                                                                                                                                                                                                                                                                                                                                     | none     |
| 2026-12-11 | 5     | `authorize` and `resolveHandleOf` can't verify a Vivarium handle (no DNS or well-known from outside the box), so a bare handle fails to sign in and a DID never maps back to its handle.                                                                          | Resolved 2026-12-11: `vivariumTransport` (DoH, well-known and plc.directory answered from the box) goes to `atprotoOAuth` and `atprotoIdentity`; handles sign in and bylines show `@handle` locally. Dev-only.                                                                                                                                                                                                                                                                            | L13      |
| 2026-12-11 | 5     | `oauthRepoResolver` caches a repo handle per DID for 5 minutes, so a sign-out then a sign-in by the same DID signs blob uploads with the revoked grant's DPoP key (401) (I also saw `/admin` refuse the account right after, which I did not isolate).            | Phase 5: `personalRepos` passed `ttlMs: 0`. Resolved 2026-12-11 by loom `8ed9186a`; the option is gone. I could not reproduce the `/admin` refusal (see the Phase 6 report).                                                                                                                                                                                                                                                                                                              | L12      |
| 2026-12-11 | 5     | L3 listed only `repo:` scopes, but a granular-scope grant also needs `blob:` to upload the drawing blob. The PDS granted `blob:application/json` alongside the two `repo:` scopes.                                                                                | Requested and required `blob:application/json` too (`OAUTH_SCOPE` in `@ecc/loom`). Not proven necessary: Vivarium may not enforce it.                                                                                                                                                                                                                                                                                                                                                     | none     |
| 2026-12-11 | 5     | `atprotoOAuth({ fetch })` is authoritative, so rewriting `https://plc.directory` to Vivarium (needed for DID resolution inside the OAuth client) replaces loom's SSRF-safe fetch. `development: true` is also required for the loopback client and the local PDS. | `ECC_PLC_URL` sets a rewriting fetch; it is dev-only and unset in production.                                                                                                                                                                                                                                                                                                                                                                                                             | none     |
| 2026-12-11 | 5     | `oauth.signOut(sessionId)` exists and revokes the grant and every session for the account (better than clearing the cookie, which the plan said).                                                                                                                 | the `logout` remote form calls it, then deletes the cookie.                                                                                                                                                                                                                                                                                                                                                                                                                               | none     |
| 2026-12-11 | 6     | `repoIndex` projects into rows it owns (`_loomIndex`) and wants app-only columns in separate tables, but ECC keeps `hidden`, `hiddenBy` and `legacyLikes` on the same rows as the record columns.                                                                 | The rebuild is `rebuildIndex` in `@ecc/loom`: it pages `listRecords` itself, ingests through mutations that update in place (keeping app-only columns) and prunes rows whose record is gone, only for a repo whose walk finished. It does not get `reconcile`'s empty/disjoint guards. Superseded 2026-12-12: the app-only columns moved to their own `itemState` table and the rebuild stays hand-rolled (see Resume here).                                                              | L4       |
| 2026-12-11 | 6     | The OAuth stores cannot list the DIDs that have signed in, so a rebuild cannot know which artist repos to read.                                                                                                                                                   | An `artists` table written on a signed-in draw or like; `extraDids` re-seeds it after a total loss.                                                                                                                                                                                                                                                                                                                                                                                       | L14      |
| 2026-12-11 | 6     | A service repo needs a credential that renews itself; `pdsRepo({ token })` takes only a function.                                                                                                                                                                 | `appCredential`, since replaced by loom's `appPasswordSession` (`0.1.0-alpha.1`).                                                                                                                                                                                                                                                                                                                                                                                                         | L15      |
| 2026-12-11 | 6     | `pdsRepo(...).list` returns a blob as the decoded data model (`ref` is a CID object), while `getRecord` over HTTP gives `{ $link }`.                                                                                                                              | `blobLink` accepts both.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | none     |
| 2026-12-11 | 6     | A raw `repo` publish target (not `ctx.atproto.publish`) requires an `actor`, so `publishLexicons` passes the app's.                                                                                                                                               | Pass `actor`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | none     |
| 2026-12-11 | 6     | Vivarium's `createSession` accepts any password, so the `appCredential` flow cannot be tested against a wrong password locally.                                                                                                                                   | None; the real account is the owner's gate.                                                                                                                                                                                                                                                                                                                                                                                                                                               | none     |
| 2026-12-11 | 5     | Cookie names default to `loom_*`, so two apps on one host share a session cookie (ports do not isolate cookies); ECC and movieclub on 127.0.0.1 overwrote each other's session.                                                                                   | The app sets its own names: `ECC_SESSION_COOKIE = ecc_session`, `ECC_OAUTH_BINDING_COOKIE = ecc_oauth_binding` in `@ecc/loom`, passed to every loom cookie call. Candidate loom doc item: say that apps sharing a host must set `name`.                                                                                                                                                                                                                                                   | none     |
| 2026-12-12 | 6     | The Vivarium test harness (account creation, the sign-in and consent form walk, the plc.directory reroute) was copied into `packages/loom/tests/support/vivarium.ts`.                                                                                             | Resolved: loom `0.1.0-alpha.2` ships `@loom-sdk/atproto/testing` (M16); the support file now calls `attachVivarium`, `createAccount` and `approve` (tests assert `consent.scopes`), and keeps only the handle verification answers (DoH "no record", `.well-known/atproto-did`, ECC-L13, not shipped) as a thin wrapper around the shipped `box.fetch`. `vivariumTransport` stays in `@ecc/loom`'s `src` because the app uses it at runtime and the testing entry is for test files only. | none     |

## Phases

Each phase ends with commit(s) on `loom`, the phase's checks passing, and a report (see "Report format"). Stop after each phase and wait for the owner to say "continue".

### Phase 0: owner inputs (no code)

The decisions are confirmed. Write a short checklist of what the owner needs to provide and when:

- **Now:** start the loom agent with the handoff prompt.
- **Before Phase 5:** a throwaway atproto test account. Vivarium covers local development.
- **Before Phase 7:**
  - Netlify DB for a deploy preview;
  - the npm org for L7;
  - the app account's handle and credentials (decide whether the app handle is `exquisitecorpse.club`);
  - `_lexicon` DNS TXT access for `exquisitecorpse.club`.
- **Before Phase 8:**
  - production Netlify DB;
  - the real app credentials;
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
   - delete (app records only, per D4);
   - make corpse;
   - audit;
   - an integrity check that lists corpses with tombstoned panels.

   Errors are `errore` values. Decide what "reset likes" means under D8 and write it down.

4. Fixtures: loom memory adapters seeded with generated doodles (reuse the seeding idea from `packages/firestore/src/fixtures.ts`). Turned on with `ECC_FIXTURES=1`.
5. Vitest tests for:
   - a guest draw producing a app section and a corpse;
   - a signed-in draw producing a section in the user's repo and a corpse in the app repo;
   - hide cascade and unhide;
   - delete only touching app records;
   - like toggle (signed in only);
   - legacy plus record counts;
   - random picks;
   - paging;
   - a corpse whose section is missing or changed gets a tombstone panel and stays public.

Checks: `pnpm --filter @ecc/loom test`, `pnpm check`. Log edges.

### Phase 4: app on `@ecc/loom` (fixtures)

1. Replace every `@ecc/firestore` import in `apps/ecc` with `@ecc/loom` or `@ecc/lexicons`. The app stops depending on `@ecc/firestore`; the package stays in the repo for Phase 8.
2. `lib/server/loom.ts`: one backend per process, created lazily. Remote functions call it with `backend.call` / `backend.as`.
3. Routes per D9:
   - add `/@[handle]` (artist page), `/@[handle]/[rkey]` (section) and `/corpse/[rkey]` (corpse);
   - `/gallery` stays;
   - turn `/gallery/corpse/[id]` and `/gallery/section/[id]` into 301 redirects;
   - update every internal link, plus the view-transition names and the `drawn` page state the draw reveal uses;
   - handle resolution comes from L9.

   Svelte edits go through the Svelte tools. Keep the design as it is; this phase only moves things.

4. Thumbs and OG images: read drawings from the index and key the cache on CIDs (propose the URL form in the report). Leave the Blobs and CDN caching and the purge on hide as they are.
5. Netlify's `ignore` command: add `../loom` and `../core`, which it doesn't watch today.

Checks:

- `pnpm check` and `pnpm build`;
- a fixtures walkthrough of `/`, `/gallery`, `/draw` (save as a guest), `/corpse/<rkey>`, `/@<app>/<rkey>`, `/@<app>`, the old-URL redirects, and `/admin` (still on the password until Phase 5);
- thumbs and OG images render;
- a tombstone panel, forced with a fixture corpse whose section is missing, shows on the corpse page and in its thumb. Its look is flagged for owner design review.

### Phase 5: sign-in, likes, admin

Needs L3 for local OAuth and a throwaway account (or Vivarium).

1. Loom `atprotoOAuth`, with the memory OAuth store locally and Postgres later.
2. Minimal sign-in and sign-out UI in the site header, using the current brand primitives. **Flag it for the owner's design review in the report; don't polish it.** Place it where it doesn't compete with `draw`.
3. Draw as a signed-in artist: the section goes to their repo. Show "drawn by @handle" where the artist name shows today.
4. Liking requires signing in: the like button prompts sign-in for guests.
5. Admin: OAuth plus the `ECC_ADMIN_DIDS` allowlist. Remove the password login, `ECC_ADMIN_PASSWORD` and the HMAC cookie from `@ecc/core`'s `Admin`, or leave them for removal later (say which). The audit log records the DID.
6. Update `apps/ecc/.env.schema`, marking new variables for the owner to fill in. Don't invent 1Password references.

Checks: an end-to-end walkthrough on Vivarium (start `pnpm run dev:pds` in the loom repo and stop it afterwards):

- sign in;
- draw;
- like and unlike;
- a non-allowlisted DID gets refused by admin;
- an allowlisted one gets in.

#### Phase 5 implementation checklist (written 2026-12-11, not built)

Loom APIs are from `@loom-sdk/app` unless noted. Run the sign-in against Vivarium (`pnpm run dev:pds` in loom) or a loopback client; never a real account.

1. **Backend wiring, `packages/loom/src/backend.ts`.**
   - Replace `createMemoryBackend`'s `auth: { authenticate: async () => appDid }` with the OAuth adapter's `auth` (`atprotoOAuth(...)` returns an `Auth`). Keep the app as a service actor: `backend.as({ did: appDid })` bypasses `authenticate`, so guest draws and corpse assembly are unchanged.
   - Stores: `memoryOAuthStores()` for tests and fixtures, `sqliteOAuthStores` for local dev so a restart keeps grants, `postgresOAuthStores` in Phase 7. They give `stateStore`, `sessionStore` and `sessions`.
   - Options: `clientId`, `redirectUri` (loopback: `http://localhost?redirect_uri=http%3A%2F%2F127.0.0.1%3A5173%2Foauth%2Fcallback`, redirect `http://127.0.0.1:5173/oauth/callback`; production: the exact `https://<site>/oauth-client-metadata.json` and `/oauth/callback`), `scope`, `requiredScopes: ["repo:club.exquisitecorpse.section", "repo:club.exquisitecorpse.like"]` (the corpse goes through the server's app credential, so no app scope), `development: true` only locally.
   - Repos: pass `serviceRepoResolver({ services: new Map([[appDid, appRepo]]), personal: oauthRepoResolver({ client: oauth.client }) })`. `appRepo` is `pdsRepo({ service, token })` in production and the memory repo in fixtures. `personal` must not be asked to restore the app DID.
   - Expose `oauth` (the `AtprotoOAuth`: `authorize`, `callback`, `metadata`) from `createBackend`'s result so the app's routes can call it.
2. **Routes, `apps/ecc/src/routes/`.**
   - `login/+server.ts` (GET `?handle=`): `rotateOAuthBinding()`, set its `cookie`, then `oauth.authorize(handle, { binding: value, state: <return path> })`, and `redirect(302, url)`. An `OAuthFlowError` result becomes a 400 page.
   - `oauth/callback/+server.ts`: read the binding cookie, `oauth.callback(url.searchParams, { binding })`; on `SignedIn` set `serializeSessionCookie(sessionId, { httpOnly, secure, sameSite: "lax", path: "/" })` through `cookies` and redirect to `state`. Clear the binding cookie.
   - `oauth-client-metadata.json/+server.ts` returns `oauth.metadata` (non-loopback only).
   - `logout/+server.ts` (POST, CSRF-safe): `clearSessionCookie()`.
   - Add these paths to `isExempt` in `hooks.server.ts` only if closed mode must still allow sign-in (it should not; admin stays exempt).
3. **Session in remote functions.** A `lib/server/session.ts` with `getActor()`: `actorFromCookies(backend, getRequestEvent().cookies)` returns `{ did } | undefined`. `loom.ts` carries `backend`.
4. **Draw as the artist.** In `draw.remote.ts`, `const actor = await getActor(); client.Sections.draw(actor?.did ?? APP_DID, { ..., artist: actor ? "" : artist })`. The section lands in their repo, the corpse in the app's. Show `@handle` where the artist name shows (`Artist` component: take `handle`, link `/@handle`). Resolve DID to handle with `atprotoIdentity({ cache })` + `resolveHandleOf` (L9), falling back to the DID, and replace `didForHandle`/`handleForDid` in `lib/server/loom.ts` with it.
5. **Likes.** `likes.remote.ts`: `getLikeState` passes the actor's DID to `client.Likes.state`; `toggleLike` calls `client.Likes.toggle(actor.did, uri, cid)` and returns 401 without a session. `Actions` shows a "sign in to like" prompt for guests. Likes are `club.exquisitecorpse.like` records in the liker's repo (scope above).
6. **Admin.** `requireAdmin` becomes `actor.did ∈ ECC_ADMIN_DIDS` (comma list, parsed once); `ADMIN_DID` in `admin.remote.ts` is replaced by the actor's DID so audit rows record it. Remove `login/`, `ECC_ADMIN_PASSWORD`, the HMAC cookie and `Admin.signAdminToken` from `@ecc/core` in the same change, or list them for removal. `requireWritable` keeps its admin bypass via the same check.
7. **Env, `.env.schema`.** `ECC_ADMIN_DIDS`, `ECC_OAUTH_CLIENT_ID`, `ECC_OAUTH_REDIRECT_URI` exist already; add `ECC_OAUTH_SECRET` if loom's store needs one, with no 1Password refs invented.
8. **Header UI.** A sign-in/out control in `+layout.svelte` that doesn't compete with `draw`; flag it for the owner's design review.
9. **Tests.** `@ecc/loom`: a signed-in draw through `oauth` on the memory stores (existing two-context test, but authenticated); a revoked grant stops `actorFromCookies`. App: HTTP smoke with a Vivarium account: login → callback → draw → like → unlike → admin refusal for a non-allowlisted DID.
10. **Edges to log if hit:** the `development` loopback origin guard, the exact scope strings the PDS grants, and whether `authorize` accepts a bare handle for a service-repo club.

### Phase 6: publishing and rebuild on Vivarium

Needs L1, L4, L5, L6.

1. Publish the lexicons to the Vivarium app account.
2. Guest draw: in the app repo, the drawing blob is fetchable, the section record validates and the corpse strongRefs resolve.
3. Signed-in draw: the section is in the user's repo and the corpse is in the app repo.
4. Likes: the record is in the liker's repo and disappears on unlike.
5. Hide doesn't touch any record. Delete removes only app records.
6. Rebuild: wipe the index and rebuild it from `listRecords` (app repo plus known DIDs). Compare against the index from before the wipe. Only app-only data (hidden, audit, legacyLikes) may differ, and the report says how that data survives a rebuild: it's kept in separate tables the rebuild doesn't touch.
7. Delete a section record directly in the artist's repo, then edit another one. Each corpse that uses them should show a tombstone in that section: on the corpse page, the section's artist page, the thumb and the OG image. Admin's integrity check should list both.

Checks: all of the above, the loom outbox has no dead letters, and `pnpm check`.

### Phase 7: deploy preview

Needs L2, L3, L7 (an alpha on npm), a preview Netlify DB, the test account as the app, and the owner's go-ahead to push.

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
   - Write every section and corpse into the app repo, using Firestore ids as rkeys and `artist` set from the old name. Corpse strongRefs point at the migrated sections.
   - Carry over: `hidden`/`hiddenBy` → index; likes → `legacyLikes`; audit log → `auditActions`.
   - Idempotent, with `--dry-run`.
2. Rehearse against a staging Firestore copy and the test app account. Counts must match, integrity must be clean, every old `/gallery/...` URL must 301 correctly, and thumbs for 20 random items must match pixel-for-pixel against the Firestore build.
3. Runbook:
   - set production site mode to `read-only`;
   - run the import against production Firestore (read-only), production Netlify DB and the real app account;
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
- **Before Phase 7:** a Netlify DB for a deploy preview, the npm org for L7, the app account's handle and credentials (decide whether the app handle is `exquisitecorpse.club`), and `_lexicon` DNS TXT access for that domain; then the go-ahead to push `loom`.
- **Before Phase 8:** production Netlify DB, the real app credentials, and the admin DIDs for `ECC_ADMIN_DIDS`.

## Remote functions vs endpoints (convention, 2026-12-11)

Mutations are remote `form`s (`command` when there is no form); reads are `query`; `+server.ts` is only for raw HTTP: external callers, images, JSON or redirects another service consumes. Remote forms give origin checks, validation, field issues and no-JS fallback for free. Reach for `+server.ts` only when the caller isn't our own page.

| File                                                                                               | Kind          | Decision                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/auth.remote.ts` `logout`                                                                      | remote `form` | Replaces `POST /logout`; revokes through loom, clears `ecc_session`, redirects to `safeReturn(return)`. `/logout` deleted (nothing external linked to it). |
| `lib/auth.remote.ts` `login`                                                                       | remote `form` | Replaces `GET /login`; sets the binding cookie, redirects to the PDS. Failures are field issues on the handle input. `/login` deleted.                     |
| `oauth/callback/+server.ts`                                                                        | endpoint      | Stays: the PDS redirects the browser here.                                                                                                                 |
| `oauth-client-metadata.json/+server.ts`                                                            | endpoint      | Stays: fetched by authorization servers.                                                                                                                   |
| `og/*`, `thumbs/*/+server.ts`                                                                      | endpoint      | Stay: images for crawlers and `<img>`.                                                                                                                     |
| `api/budget/+server.ts`                                                                            | endpoint      | Stays: external webhook.                                                                                                                                   |
| `admin/+layout.server.ts`                                                                          | server load   | Stays: the guard (who is looking) must resolve before render.                                                                                              |
| `draw/+page.server.ts`                                                                             | server load   | Stays: SSR site state from `platform`; the page must not flash a closed site.                                                                              |
| `gallery/corpse/+page.server.ts`, `gallery/corpse/[id]`, `gallery/section`, `gallery/section/[id]` | server load   | Stay: redirects for old URLs.                                                                                                                              |

## Resume here

- [x] Phase 0: owner inputs listed above; waiting on the owner to start the loom agent.
- [x] Phase 1: worktree `../exquisite-corpse-loom` on `loom`, cut from `2027` at `1ab1b55`; baseline green.
- [x] Phase 2: three record lexicons and the index shapes; generated JSON committed; 10 unit tests pass.
- [x] Phase 3: `@ecc/loom` memory backend, index tables, draw/assembly, likes, moderation, audit, integrity, fixtures; 9 tests pass.
- [x] Phase 4: the whole app reads `@ecc/loom`. Done: `lib/server/loom.ts` + view adapters; gallery, corpse, section, artist, draw, doodles and admin remotes; `/corpse/[rkey]`, `/@[handle]/[rkey]`, `/@[handle]`; old URLs 301; links, view transitions and route-id sets; CID-keyed thumbs and OG (`/thumbs|/og/<collection>/<did>/<rkey>`) with purge on hide/delete; guest save end to end; admin (overview, browse, item panel, activity, data check, logout) on the index; tombstone on the corpse page (missing and changed sections); fixtures walkthrough at 1280 and 390 with no console errors.
      Phase 4's checks are done; three items carry into later phases: like records in listing counts and the admin DID (Phase 5), and handle resolution beyond the app (L9). The tombstone renders on the page, in thumbs and in OG cards; its look still needs the owner's review. Netlify's ignore command watches `../loom`, `../core` and `../lexicons`.
- [x] Phase 4 review fixes (2026-12-11, `loom` after `bac4267`): the draw reveal is built from the sections drawn against (`siblings` are section URIs, checked before the section is saved) and the corpse title is a word from each section's title, as on `firestore`; a draw with nothing in the other sections fills them with your own drawing, as `firestore` did, instead of failing with a 409 after saving; the server refuses to start on the memory store without `ECC_FIXTURES=1` (a app DID alone no longer enables it); corpse thumbs and OG cards key on `panelKey` and hide/delete purge every corpse a section is in; "more by" is the same artist (the typed name in the app repo, the DID elsewhere); "most liked" ranks every match before paging and counts like records; random corpse and "another" reach all corpses; cascade counts exclude the item itself; the section delete dialog lists the corpses left with a gap; the tombstone says "this section is gone" (a hidden or admin-deleted section is not "taken back by its artist"); rkeys are TIDs (`nextTid`) and CIDs come from `cidForRecord`/`cidForBlob`; records are validated with `strongRefLexicon`; Netlify builds on Node 24.
- [x] Phase 4 follow-ups (2026-12-11, against loom `c62f63d3`): the 900 KB drawing cap is `MAX_DRAWING_BYTES` in `@ecc/lexicons`, enforced by the lexicon's blob `maxSize` (loom checks `accept` and `maxSize`) and by `saveSection` (413 from the draw command); a section an admin deletes from someone else's repo is recorded in a `deletions` table, and `Admin.ingestSection` (the entry for the Phase 6 rebuild) skips those URIs while keeping hidden, likes and the audit log; the data check no longer has a section→corpse references block, because that list is derived from the corpses' own refs and cannot drift (`Admin.dataCheck`, and the repair command is gone); the section lexicon's `type` is an `enum`, since loom's validation enforces it.
- [x] Phase 5 (2026-12-11, against loom `0ea4b351`): sign-in, likes and admin OAuth, verified on Vivarium. `@ecc/loom` has `oauth.ts` (`createOAuth`, `loopbackConfig`, `personalRepos`, handle helpers, session-cookie exports) and `createMemoryBackend` takes `auth` and `personal`; the app has `/login`, `/oauth/callback`, `/oauth-client-metadata.json`, `POST /logout`, `lib/server/{session,cookies,admin}.ts`, `viewer.remote.ts`, `sign-in.svelte` (header, like prompt, admin door); a signed-in draw writes the section to the artist's own PDS and the corpse to the app repo; like and unlike are records in the liker's repo; admin is `ECC_ADMIN_DIDS` and the audit log shows the DID. The password login, `login-throttle`, `ECC_ADMIN_PASSWORD` and `@ecc/core`'s `Admin` (HMAC cookie) are **removed**, not left. The header, like prompt, draw byline and admin door are unpolished and need the owner's design review. Not verified: a real handle (see L13), a deploy-preview or production client URL, `postgresOAuthStores`, the browser UI in a real browser (no browser was connected; the flow was driven over HTTP by `apps/ecc/scripts/signin-smoke.mjs`, and `svelte-check` is clean).
- [x] Loom `0.1.0-alpha.2` (2026-12-12): `@ecc/loom` depends on `@loom-sdk/app@0.1.0-alpha.2` and has `@loom-sdk/atproto@0.1.0-alpha.2` as a devDependency (the testing subpath is not importable through `@loom-sdk/app` under pnpm's strict layout). The harness duplication is resolved (see Edges hit). `minimumReleaseAgeExclude` still lists the loom packages, now through `0.1.0-alpha.2`, because install rejects them inside the release-age window without it. Verified against a real Vivarium: `packages/loom` 36 passed, 0 skipped; `pnpm -r run build` and `check` clean. Next: Phase 6/7 review, then the owner gates.
- [x] Phase 6 (2026-12-11, against loom `a61bd515`): publishing and rebuild on Vivarium, verified; L12 and L13 migrated. `@ecc/loom` has `pds.ts` (`appPdsRepo`, `publishLexicons`, `rebuildIndex`, `LEXICON_DOCUMENTS`), `vivariumTransport` and `pdsOf` in `oauth.ts`, `appRepo` on `createMemoryBackend`, the `ingestCorpse`, `ingestLike`, `pruneUnseen` and `knownArtists` functions beside `ingestSection`, and an `artists` table. The app runs the app on a PDS when `ECC_SERVICE_PDS` is set: it publishes the lexicons, rebuilds the (still memory) index from the app repo plus `ECC_REBUILD_DIDS` and the index's `artists`, and writes every app record to the PDS with `ECC_SERVICE_PASSWORD` (through loom's `appPasswordSession`, which replaced the local `appCredential`). Proven by `packages/loom/tests/pds.test.ts` (three tests) and `apps/ecc/scripts/phase6-smoke.mjs`. **App-only data used to sit on the same rows as the record columns; replaced 2026-12-12 (see the next entry).**
- [x] **App-only data in its own tables (2026-12-12, owner decision: it must survive a rebuild of the index).** Replaces the Phase 6 deviation (`hidden`, `hiddenBy` and `legacyLikes` on the record rows, lost by a rebuild into an empty index). Design:
  - **Record-derived tables**, wiped and rebuilt from `listRecords` by `rebuildIndex` and the `ingest*` mutations: `sections`, `corpses`, `likes`. These now hold only what a record says (plus the row's `did`, `rkey`, `uri`, `cid`).
  - **App-only tables**, which a rebuild never reads, writes or truncates: `itemState` (new), `deletions`, `artists`, `auditActions`.
  - **`itemState`** is one table keyed by record uri (`id` = `uri`) with `hidden`, `hiddenBy` and `legacyLikes`. It covers sections and corpses in one place, because moderation and the frozen Firestore-era like counts are the same kind of thing (a fact about a uri that no record carries) and every read needs both. A row exists only while something is set (hidden, or `legacyLikes` above zero); an item with no row is visible with no legacy likes, and setting a state back to the defaults deletes its row, so the table stays small (hidden items plus migrated liked items) and a read loads it whole. Keying by uri, not by the record's row id, is what lets it apply to a row that was deleted and re-ingested. `deletions`, `artists` and `auditActions` were already separate and unchanged. Splitting `itemState` further (a `moderation` and a `legacy` table) would only add a second join for the same key.
  - **Reads** join the state in by uri (`loadStates`/`loadState` in `functions.ts`): the `hidden` filter moved from a `where` on the record table to a filter after the read, so gallery, random picks, "forSection", panels and `panelKey` all read the same state. The `@ecc/loom` client and the `SectionIndex`/`CorpseIndex` shapes are unchanged (`hidden`, `hiddenBy`, `legacyLikes` are still on them). `toSection`/`toCorpse` take an optional `ItemState` second argument. **Writers:** hide/unhide and the cascade write `itemState`; `removeItem` also drops the deleted item's row; "reset likes" clears `legacyLikes` there; `seedFixtures` seeds it; the ingests no longer touch app-only data. A record pruned by a rebuild (gone from its repo) keeps its `itemState` row, so it applies again if the record comes back; `Admin.summaries` counts only rows whose record is in the index.
  - **Proof:** `packages/loom/tests/app-state.test.ts` draws as guests and artists, likes, hides (with a corpse cascade and a manual corpse hide), sets legacy likes, admin-deletes an artist's section, then wipes `sections`, `corpses` and `likes`, rebuilds, and asserts the whole admin view (rows, hidden, hiddenBy, like counts, summaries, audit log, artist roll, deletions) is identical to before, and that hidden items are still hidden from the public views. A second test rebuilds into a fresh store whose `itemState` already holds the state. `pnpm -r test` passes unchanged otherwise.
  - A total loss of the whole database still forgets the app-only tables; that is a backup question for the Netlify DB, not an index one. `ECC_REBUILD_DIDS` still re-seeds the artist roll.
- [x] Sign-in re-verified on SvelteKit 3.5.2 and loom `0.1.0-alpha.3` (2026-12-12, `apps/ecc` layout): `signin-smoke.mjs` passes in full against a fresh Vivarium (`vp dev`, `ECC_FIXTURES=1`), and the browser flow was driven in the in-app browser: header "sign in", handle form, redirect to the Vivarium authorize page (`external: true` works on Kit 3), consent, return to `/` with `@admin1.vivarium.test` in the header and no console errors. **Found and fixed (2026-12-12):** at a narrow viewport (about 576 CSS px) the signed-in header overflowed: the handle truncated and "sign out" was clipped off the right edge, so it could not be clicked. The signed-in nav is now one fixed-size initial badge that opens a small menu (handle, your page, sign out), the pattern movieclub uses; checked in the browser at 576 px with a long handle (no sideways scroll, menu opens over the sheet, Escape and outside click close it, sign out works). The look is still unpolished and waits on the owner's design review. Still not verified: a real handle (L13), a deploy-preview client URL, `postgresOAuthStores`.

**Deploy blocker (2026-12-11; install part resolved 2026-12-12, `@ecc/loom` now depends on `@loom-sdk/app@0.1.0-alpha.0`):** `@ecc/loom` depends on `link:../../../../loom/packages/app`, a sibling checkout Netlify's build does not have, and loom requires Node `^24.11 || >=26` (set in `netlify.toml` and the root `engines`). Until L7 publishes an alpha and the link becomes a version range, a Netlify build of `loom` fails at install. This is the owner's gate; nothing here tries to solve publishing. `pnpm dev` without `ECC_FIXTURES=1` also refuses to start, on purpose.

**Judgement calls (2026-12-11):** (1) A section nobody has drawn is filled with the new drawing, so the corpse's three refs can point at one section; credits and the page's artist line list it once. (2) If a shown sibling was hidden or deleted between loading `/draw` and saving, a random visible one stands in rather than failing after the drawing is made; a sibling of the wrong section is refused (400) before anything is saved. (3) A public view treats a hidden section as missing even in a corpse that was unhidden on its own, and admin "make corpse" refuses a hidden section. (4) A section's thumb changes only with its CID; a corpse's changes with `panelKey`. (5) The tombstone wording is neutral because the index cannot tell an artist's deletion from an admin's. (6) The Firestore site's 900 KB drawing cap is back (see the follow-ups). (7) Deleting an artist's section removes only the index row (D4); the delete is now remembered in the `deletions` table so a rebuild skips it. A restore tool (delete the `deletions` row, then re-ingest) is not built. The `deletions` table is app data like `itemState`: a rebuild must not truncate it.

**Phase 4, admin slice (2026-12-10):** `/admin` reads and writes the loom index; `@ecc/firestore` and `firebase-admin` are no longer app dependencies, and the old Firestore-id image routes are gone. Data check reports missing/changed panels and unused sections; hide/delete purge loom thumbs; `reset likes` clears legacy counts only. The audit log uses `did:web:exquisitecorpse.club` until OAuth lands in Phase 5.

**Phase 4, public slice (2026-12-10, `loom` at the Phase 4 commit):** the app's public reads and draws run on `@ecc/loom`; `lib/types.ts` keeps the component contracts while `lib/server/loom-views.ts` adapts the index. Loom records use `collection/did/rkey` image URLs versioned by CID. The app-only handle fallback stands in for L9. At this point admin was still Firestore; the admin slice moved it and removed the old image routes.

**Phase 3 (2026-12-10, `loom` at the Phase 3 commit; the CID, random and count notes below are superseded by 2026-12-11):** `@ecc/loom` owns the index tables and the loom functions; `createClient` is the app-facing surface. A draw calls `saveSection` as the artist (or the app for a guest), then `assembleCorpse` as the app. `ECC_FIXTURES=1` seeds the index through `seedFixtures`, including one corpse with a missing middle for the tombstone path. **Reset likes (D8):** the action now clears only the frozen `legacyLikes` counts; like records are never deleted. The package `link:`s `../loom` until L7, so it needs a built sibling checkout; it is not wired into the app until Phase 4.

**Phase 2 (2026-12-10, `loom` at the Phase 2 commit):** `club.exquisitecorpse.section` uses `type`/`title`/optional `artist`/a `drawing` blob/`createdAt`; `club.exquisitecorpse.corpse` pins `top`/`mid`/`bot` to strongRefs; `club.exquisitecorpse.like` pins `subject`. Sections and corpses use `key: "any"` because Phase 8 writes Firestore ids as rkeys; likes use `key: "tid"`. No record field is numeric. Generated JSON is committed and `pnpm lexicons:generate` is deterministic. The tests need the built sibling loom checkout until L7.

**Phase 1 baseline (2026-12-10, `loom` at `b00322b`):** `pnpm install` ok; `pnpm build` ok (lexicons → firestore → core → app); `pnpm check` 0 errors and 0 warnings in every package.

**Runtime uses of `@ecc/firestore` in `apps/ecc`:**

- `src/lib/gallery.remote.ts` — `Corpses.list`, `Sections.list`.
- `src/lib/corpses.remote.ts` — `Corpses.get`, `Corpses.random`, `Corpses.randomId`, `Corpses.CorpseNotFoundError`.
- `src/lib/sections.remote.ts` — `Sections.detail`, `Sections.corpses`, `Sections.SectionNotFoundError`.
- `src/lib/likes.remote.ts` — `Likes.state`, `Likes.toggle`, `Likes.LikeTargetNotFoundError`.
- `src/lib/fresh/doodles.remote.ts` — `Sections.list` (three picks, one per section).
- `src/routes/draw/draw.remote.ts` — `Sections.randomByType`, `Sections.save`, `Sections.DrawingTooLargeError`.
- `src/routes/admin/admin.remote.ts` — `Audit.record`, `Admin.summaries`, `Admin.setHidden`, `Admin.previewSectionDelete`, `Admin.previewCorpseDelete`, `Admin.removeSection`, `Admin.removeCorpse`, `Admin.sectionDrawing`, `Corpses.createFromSection`, `Corpses.rebuildThumb`, `Likes.resetAll`.
- `src/routes/thumbs/[collection]/[id]/+server.ts` — `Thumbs.drawings`, `Thumbs.stored`, `Thumbs.ThumbNotFoundError`.
- `src/routes/og/[collection]/[id]/+server.ts` — `Thumbs.drawings`, `Thumbs.ThumbNotFoundError`.
- `packages/scripts` (Phase 8 tooling, not app runtime) — `Client`, `Integrity`, `Corpses`, `Drawing`, `LegacyDrawing`.

**Type-only imports (`import type … from "@ecc/firestore"`):**

- `src/lib/thumbs.ts` — `Collection`.
- `src/lib/fresh/corpse-view.svelte` — `CorpseWithSections`.
- `src/lib/fresh/actions.svelte` — `LikeState`.
- `src/lib/fresh/corpse-sheet.svelte` — `CorpseWithSections`, `SectionType`.
- `src/lib/fresh/section-player.svelte` — `Corpse`, `CorpseWithSections`, `SectionWithDrawing`.
- `src/lib/corpse/{types.ts,peek.svelte,folds.ts,fold.svelte,playback.ts}` — `SectionType`.
- `src/routes/gallery/+page.svelte` — `Corpse`, `Section`.
- `src/routes/gallery/corpse/[id]/+page.svelte` — `SectionType`.
- `src/routes/admin/browser.svelte` — `Collection`, `SectionType`.
- `src/routes/admin/item-panel.svelte` — `Collection`, `Corpse`, `Section`.
- `src/routes/admin/admin-items.ts` — `Collection`, `Corpse`, `Section`, `SectionType`.
- `src/routes/draw/{+page.svelte,draw.remote.ts}` — `SectionType`.

**Routes that move under D9:**

- `src/routes/gallery/corpse/[id]` → `/corpse/[rkey]`; `src/routes/gallery/section/[id]` → `/@[handle]/[rkey]`; new artist page `/@[handle]`; `/gallery` stays. The two old routes become 301s.
- Every internal link changes: `src/lib/fresh/corpse-view.svelte` (`/gallery/corpse/…`, preload, `goto`), `src/lib/fresh/corpse-sheet.svelte`, `src/lib/fresh/section-player.svelte`, `src/routes/gallery/+page.svelte`, `src/routes/gallery/section/[id]/+page.svelte`, `src/routes/draw/+page.svelte` (reveal `goto` and the "meet it" link).
- Route-id sets that must follow: `src/hooks.server.ts` (`PUBLIC_ROUTES`) and `src/routes/+layout.svelte` (`CORPSE_ROUTES`, the draw-reveal settle rule); `src/app.d.ts` (`drawn` state comment).
- Image routes keep their hosts but change their key: `src/routes/thumbs/[collection]/[id]` and `src/routes/og/[collection]/[id]` (decision on the CID/at-uri form is Phase 4).
