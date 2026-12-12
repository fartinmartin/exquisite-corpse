# @ecc/scripts — one-off tooling

Run manually, never as part of the app or a deploy. No build step: `tsx` runs the
TypeScript directly. Everything goes through `@ecc/firestore`, and the
package.json scripts wrap `varlock run --path ../../apps/ecc/` so credentials come from
1Password (except `convert:drawings`, which takes them from the environment).

Run from the repo root with `--filter`:

| Script             | Command                                                                  | What it does                                                                                                                                                |
| ------------------ | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `integrity`        | `pnpm --filter @ecc/scripts integrity`                                   | Read-only report of `featuredIn` mismatches (repairs happen in `/admin`).                                                                                   |
| `migrate:hidden`   | `… migrate:hidden` / `… migrate:hidden -- --write`                       | Adds `hidden: false` where missing. Dry run by default; idempotent. Run before and after deploying code that filters on `hidden`.                           |
| `convert:drawings` | `… convert:drawings` / `… -- --write [--backup] [--force] [--limit=100]` | Converts legacy (2020 Vue) drawings to canvas-paint `DrawingData`. Optional — reads convert on the fly. Skips docs over Firestore's 1 MiB unless `--force`. |
| `copy:database`    | `FIRESTORE_DATABASE_ID=ecc-staging … copy:database`                      | Copies every section and corpse from production into a named database. Refuses `(default)` as a target.                                                     |
| `indexes`          | `pnpm --filter @ecc/scripts indexes`                                     | Creates the composite indexes the public queries need. Additive; safe to re-run.                                                                            |

Set `FIRESTORE_DATABASE_ID` to target a named database (e.g. `ecc-staging`) on
any of them. Credentials and the credentials fallback order are described in
`packages/firestore/AGENTS.md`.
