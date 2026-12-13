# @ecc/scripts — one-off tooling

Run manually, never as part of the app or a deploy. No build step: `tsx` runs the
TypeScript directly. Firestore exports use `@ecc/firestore`; migration and verification use `@ecc/core/server`. The
package.json scripts wrap `varlock run --path ../../apps/ecc/` so credentials come from
1Password (except `convert:drawings`, which takes them from the environment).

Run from the repo root with `--filter`:

| Script             | Command                                                                  | What it does                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `export:firestore` | `pnpm --filter @ecc/scripts export:firestore [-- --out <path>]`          | Read-only export of sections, corpses and admin actions to one JSON archive outside git (Phase 8, stage 1).                                                 |
| `migrate:loom`     | `… migrate:loom -- --archive <file> [--write --confirm-account <did>]`   | Imports an archive into the club repo and the loom index. Dry run unless `--write`; idempotent; resumable. See `docs/plans/phase-8-import-runbook.md`.      |
| `verify:import`    | `… verify:import -- --archive <file>`                                    | Compares the archive with the index and the repo and round-trips a sample. Read-only.                                                                       |
| `integrity`        | `pnpm --filter @ecc/scripts integrity`                                   | Read-only report of `featuredIn` mismatches (repairs happen in `/admin`).                                                                                   |
| `migrate:hidden`   | `… migrate:hidden` / `… migrate:hidden -- --write`                       | Adds `hidden: false` where missing. Dry run by default; idempotent. Run before and after deploying code that filters on `hidden`.                           |
| `convert:drawings` | `… convert:drawings` / `… -- --write [--backup] [--force] [--limit=100]` | Converts legacy (2020 Vue) drawings to canvas-paint `DrawingData`. Optional — reads convert on the fly. Skips docs over Firestore's 1 MiB unless `--force`. |
| `copy:database`    | `FIRESTORE_DATABASE_ID=ecc-staging … copy:database`                      | Copies every section and corpse from production into a named database. Refuses `(default)` as a target.                                                     |
| `indexes`          | `pnpm --filter @ecc/scripts indexes`                                     | Creates the composite indexes the public queries need. Additive; safe to re-run.                                                                            |

`migrate:loom` and `verify:import` read the archive and talk to the loom index (Postgres) and the club PDS; they need no Firestore credentials. Their logic lives in `src/import/` (one domain per file: `Convert`, `Plan`, `Run`, `Budget`, `Config`, `Boot`, `Migrate`, `Undo`, `Verify`), the archive format in `src/archive.ts`. `pnpm --filter @ecc/scripts check` type-checks the package and `pnpm --filter @ecc/scripts test` runs its tests (they use the built `@ecc/core/server` and `@ecc/firestore`: run `pnpm build` first; the Vivarium test skips without `VIVARIUM_URL`).

Set `FIRESTORE_DATABASE_ID` to target a named database (e.g. `ecc-staging`) on
any of them. Credentials and the credentials fallback order are described in
`packages/firestore/AGENTS.md`.
