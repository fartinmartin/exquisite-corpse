# ECC refactor pass

**Status:** in progress — updated 2026-12-13

## Resume here

Only Step 6 remains. Keep Firestore tooling until the owner approves cutover and the [final delta and cutover](phase-8-import-runbook.md) are complete. Before rebuilding the production index, confirm the deployed decoder supports `ecc-legacy-v1`.

The local harness `VIVARIUM_URL=http://localhost:59639 python3 ~/ecc-refactor/check.py <step>` runs checks, tests, build, 14 fixture screenshots, sign-in and drawing interactions. Update the URL and admin fixture after a Vivarium restart. The home pick and pencil loop vary between runs.

## Steps

- [x] **0. Baseline and audit.** Saved 14 screenshots and green logs outside git. Updated the stale smoke assertions for the callback's HTML navigation: verify both `location.replace` and meta refresh, plus session cookie.
- [x] **1. One source for shared values.** `@ecc/core/shapes` feeds OG, thumbs, paint, SVG cursors, standalone pages and generated CSS. Drift test added. Checks passed; all 12 fixed screenshots identical.
- [x] **2. Split the site and the admin.** Public shell in `(site)`, shared reset and controls in CSS. Updated route IDs in caching, navigation, preloading and smoke tests. Sass removed. Baseline passed; fixed routes differ only in the randomized pencil loop.
- [x] **3. Break up the big files.** Extracted header, account menu, title mark, navigation and CSS, plus item cards, item details, dashboard cards, brush size, drawing signature and crease calculation. Fixed a global header style caught by the artist screenshots. Baseline passed.
- [x] **4. Dissolve `lib/fresh`.** Doodle query beside its layout, shared gestures in `lib/site`, auth, corpse and draw UI by feature. Baseline passed.
- [x] **5. Merge `@ecc/loom` into `@ecc/core`.** Browser-safe root, `./shapes`, `./server`, `./browser`, `./render`. App build, Netlify and scripts updated. Baseline passed; offline Phase 8 plan still includes 249 sections, 240 corpses and 3 audit entries with zero skips.
- [ ] **6. Remove `@ecc/firestore`.** Blocked until Phase 8 is finished and cutover has happened: `packages/scripts` (export, import/convert, integrity, pull-fixtures, copy-to-database, migrate-hidden, convert-legacy-drawings) are its only users. Move the legacy drawing converter (`Drawing.toDrawingData`) to `packages/scripts` or `@ecc/lexicons`, delete the scripts that only served the Firestore era, then delete the package and `firebase-admin`.
- [x] **7. ECC-only kit.** `pnpm --filter @ecc/components dev` serves eight demos. CSS and the token drift test live here. The app supplies auth, handle search, doodle state, fold and credits. Demo browser checks and app baseline passed.
- [x] **8. State pass.** Viewer per root, drawing session per draw page, account menu local. Guarded stale viewer and sibling requests. Verified draft retention through signing and cancelled navigation, undo/redo and reset on leaving.
- [x] **9. Conventions sweep.** Updated lifecycle cleanup, control states, package docs and smoke assertions. Fixed the landscape drawing header selector. Verified the fixture baseline, eight demos and all 150 tests with Vivarium.
- [x] **10. Organize route ownership and core domains.** Group OAuth and image routes without changing their URLs. Colocate page-only UI and queries, group shared auth code, and organize core's runtime entries and Loom handlers by domain.

## Decisions

- **2026-12-12 (proposed, not yet confirmed)** — merge `@ecc/loom` into `@ecc/core` as one package with subpaths; keep `@ecc/lexicons` (a generation boundary) and `@ecc/scripts` separate.
- **2026-12-12 (proposed)** — no separate design package inside ECC. The shared values that need a package are the ones server and canvas rendering also use (palette, aspect, card sizes), and those belong in `@ecc/core/shapes`; CSS gets them through `tokens.css`.
- **2026-12-12 (proposed)** — share behaviour with movieclub, not the look. The two apps are separate repos, so sharing means publishing a package (like `@fartinmartin/canvas-paint`). ECC's hand-drawn controls (`.squiggle`, `.stamp`, `.circled`) and movieclub's wood/film styling are different brands; what is common is menu, popover and combobox behaviour and accessibility. Recommend a small headless package (or movieclub's `components` API shape copied once) with each app owning its skin. Decide after phases 1-5.
- **2026-12-12 (proposed)** — components live next to the route that uses them; a component used by two features goes in `lib/components/<name>/`. Remote functions sit beside their route.
- **2026-12-12 (confirmed by the owner)** — merge `@ecc/loom` into `@ecc/core` as one package with subpaths. Confirms the first proposed entry above.
- **2026-12-12 (confirmed)** — start after the Phase 8 import.
- **2026-12-12 (owner clarification)** — "sharing UI with movieclub" meant adopting the same practice, not a cross-repo package. Supersedes the "share behaviour with movieclub" entry above: no published package; ECC gets its own `packages/components` kit built the way movieclub's is (Step 7).
- **2026-12-12 (proposed)** — state: use `$state` classes + context for slices that are per-subtree, hold several fields that change together, or could be written during server rendering (module-level `$state` is shared by every request on the server); keep small client-only global closures as they are. See Step 8 and Context.
- **2026-12-13** — the confirmed merge puts the backend at `@ecc/core/server`. Update all consumers, including scripts, in Step 5; no separate `@ecc/loom` package. Keep `@ecc/core/shapes` browser-safe from Step 1 onward.
- **2026-12-13** — the ECC kit supersedes the proposed permanent `lib/components` home for reusable UI. Components that depend on app context stay in the app even if multiple routes use them.
- **2026-12-13** — scope context to the owner. The viewer spans routes; a drawing belongs to the draw subtree. The account menu needs no shared context. Keep `learned`, `hand`, `toss` and doodle settings as small client-only closures.
- **2026-12-13** — use Melt Popover for the menu. Keep the existing free-text combobox navigation: Enter submits a handle when no suggestion is highlighted, and Escape dismisses suggestions before the outer form. Search and caching stay in ECC.
- **2026-12-13** — `Shapes` comes from the browser-safe `@ecc/core` root. The `/browser`, `/render`, and `/server` entries keep the canvas and Loom runtime boundaries. `Sections.tryDraw` gives the app typed input errors without changing Loom's rollback behavior.
- **2026-12-13** — Define CSS-only motion in the component kit's `base.css`. Generate `tokens.css` only from values shared with TypeScript consumers.

## Open questions

- Visual regression: keep screenshots by hand (Phase 0), or add golden baselines per `conventions` testing.md? (not blocking)

## Context

Measured 2026-12-12 on `loom`: `apps/ecc` has 100 source files and 12,000 lines; about 4,000 of them are inline `<style>` (39 Svelte files, 8 over 300 lines). `packages/{loom,firestore,scripts,core,lexicons}` are 2.9k, 2.5k, 2.6k, 0.5k and 0.4k lines. `@ecc/firestore` is imported only by `packages/scripts`; the app does not use it any more.

Duplication found: the 3:1 section aspect is hand-written in at least 8 places; the 1200x630 card size lives in `@ecc/core`'s OG renderer and again in `lib/thumbs.ts` (restated because `@ecc/core`'s index pulls in node-only rendering, which is the subpath problem Phase 5 solves); about 12 hex colours repeat between the CSS tokens and TS.

Step 0 audit (2026-12-13):

- 33 `$effect` calls in 15 files. Review one-shot `learned.load()`, `loadViewer()` and `reroll()` in the layout and `hand.load()` in tools. Keep reactive canvas work and cleanup separate.
- The layout owns global CSS and the public shell even on admin routes. Seven literal `aspect-ratio: 3 / 1` rules, duplicated OG dimensions, repeated ink/sky values in cursor, callback and closed page.
- `lib/fresh` mixes route UI with shared controls and drawing helpers. The account menu and handle combobox are hand-rolled. Viewer state is a module singleton; the draw session is passed through tools.

The Netlify base, ignore paths and `pnpm build` order (`lexicons` then `loom` then `core` then the app) are the fragile part of any package move; check them first.

State (measured 2026-12-12): one module-level `$state` object (`viewer`, client-only today), four small global closures, a 110-line draw store and six loose `$state`s in the root layout (`signingIn`, `accountOpen`, `badge`, `headerHeight`, `seeds`, `pointer`). The lone `getContext` call is for canvas, not Svelte state.

Source: Martin's handoff from OpenCode session `ses_d947fb99cffeQINkTYTKsiTVGu` (merge, movieclub clarification, Phase 8 gate and classes + context question).
