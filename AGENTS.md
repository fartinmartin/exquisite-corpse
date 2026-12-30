# Exquisite Corpse Club

Collaborative drawing game (exquisite corpse). Players draw one of three sections (top/mid/bot) without seeing the others'; sections are assembled into corpses shown in a gallery. This is the `loom` trunk: SvelteKit 3 on loom, our atproto framework. Sections, corpses and likes are atproto records; the loom index is rebuildable from the repos. Firestore remains only for the one-time Phase 8 import of the 2020 data.

## Layout

Apps consume, packages provide.

| Path                  | Name              | Role                                                                                                      |
| --------------------- | ----------------- | --------------------------------------------------------------------------------------------------------- |
| `apps/ecc`            | `@ecc/app`        | SvelteKit app: routes, remote functions, UI, Netlify glue.                                                |
| `packages/components` | `@ecc/components` | Source-only SvelteKit UI kit; `src/routes` contains local demos, `src/lib` the component and CSS exports. |
| `packages/lexicons`   | `@ecc/lexicons`   | Valibot schemas and inferred types; generates the atproto lexicon JSON. Source of truth for data shapes.  |
| `packages/core`       | `@ecc/core`       | Domain types and shapes; `/server` for loom, `/render` for images, `/browser` for canvas.                 |
| `packages/firestore`  | `@ecc/firestore`  | Firestore domains, kept only for the Phase 8 import. The app no longer imports it. Server-only.           |
| `packages/scripts`    | `@ecc/scripts`    | One-off tooling (import, integrity, fixtures). Run manually, never in a deploy.                           |

`@loom-sdk/app` comes from npm, pinned in `packages/core/package.json`. Import from it or a subpath (`/node`, `/sign-in`, `/adapters`, `/lexicons`, `/repo`, `/testing`, `/vivarium`), never from the split `@loom-sdk/*` packages. The `loom-alpha.6` branch is written for the unreleased loom after `0.1.0-alpha.5`: until it is published, it builds only with `LOOM_LOCAL` set, and the pins move to the new version when it is. In a linked install, `@ecc/core`'s declarations name `@loom-sdk/core`, which the app cannot resolve, so model tables and views are silently `any` there; type the app against packed tarballs or a published version before trusting a green check. See [`docs/plans/loom-alpha.6.md`](docs/plans/loom-alpha.6.md) before deploying. Packages ship compiled JS (`dist/`), so build order matters: `lexicons` → `core` → app (the app's `build` script does this).

## Commands

Vite+ (`vp`) is the toolchain: oxlint and oxfmt for lint and format, a `vp staged` pre-commit hook (`.vite-hooks/pre-commit`) that runs `vp check --fix` on staged files. The config is the root `vite.config.ts`; oxfmt is set to the repo style (2 spaces, double quotes, semicolons, LF). There is no `.editorconfig`.

```bash
pnpm install
pnpm dev                 # app, with varlock injecting secrets (ECC_FIXTURES=1 for in-memory data)
pnpm check               # vp check (format + lint) then svelte-check / tsc in every package
pnpm test                # unit tests in every package
pnpm build               # the app, which builds its workspace dependencies first
pnpm ready               # check + test + build
pnpm lexicons:generate   # regenerate lexicon JSON from the Valibot schemas
vp check --fix           # format and lint
```

Run a package's own scripts with `--filter`, for example `pnpm --filter @ecc/scripts integrity`. Tests in `packages/core` that need a PDS skip unless `VIVARIUM_URL` is set.

`pnpm test` uses `pnpm -r test`, not `vp run -r test`: through the Vite+ task runner, `packages/core`'s vitest suites fail to load (`Cannot read properties of undefined (reading 'config')`), though they pass from the package directory.

## Local loom

```bash
pnpm run loom:local   # link every @loom-sdk/* to ../../loom (the sibling loom checkout)
pnpm run loom:npm     # back to the npm versions
```

`.pnpmfile.cjs` does the rewrite when `LOOM_LOCAL` is set. Keep it exported while working linked: pnpm reinstalls before `run` and `exec` when it sees a change, and without the variable that puts the npm packages back. A local install rewrites `pnpm-lock.yaml`; restore it (`git checkout pnpm-lock.yaml`) before committing. Anything loom is missing is a loom ask, not an app workaround; see `docs/plans/loom-backend.md`.

## Secrets

Managed with varlock and 1Password. `apps/ecc/.env.schema` lists every variable and its reference. Run `pnpm dev` (not bare `vite dev`) so varlock injects them. Deploy variables are set in the Netlify UI.

## Branches

- `firestore` is the remote default branch: the SvelteKit port of the 2020 app on Firestore, and what production runs today.
- `loom` is the active trunk: the atproto/loom rewrite (89 commits ahead of `firestore` and 2 behind, counted before the layout and toolchain commits).
- `2027` is a design branch.
- `archive/*` tags freeze old eras: `archive/atproto` (the first atproto/Drizzle attempt, including its `PLAN.md`), `archive/original` (the 2020 Nuxt app), `archive/lab/*`, `archive/firestore` and `archive/2027`.
- Planned cutover: `loom` becomes `main`, once the loom rewrite is finished. Until then `firestore` stays live and nothing moves; the owner makes the call.

## Conventions

Code style, domains, naming, state, errors, testing, git and branching, and repo layout live in the global `conventions` skill (`~/.claude/skills/conventions`, loaded with the skill tool). Load it before writing or reviewing code. This file wins where they differ. Nothing in `docs/` or a package `AGENTS.md` restates them.

## Docs

- `docs/README.md` indexes `docs/` with the state of each doc. Plans carry a "Resume here" section.
- `apps/ecc/AGENTS.md`: SvelteKit config, data flow, deploy.
- `packages/core/src/server/AGENTS.md`: index tables, draw orchestration, loom asks.
- `packages/firestore/AGENTS.md`, `packages/core/AGENTS.md`, `packages/lexicons/AGENTS.md`, `packages/scripts/AGENTS.md`.
