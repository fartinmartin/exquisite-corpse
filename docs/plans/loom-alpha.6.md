# Deploying on loom alpha.6

**Status (2026-12-29):** built and tested against an unpublished local loom. Nothing is deployed and no hosted database has been looked at.

## Resume here

Publish loom alpha.6, move the `@loom-sdk/app` pins in `packages/core`, `packages/scripts` and `packages/lexicons`, refresh `pnpm-lock.yaml`, then run the check below before the first deploy.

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

## After deploying

The scheduled function logs one line a run: `flush: drain {…}; 0 outbox entries left; recovered …`. `drain "busy"` means another process held the lease; a killed run leaves it held for five minutes. It answers 500 when the drain failed, or scheduled a retry or dead-lettered a row. Scheduled functions run only for the published production deploy, so check it there or with **Run now** in the Netlify UI.
