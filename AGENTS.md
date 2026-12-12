# Exquisite Corpse Club — monorepo

Collaborative drawing game (exquisite corpse). Players draw one of three sections
(top/mid/bot) without seeing the others'; sections are assembled into complete
"corpses" shown in a gallery. The live site is a SvelteKit app reading and writing
the existing Firebase project (`exquisite-corpse-club`).

## Packages

| Package              | Name             | Role                                                                                                                                    |
| -------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/lexicons`  | `@ecc/lexicons`  | Valibot schemas + inferred TS types. Source of truth for all data shapes.                                                               |
| `packages/firestore` | `@ecc/firestore` | Firestore domains: `Sections`, `Corpses`, `Likes`, `Admin`, `Thumbs`, `Drawing`, `Integrity`, `Audit`. Server-only.                     |
| `packages/core`      | `@ecc/core`      | Canvas composition, thumb/OG rendering. No SvelteKit, Netlify or native canvas dependency.                                              |
| `packages/loom`      | `@ecc/loom`      | Loom index + backend for the atproto rebuild: tables, functions, client, fixtures. Replaces `@ecc/firestore` for new code. Server-only. |
| `apps/ecc`           | `@ecc/app`       | SvelteKit app. Routes, remote functions, UI, Netlify glue.                                                                              |
| `packages/scripts`   | `@ecc/scripts`   | One-off Firestore tooling (migrations, integrity, clone).                                                                               |

The atproto rewrite is frozen at tag `archive/atproto`; the 2020 Nuxt app at
`archive/firebase`. `packages/core` used to hold the atproto/Drizzle code — that
version is only on the tag.

## Commands

```bash
pnpm dev               # app + varlock secrets (needs ECC_FIXTURES=1 on the loom branch)
pnpm build             # lexicons → firestore + core → app
pnpm check             # type-check every package
pnpm lexicons:generate # regenerate atproto JSON from the Valibot schemas
```

Package scripts aren't proxied at the root; run them with `--filter`:

```bash
pnpm --filter @ecc/scripts integrity
pnpm --filter @ecc/core build
```

## Key conventions

- **Valibot** is the source of truth for shapes (Standard Schema compliant, so
  schemas pass straight to remote function validators).
- **Namespace exports** per package: `Sections.get()`, `Corpses.random()`,
  `Compose.stack()`, `Thumb.renderThumb()`, `Admin.signAdminToken()`. Packages
  export `export * as Sections from "./sections.js"` rather than loose functions.
- **errore** — errors are returned as values in `@ecc/firestore` and `@ecc/core`,
  defined next to the domain that raises them. At SvelteKit boundaries convert
  them: `if (result instanceof Sections.SectionNotFoundError) error(404, result.message)`.
- **Environment split** — `core`, `firestore` and `lexicons` never import
  `$app/*`, `@netlify/*` or a native module. `core` takes a canvas factory so the
  server can supply `@napi-rs/canvas` (see `apps/ecc/src/lib/server/canvas.ts`).
- **Svelte 5 runes** throughout: `$state`, `$derived`, `$effect`, `$props`,
  `$bindable`. Reactive modules use `.svelte.ts`.
- App-internal imports use `#lib/…` **with** the extension: `#lib/server/admin.ts`.
- **Build order matters**: packages ship compiled JS (`dist/`), not raw TS.
  `lexicons` → `firestore` + `core` → `app`.

## Secrets

Managed via varlock + 1Password. `apps/ecc/.env.schema` lists every variable
and its 1Password ref. Run `pnpm dev` (not `vite dev`) so varlock injects them.
Without Firebase credentials, `ECC_FIXTURES=1 pnpm dev` serves in-memory data.

## Docs

- `apps/ecc/AGENTS.md` — SvelteKit config, data flow, deploy.
- `packages/firestore/AGENTS.md` — domains, legacy drawing adapter, credentials.
- `packages/loom/AGENTS.md` — index tables, draw orchestration, loom asks, the `link:` dependency.
- `packages/core/AGENTS.md` — rendering split and exports.
- `packages/lexicons/AGENTS.md`, `packages/scripts/AGENTS.md`.
- `docs/plans/` — long-running plans with a "Resume here" section.
