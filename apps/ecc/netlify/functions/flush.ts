// Drains loom's durable outbox (L2): a serverless host has no long-lived
// process, so a cron does it. The backend is the same one the site serves
// (`openBackend`), over the same Postgres.
//
// Every minute: a publish that failed at commit time waits at most a minute
// for its retry, and an idle run is two cheap queries. Netlify's smallest
// schedule is one minute.
//
// NETLIFY ONLY RUNS SCHEDULED FUNCTIONS FOR THE PUBLISHED PRODUCTION DEPLOY of
// a site. They never run on branch deploys or deploy previews, so a preview's
// outbox is only drained by whatever else calls `flush()` on it (nothing does).
// Verify the cron on production, not on a preview.
//
// This file stays outside `src/` so SvelteKit's adapter does not touch it;
// Netlify picks it up from `netlify/functions` under the site's base directory.
import { Backend } from "@ecc/core/server";
import { openBackend } from "../../src/lib/server/loom-backend.ts";

/** A backend per warm instance, so a busy minute does not reconnect. */
let pending: ReturnType<typeof openBackend> | undefined;

export default async function flush(): Promise<Response> {
  if (Backend.databaseUrl(process.env) === undefined) {
    // The memory store has no durable outbox to drain.
    return Response.json({ flushed: false, reason: "no database configured" });
  }
  pending ??= openBackend("flush");
  const { backend } = await pending;

  await backend.flush();
  // Effects whose post-commit delivery failed sit in a journal; deliver them too (bounded passes).
  let recovered = { delivered: 0, failed: 0, remaining: 0 };
  for (let pass = 0; pass < 5; pass++) {
    const report = await backend.recoverEffects();
    recovered = {
      delivered: recovered.delivered + report.delivered,
      failed: report.failed,
      remaining: report.remaining,
    };
    if (!report.hasMore) break;
  }
  const outbox = (await backend.outbox()).length;
  console.log(
    `flush: ${outbox} outbox entries left; recovered ${recovered.delivered}, ${recovered.failed} failed, ${recovered.remaining} remaining`,
  );
  return Response.json({ flushed: true, outbox, recovered });
}

export const config = { schedule: "* * * * *" };
