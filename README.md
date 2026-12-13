# exquisite corpse club™

- [Figma prototype](https://www.figma.com/proto/RNg8lCVQnMU5HAeYxu03UT/exquisite-corpse-club?node-id=40%3A25&scaling=min-zoom)
- [TODOs](https://trello.com/b/JmK3HtwP/exquisite-corpse-club™)
- [Case study](https://www.martinlindberg.me/exquisite-corpse-club/)

## The _what_ club?

An exquisite corpse is a collaborative drawing made up of three sections. Each section is drawn by a different artist who can't see the other sections. The results are sometimes strange but always entertaining. I adapted this analog collaborative drawing game for the remote world of 2020!

## The stack

- **[SvelteKit](https://svelte.dev/docs/kit)** with remote functions and async Svelte, deployed to **Netlify** (SSR).
- **loom**, our atproto framework, and **atproto**: sections, corpses and likes are records in artists' repos (or the app's, for guests). The app keeps a loom index of them that can be rebuilt from the repos. Sign-in is atproto OAuth.
- **[@fartinmartin/canvas-paint](https://github.com/fartinmartin/canvas-paint)** is the drawing engine.
- **Vite+** (`vp`, oxlint, oxfmt) and **pnpm** workspaces. Firestore is only used for the one-time import of the 2020 data.

## Layout

```
apps/
  ecc/         @ecc/app        SvelteKit app
packages/
  components/ @ecc/components SvelteKit UI kit and local demo routes
  lexicons/    @ecc/lexicons   Valibot schemas and lexicon JSON
  core/        @ecc/core       domain, browser, render and loom server entries
  firestore/   @ecc/firestore  Firestore, retained for the cutover delta
  scripts/     @ecc/scripts    one-off tooling
```

## Dev setup

```bash
pnpm install
pnpm dev                      # varlock injects secrets from 1Password

# no credentials? use in-memory fixtures:
ECC_FIXTURES=1 pnpm dev
```

Environment variables are documented in `apps/ecc/.env.schema`. `pnpm ready` runs check, tests and build.

Run `pnpm --filter @ecc/components dev` for the UI demos. After changing `packages/core/src/shapes.ts`, build `@ecc/core` and run `pnpm --filter @ecc/components tokens` to refresh the checked-in CSS.

## Deploy

Netlify builds `apps/ecc` (`netlify.toml`). Set `ECC_ADMIN_DIDS`, the OAuth variables (`ECC_OAUTH_CLIENT_ID`, `ECC_OAUTH_REDIRECT_URI`, `ECC_OAUTH_SECRET`) and the `ECC_SERVICE_*` variables in the Netlify UI.

Agents and contributors: see [AGENTS.md](AGENTS.md) and [docs/README.md](docs/README.md).
