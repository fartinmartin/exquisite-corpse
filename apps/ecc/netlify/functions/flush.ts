// Drains loom's publish queue (L2): a serverless host has no long-lived
// process, so a cron does it. The backend is the same one the site serves
// (`openBackend`), over the same Postgres.
//
// Every minute: a publish that failed at commit time waits at most a minute
// for its retry, and an idle run is a few cheap queries. Netlify's smallest
// schedule is one minute.
//
// NETLIFY ONLY RUNS SCHEDULED FUNCTIONS FOR THE PUBLISHED PRODUCTION DEPLOY of
// a site. They never run on branch deploys or deploy previews, so a preview's
// queue is only drained by whatever else drains it (nothing does).
// Verify the cron on production, not on a preview.
//
// This file stays outside `src/` so SvelteKit's adapter does not touch it;
// Netlify picks it up from `netlify/functions` under the site's base directory.
import { Backend, type DrainResult } from "@ecc/core/server";
import { openBackend } from "../../src/lib/server/loom-backend.ts";

// Netlify stops a scheduled function after 30 seconds
// (https://docs.netlify.com/build/functions/scheduled-functions/#limitations),
// and a killed drain leaves its five-minute lease behind. So a pass claims for
// 15 s and gives the row in hand 5 s more, leaving 10 s for boot and recovery.
const PASS_MS = 15_000;
const STOP_TIMEOUT_MS = 5_000;

/** A backend per warm instance, so a busy minute does not reconnect. */
let pending: ReturnType<typeof openBackend> | undefined;

export default async function flush(): Promise<Response> {
  if (Backend.databaseUrl(process.env) === undefined) {
    // The memory store has no durable outbox to drain.
    return Response.json({ flushed: false, reason: "no database configured" });
  }
  pending ??= openBackend("flush");
  const { backend, publishing } = await pending;
  if (publishing === undefined) throw new Error("the database backend has no publish queue");

  // `undefined` means another process holds the lease. Neither that nor a failed
  // drain may stop the journal below from being recovered.
  const drain: DrainResult | "busy" | "failed" = await publishing.queue
    .drain({
      repos: publishing.repos,
      passMs: PASS_MS,
      stopTimeoutMs: STOP_TIMEOUT_MS,
      onError: (error, entry) => console.error(`flush: queue write failed (${entry?.id})`, error),
      onOutcome: (outcome) => {
        if (outcome.state === "retry" || outcome.state === "dead")
          console.error(`flush: publish ${outcome.id} ${outcome.state}`, outcome.pds ?? "");
      },
    })
    .then(
      (result) => result ?? "busy",
      (error: unknown) => {
        console.error("flush: drain failed", error);
        return "failed";
      },
    );
  if (drain === "busy") console.warn("flush: drain skipped, another process holds the lease");
  const failed =
    drain === "failed" || (typeof drain === "object" && drain.retried + drain.dead > 0);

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
  // The counts only: `backend.outbox()` would read every row, delivered ones too.
  const { pending: waiting, retrying, inflight } = await publishing.queue.status({ limit: 1 });
  const outbox = waiting + retrying + inflight;
  console.log(
    `flush: drain ${JSON.stringify(drain)}; ${outbox} outbox entries left; recovered ${recovered.delivered}, ${recovered.failed} failed, ${recovered.remaining} remaining`,
  );
  return Response.json(
    { flushed: typeof drain === "object" && !failed, drain, outbox, recovered },
    { status: failed ? 500 : 200 },
  );
}

export const config = { schedule: "* * * * *" };
