# Deploying on loom alpha.6

**Status (2026-12-31):** on the published `0.1.0-alpha.7`: `pnpm build`, `pnpm ready` and the tests with Vivarium pass. The sign-in smoke test and `flush.ts` against PGlite over a socket were last run on 2026-12-30 against packed tarballs. Nothing is pushed or deployed and no hosted database has been looked at.

## Resume here

The pins and lockfile are on `0.1.0-alpha.7`. Build before `pnpm ready` (`pnpm build && pnpm ready`): `ready` type-checks before it builds, so a `dist` left from an older version fails it. Run the check below before the first deploy.

## Before deploying: the old outbox must be empty

alpha.6 replaces the `loom_outbox` table with `loom_publish_queue`. ECC declares no publish mapping, so `loom_outbox` should be empty or missing. Check each Postgres database a deploy will point at:

```sql
SELECT to_regclass('loom_outbox') AS old_outbox, to_regclass('loom_publish_queue') AS new_queue;
-- only if old_outbox is not null:
SELECT count(*) FROM loom_outbox;
```

Expect `old_outbox` to be null or the count to be `0`, and `new_queue` to be null.

If there are rows, find out what wrote them before going on. The first alpha.6 process to open the database (the site or the flush function) moves them into `loom_publish_queue` in one transaction, in order: live rows are published by the next drain, dead rows stay dead until replayed or discarded, and delivered rows are not pruned while a dead one exists. It refuses to merge two non-empty queues (`cannot order publishes from two non-empty outboxes`), counting delivered rows too, and the backend then fails to boot.

No alpha.5 deploy may keep writing to the same database. alpha.5 does not read `loom_publish_queue`, so drain it before rolling back.

## Before deploying: sign-in settings

- Session and binding cookie names are unchanged (`__Host-ecc_session`, `__Host-ecc_oauth_binding`), and so are the OAuth tables and their encryption, so existing loom sessions survive if `ECC_OAUTH_SECRET` is unchanged. The client id, redirect URI and scope are unchanged too.
- Whether cookies are `Secure` now comes from the origin of `ECC_OAUTH_REDIRECT_URI`, not from each request. Set both `ECC_OAUTH_CLIENT_ID` and `ECC_OAUTH_REDIRECT_URI`; without them the app is the loopback client with plain `ecc_session` cookies, which never signed anyone in on a deploy anyway.
- The redirect URI must be `https`, or `http` on a loopback host; anything else fails at boot.

## After deploying

The scheduled function logs one line a run: `flush: drain {…}; 0 outbox entries left; recovered …`. `drain "busy"` means another process held the lease; a killed run leaves it held for five minutes. It answers 500 when the drain failed, or scheduled a retry or dead-lettered a row. Scheduled functions run only for the published production deploy, so check it there or with **Run now** in the Netlify UI.
