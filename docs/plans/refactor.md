# ECC refactor pass

**Status:** agreed in outline, not started — updated 2026-12-12

## Resume here

Do not start until the Phase 8 import has run (the export and import scripts still need `@ecc/firestore`) and the owner says go. First action then: Phase 0, the baseline (screenshots at 576 px and desktop of `/`, `/gallery`, `/draw`, `/corpse/<rkey>`, `/@<handle>`, `/admin`, plus `pnpm check`, `pnpm -r test`, `pnpm build` and `signin-smoke.mjs` all green), saved outside git. Every phase ends by repeating that baseline and comparing.

## Steps

- [ ] **0. Baseline and audit.** Screenshots and the checks above. Convention audit (see Context) written into this file as a list of deviations, not fixed yet.
- [ ] **1. One source for shared values.** Add `shapes` (section aspect 3:1, card sizes, OG 1200x630, palette, a few durations) as the single TS source in `@ecc/core`; `tokens.css` exposes them as custom properties (`--section-aspect`, palette, `--ease-*`) and the 8+ hand-copied `aspect-ratio: 3 / 1` and the hex colours read the tokens. Delete the restated OG constants in `apps/ecc/src/lib/thumbs.ts`.
- [ ] **2. Split the site and the admin.** Route groups: `routes/(site)/+layout.svelte` for the public shell, `routes/admin/+layout.svelte` for admin. Remove the `{#if admin}` branch from the root layout and the `global.scss` import; admin gets a small base on the new tokens, then delete `lib/styles/global.scss` and the `sass` dependency.
- [ ] **3. Break up the big files.** `routes/+layout.svelte` (895 lines: 184 script, 127 markup, 584 CSS) into `Header`, `AccountMenu`, `TitleMark` (font axes + `fitTitle`), `toss.ts` (view-transition logic) and CSS moved to `styles/{tokens,base,controls,transitions}.css`. Then `admin/browser.svelte` (797), `fresh/tools.svelte` (787), `draw/+page.svelte` (548), `corpse/fold.svelte` (472), `admin/+page.svelte` (453), `admin/item-panel.svelte` (388): logic into `.svelte.ts` modules or domain files, markup into sub-components.
- [ ] **4. Dissolve `lib/fresh`.** 23 files, 3,400 lines. Components used by one route move next to it; components used by two or more features go to the `@ecc/components` kit (Step 7); draw tooling (`tools`, `ink`, `brush-cursor`, `hand`, `loops`, `swipe`) to the draw feature; corpse view pieces (`corpse-view`, `corpse-sheet`, `actions`, `artist`, `printed`, `section-player`) to the corpse feature; `*.remote.ts` beside the route that owns it. No `fresh` name survives.
- [ ] **5. Merge `@ecc/loom` into `@ecc/core`.** One package with subpath exports for concrete resolution reasons only: root (edge-safe domain: types, shapes), `./server` (tables, functions, oauth, pds, backend), `./browser` (canvas), `./render` (node canvas, og, thumbs). Domain-file style with self-exports. Update `apps/ecc` build script order, `netlify.toml` ignore paths, AGENTS.md, the plan docs.
- [ ] **6. Remove `@ecc/firestore`.** Blocked until Phase 8 is finished and cutover has happened: `packages/scripts` (export, import/convert, integrity, pull-fixtures, copy-to-database, migrate-hidden, convert-legacy-drawings) are its only users. Move the legacy drawing converter (`Drawing.toDrawingData`) to `packages/scripts` or `@ecc/lexicons`, delete the scripts that only served the Firestore era, then delete the package and `firebase-admin`.
- [ ] **7. `packages/components` kit (`@ecc/components`).** The same practice as movieclub, inside ECC only: a SvelteKit app where `lib` is the package and `routes` the demo/styleguide (per `components.md`): one folder per component with its own subpath export (`circled`, `arrow`, `swap`, `stamp`/`squiggle` controls, `menu`, `combobox`, the doodle field, the corpse sheet), data attributes for state, variant props mapping to modifier classes, headless builders where they exist. `@ecc/components/css` holds `tokens.css` and the base/controls CSS from Step 3. Palette, aspect and sizes stay defined once in `@ecc/core/shapes`; `tokens.css` is generated from them by a small script and a test fails if they drift.
- [ ] **8. State pass (classes + context, where it pays).** `ViewerState` class + context (replaces the module singleton `lib/viewer.svelte.ts`); `DrawSession` class + context for the draw page (replaces `lib/draw/state.svelte.ts` and the props passed through the tools); `AccountMenu` state as a class owned by the header component (replaces `signingIn`/`accountOpen`/`badge` in the root layout). One `createContext` get/set pair per slice, constructed in a single `boot()` called from the root layout. Keep the small global closures (`learned`, `hand`, `toss`, doodle settings) as they are. Then the Phase 0 list of `$effect`s that only call a function once.
- [ ] **9. Conventions sweep.** Fix whatever else Phase 0 listed.

## Decisions

- **2026-12-12 (proposed, not yet confirmed)** — merge `@ecc/loom` into `@ecc/core` as one package with subpaths; keep `@ecc/lexicons` (a generation boundary) and `@ecc/scripts` separate.
- **2026-12-12 (proposed)** — no separate design package inside ECC. The shared values that need a package are the ones server and canvas rendering also use (palette, aspect, card sizes), and those belong in `@ecc/core/shapes`; CSS gets them through `tokens.css`.
- **2026-12-12 (proposed)** — share behaviour with movieclub, not the look. The two apps are separate repos, so sharing means publishing a package (like `@fartinmartin/canvas-paint`). ECC's hand-drawn controls (`.squiggle`, `.stamp`, `.circled`) and movieclub's wood/film styling are different brands; what is common is menu, popover and combobox behaviour and accessibility. Recommend a small headless package (or movieclub's `components` API shape copied once) with each app owning its skin. Decide after phases 1-5.
- **2026-12-12 (proposed)** — components live next to the route that uses them; a component used by two features goes in `lib/components/<name>/`. Remote functions sit beside their route.
- **2026-12-12 (confirmed by the owner)** — merge `@ecc/loom` into `@ecc/core` as one package with subpaths. Confirms the first proposed entry above.
- **2026-12-12 (confirmed)** — start after the Phase 8 import.
- **2026-12-12 (owner clarification)** — "sharing UI with movieclub" meant adopting the same practice, not a cross-repo package. Supersedes the "share behaviour with movieclub" entry above: no published package; ECC gets its own `packages/components` kit built the way movieclub's is (Step 7).
- **2026-12-12 (proposed)** — state: use `$state` classes + context for slices that are per-subtree, hold several fields that change together, or could be written during server rendering (module-level `$state` is shared by every request on the server); keep small client-only global closures as they are. See Step 8 and Context.

## Open questions

- Keep the package name `@ecc/loom` for the backend subpath, or fold it entirely under `@ecc/core/server`? (blocking Phase 5)
- Which headless builder, if any, for `menu` and `combobox` in the kit (movieclub's choice, or hand-rolled in the same shape)? (blocking Step 7 only)
- Visual regression: keep screenshots by hand (Phase 0), or add golden baselines per `conventions` testing.md? (not blocking)

## Context

Measured 2026-12-12 on `loom`: `apps/ecc` has 100 source files and 12,000 lines; about 4,000 of them are inline `<style>` (39 Svelte files, 8 over 300 lines). `packages/{loom,firestore,scripts,core,lexicons}` are 2.9k, 2.5k, 2.6k, 0.5k and 0.4k lines. `@ecc/firestore` is imported only by `packages/scripts`; the app does not use it any more.

Duplication found: the 3:1 section aspect is hand-written in at least 8 places; the 1200x630 card size lives in `@ecc/core`'s OG renderer and again in `lib/thumbs.ts` (restated because `@ecc/core`'s index pulls in node-only rendering, which is the subpath problem Phase 5 solves); about 12 hex colours repeat between the CSS tokens and TS.

Convention audit seeds (to confirm in Phase 0): 37 `$effect`s, several of which only call a function once on mount (`learned.load()`, `loadViewer()`, `reroll()`; prefer `onMount`, an attachment or a plain call, per `state.md`); module-level `$state` in a few `.svelte.ts` files (fine) and one context use (check "one get/set pair per slice"); no legacy stores, `export let` or `$:` (good); only 8 route-local components against 23 files in `lib/fresh` (the folder is a catch-all). Per `components.md`: reuse headless builders before hand-rolling (the account menu and the handle combobox are hand-rolled), data attributes for state, a variant prop maps to a modifier class.

The Netlify base, ignore paths and `pnpm build` order (`lexicons` then `loom` then `core` then the app) are the fragile part of any package move; check them first.

State (measured 2026-12-12): one module-level `$state` object (`viewer`, client-only today, so safe), four small global closures (`learned`, `hand`, `toss`, doodle settings), a 110-line draw store (`lib/draw/state.svelte.ts`), and six loose `$state`s in the root layout (`signingIn`, `accountOpen`, `badge`, `headerHeight`, `seeds`, `pointer`); `getContext` is used once (a canvas context, not shared state). Classes + context pay off for the viewer, the draw page and the account menu. They are not needed for the tiny global closures, and a blanket conversion would add ceremony for no gain.
