import {
  createClient,
  createPostgresBackend,
  CORPSE_COLLECTION,
  SECTION_COLLECTION,
  type LoomClient,
} from "@ecc/core/server";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { Migrate } from "../../src/import/migrate.js";
import { APP, syntheticArchive, withDelta } from "../support/archive.js";
import { openPglite } from "../support/pglite.js";
import { clubRepo } from "../support/repos.js";

const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const database of open.splice(0)) await database.close();
});

/** The index on a real Postgres engine (PGlite), the way the import boots it on Neon. */
async function boot(database?: Awaited<ReturnType<typeof openPglite>>) {
  const pg = database ?? (await openPglite());
  if (database === undefined) open.push(pg);
  const club = clubRepo();
  const env = await createPostgresBackend({
    appDid: APP,
    db: pg.db,
    auth: { authenticate: async () => ({ did: APP as never }) },
    personal: {
      forActor: () => {
        throw new Error("the import writes only the club repo");
      },
      forRead: () => {
        throw new Error("the import writes only the club repo");
      },
    },
    appRepo: club.appRepo,
  });
  return { pg, club, client: createClient(env.backend, { appDid: APP }) as LoomClient };
}

const run = (env: Awaited<ReturnType<typeof boot>>, archive = syntheticArchive()) =>
  Migrate.execute({
    archive,
    appDid: APP,
    client: env.client,
    write: true,
    confirmAccount: APP,
    pauseMs: 0,
  });

describe("the import on Postgres (PGlite)", () => {
  it("imports, is idempotent, and a second process sees the same index", async () => {
    const env = await boot();
    const first = await run(env);
    expect(first.counts.section.created).toBe(12);
    expect(first.counts.corpse.created).toBe(7);
    expect(first.counts.audit.created).toBe(5);
    expect(env.club.repo.records.filter((r) => r.collection === SECTION_COLLECTION)).toHaveLength(
      12,
    );
    expect(env.club.repo.records.filter((r) => r.collection === CORPSE_COLLECTION)).toHaveLength(7);

    const again = await run(env);
    expect(again.writes).toBe(0);
    expect(again.counts.section.unchanged).toBe(12);

    // a cold start on another instance reads the same rows
    const second = await boot(env.pg);
    expect(await second.client.Import.snapshot()).toEqual(await env.client.Import.snapshot());
    const summary = await second.client.Admin.summaries();
    expect(summary).toMatchObject({ sections: 12, corpses: 7 });
  });

  it("imports only the delta when the archive grows", async () => {
    const env = await boot();
    await run(env);
    const publishes = env.club.attempts.publishes;
    const delta = await run(env, withDelta(syntheticArchive()));
    expect(delta.counts.section.created).toBe(1);
    expect(delta.counts.corpse.created).toBe(1);
    expect(env.club.attempts.publishes).toBe(publishes + 2);
  });
});
