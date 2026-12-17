import { Drawing } from "@ecc/firestore";
import { Collections, Pds } from "@ecc/core/server";
import { describe, expect, it } from "vite-plus/test";
import type { Archive } from "../../src/archive.js";
import { Budget } from "../../src/import/budget.js";
import { Config } from "../../src/import/config.js";
import { Migrate } from "../../src/import/migrate.js";
import { Plan } from "../../src/import/plan.js";
import { Run } from "../../src/import/run.js";
import {
  APP,
  GHOST,
  corpseId,
  fid,
  legacyDrawing,
  sectionId,
  syntheticArchive,
  withDelta,
} from "../support/archive.js";
import { fakePds } from "../support/fake-pds.js";
import { clubRepo, memoryClient, type ClubRepo } from "../support/repos.js";

const section = (id: string) => `at://${APP}/${Collections.SECTION_COLLECTION}/${id}`;
const corpse = (id: string) => `at://${APP}/${Collections.CORPSE_COLLECTION}/${id}`;

async function boot() {
  const club = clubRepo();
  const { client } = await memoryClient(club);
  return { club, client };
}

/** A write run, as the owner types it: the account confirmed, no pauses. */
function write(
  env: { client: Awaited<ReturnType<typeof boot>>["client"] },
  archive: Archive.Data,
  options: Partial<Migrate.Options> = {},
) {
  return Migrate.execute({
    archive,
    appDid: APP,
    client: env.client,
    write: true,
    confirmAccount: APP,
    pauseMs: 0,
    ...options,
  });
}

const recordsOf = (club: ClubRepo, collection: string) =>
  club.repo.records.filter((entry) => entry.collection === collection);

// 12 sections + 1 broken; 8 corpses; 5 audit entries
const archive = syntheticArchive();
const IMPORTABLE_SECTIONS = 12;
const IMPORTABLE_CORPSES = 6; // 4 + hidden-by-hand + the one with a gap; "broken one" tombstones; "all gone" is out

describe("a dry run", () => {
  it("changes nothing and says what it would do", async () => {
    const env = await boot();
    const report = await Migrate.execute({
      archive,
      appDid: APP,
      client: env.client,
      write: false,
    });

    expect(report.dryRun).toBe(true);
    expect(report.counts.section.created).toBe(IMPORTABLE_SECTIONS);
    expect(report.counts.corpse.created).toBe(IMPORTABLE_CORPSES + 1);
    expect(report.counts.audit.created).toBe(5);
    expect(env.club.repo.records).toEqual([]);
    expect(env.club.repo.blobs).toEqual([]);
    expect(env.club.attempts.publishes).toBe(0);
    expect((await env.client.Import.snapshot()).sections).toEqual([]);
  });

  it("is a dry run without --write, and cannot write offline", async () => {
    const report = await Migrate.execute({ archive, appDid: APP, write: false });
    expect(report.dryRun).toBe(true);
    expect(report.writes).toBeGreaterThan(0);
  });

  it("lists what it will not import, and why", async () => {
    const report = await Migrate.execute({ archive, appDid: APP, write: false });
    const skipped = report.results.filter((result) => result.outcome === "skipped");
    expect(skipped.map((result) => `${result.kind}:${result.id}`).sort()).toEqual(
      [`section:${fid("Sbroken", 0)}`, `corpse:${corpseId(53)}`].sort(),
    );
    expect(skipped.find((result) => result.kind === "section")!.detail).toMatch(
      /neither a legacy command map/,
    );
    expect(skipped.find((result) => result.kind === "corpse")!.detail).toMatch(
      /none of its sections can be imported/,
    );
  });
});

describe("a rehearsal with --only", () => {
  it("imports exactly the chosen corpse and its three sections", async () => {
    const env = await boot();
    const report = await write(env, archive, { only: [corpseId(2)] });

    expect(report.counts.section.created).toBe(3);
    expect(report.counts.corpse.created).toBe(1);
    expect(report.counts.audit.created).toBe(0);
    expect(env.club.repo.records.map((entry) => entry.uri).sort()).toEqual(
      [
        corpse(corpseId(2)),
        section(sectionId("top", 2)),
        section(sectionId("mid", 2)),
        section(sectionId("bot", 2)),
      ].sort(),
    );
    const snapshot = await env.client.Import.snapshot();
    expect(snapshot.sections).toHaveLength(3);
    expect(snapshot.audit).toEqual([]);
  });

  it("takes a single section id too", async () => {
    const env = await boot();
    await write(env, archive, { only: [sectionId("top", 0)] });
    expect(env.club.repo.records.map((entry) => entry.uri)).toEqual([section(sectionId("top", 0))]);
  });

  it("refuses an id that is not in the archive, before anything is written", async () => {
    const env = await boot();
    await expect(write(env, archive, { only: [corpseId(2), "nope"] })).rejects.toThrow(
      Plan.UnknownIdsError,
    );
    expect(env.club.repo.records).toEqual([]);
  });

  it("is undone by deleting the items and imports again", async () => {
    const env = await boot();
    await write(env, archive, { only: [corpseId(2)] });
    await env.client.Admin.remove(APP, "corpses", corpse(corpseId(2)));
    expect(recordsOf(env.club, Collections.CORPSE_COLLECTION)).toEqual([]);
    const again = await write(env, archive, { only: [corpseId(2)] });
    expect(again.counts.corpse.created).toBe(1);
  });
});

describe("the full import", () => {
  it("writes every record under its Firestore id, and the index agrees with a rebuild", async () => {
    const env = await boot();
    const report = await write(env, archive);

    expect(Run.exitCode(report)).toBe(0);
    expect(report.counts.section.created).toBe(IMPORTABLE_SECTIONS);
    expect(report.counts.corpse.created).toBe(IMPORTABLE_CORPSES + 1);
    expect(recordsOf(env.club, Collections.SECTION_COLLECTION)).toHaveLength(IMPORTABLE_SECTIONS);
    expect(recordsOf(env.club, Collections.CORPSE_COLLECTION)).toHaveLength(IMPORTABLE_CORPSES + 1);

    const detail = await env.client.Sections.detail(section(sectionId("top", 2)), {
      includeHidden: true,
    });
    expect(detail).toMatchObject({
      did: APP,
      rkey: sectionId("top", 2),
      artist: "Artist 2",
      title: "top thing 2",
      createdAt: archive.sections.find((s) => s.id === sectionId("top", 2))!.date,
      legacyLikes: 2,
    });
    // the legacy command map became canvas-paint data
    expect(detail!.drawing).toEqual(Drawing.toDrawingData(legacyDrawing(2) as never));

    // the index is what loom would rebuild from the repo
    const before = {
      sections: await env.client.Sections.list({ limit: 100, includeHidden: true }),
      corpses: await env.client.Corpses.list({ limit: 100, includeHidden: true }),
    };
    const rebuilt = await Pds.rebuildIndex({
      client: env.client,
      appDid: APP,
      appRepo: env.club.repo,
      pdsFor: async () => "https://pds.test",
      fetch: fakePds(env.club.repo),
    });
    expect(rebuilt).toMatchObject({ skipped: [], failed: [], removed: [] });
    expect({
      sections: await env.client.Sections.list({ limit: 100, includeHidden: true }),
      corpses: await env.client.Corpses.list({ limit: 100, includeHidden: true }),
    }).toEqual(before);
  });

  it("carries hidden flags, likes and the audit log", async () => {
    const env = await boot();
    await write(env, archive);

    // hidden by hand, and the corpse it took with it
    expect(await env.client.Sections.detail(section(sectionId("mid", 0)))).toBeNull();
    expect(
      await env.client.Sections.detail(section(sectionId("mid", 0)), { includeHidden: true }),
    ).toMatchObject({
      hidden: true,
      hiddenBy: APP,
    });
    expect(
      await env.client.Corpses.detail(corpse(corpseId(0)), { includeHidden: true }),
    ).toMatchObject({
      hidden: true,
      hiddenBy: `section:${section(sectionId("mid", 0))}`,
    });
    expect(
      await env.client.Corpses.detail(corpse(corpseId(50)), { includeHidden: true }),
    ).toMatchObject({
      hidden: true,
      hiddenBy: APP,
      legacyLikes: 1,
    });
    expect(await env.client.Corpses.detail(corpse(corpseId(3)))).toMatchObject({ legacyLikes: 6 });
    expect((await env.client.Admin.summaries()).likes).toBe(
      archive.sections.reduce((sum, s) => sum + s.likes, 0) -
        0 /* the broken section is not imported and has 0 */ +
        archive.corpses.filter((c) => c.id !== corpseId(53)).reduce((sum, c) => sum + c.likes, 0),
    );

    const audit = await env.client.Admin.audit(20);
    expect(audit.map((row) => row.id).sort()).toEqual(
      archive.adminActions.map((action) => `legacy-${action.id}`).sort(),
    );
    const hide = audit.find((row) => row.id === `legacy-${fid("A", 1)}`)!;
    expect(hide).toMatchObject({
      did: APP,
      at: "2020-07-01T09:00:00.000Z",
      action: "hide",
      collection: "sections",
    });
    expect(JSON.parse(hide.idsJson)).toEqual([section(sectionId("mid", 0))]);
    expect(JSON.parse(hide.cascadedJson)).toEqual([corpse(corpseId(0))]);
    const undone = audit.find((row) => row.id === `legacy-${fid("A", 2)}`)!;
    expect(undone.undoneBy).toBe(`legacy-${fid("A", 3)}`);
    // an id whose item is gone still names the collection the entry gave
    const deleted = audit.find((row) => row.id === `legacy-${fid("A", 5)}`)!;
    expect(JSON.parse(deleted.idsJson)).toEqual([section(GHOST)]);
  });
});

describe("a corpse whose section cannot be imported", () => {
  it("is written with a tombstone panel by default, and the site shows the gap", async () => {
    const env = await boot();
    const report = await write(env, archive);

    expect(report.tombstones.map((t) => `${t.corpse}:${t.type}`).sort()).toEqual(
      [`${corpseId(51)}:mid`, `${corpseId(52)}:bot`].sort(),
    );
    const gap = await env.client.Corpses.detail(corpse(corpseId(51)));
    expect(gap!.panels.mid.state).toBe("missing");
    expect(gap!.panels.top.state).toBe("present");
    expect(gap!.panels.bot.state).toBe("present");
    const broken = await env.client.Corpses.detail(corpse(corpseId(52)));
    expect(broken!.panels.bot.state).toBe("missing");
    // the data check lists them
    expect((await env.client.Admin.dataCheck()).brokenPanels.map((p) => p.corpse).sort()).toEqual(
      [corpse(corpseId(51)), corpse(corpseId(52))].sort(),
    );
  });

  it("is left out, and reported, with --missing-sections skip", async () => {
    const env = await boot();
    const report = await write(env, archive, { missingSections: "skip" });
    const skipped = report.results.filter((r) => r.kind === "corpse" && r.outcome === "skipped");
    expect(skipped.map((r) => r.id).sort()).toEqual(
      [corpseId(51), corpseId(52), corpseId(53)].sort(),
    );
    expect(report.tombstones).toEqual([]);
    expect(await env.client.Corpses.detail(corpse(corpseId(51)))).toBeNull();
    expect(skipped.find((r) => r.id === corpseId(51))!.detail).toMatch(/it is not in the archive/);
  });

  it("is never written with nothing to show", async () => {
    const env = await boot();
    await write(env, archive);
    expect(
      await env.client.Corpses.detail(corpse(corpseId(53)), { includeHidden: true }),
    ).toBeNull();
  });
});

describe("a re-run", () => {
  it("changes nothing: no record is written again", async () => {
    const env = await boot();
    await write(env, archive);
    const publishes = env.club.attempts.publishes;
    const records = env.club.repo.records.map((entry) => `${entry.uri}@${entry.cid}`).sort();
    const rows = await env.client.Import.snapshot();

    const again = await write(env, archive);
    expect(again.writes).toBe(0);
    expect(again.counts.section.unchanged).toBe(IMPORTABLE_SECTIONS);
    expect(again.counts.corpse.unchanged).toBe(IMPORTABLE_CORPSES + 1);
    expect(again.counts.audit.unchanged).toBe(5);
    expect(again.counts.section.created + again.counts.corpse.created).toBe(0);
    expect(env.club.attempts.publishes).toBe(publishes);
    expect(env.club.repo.records.map((entry) => `${entry.uri}@${entry.cid}`).sort()).toEqual(
      records,
    );
    expect(await env.client.Import.snapshot()).toEqual(rows);
  });

  it("imports only what is new when the archive has grown (the cutover delta)", async () => {
    const env = await boot();
    await write(env, archive);
    const publishes = env.club.attempts.publishes;

    const grown = withDelta(archive);
    const delta = await write(env, grown);
    expect(delta.counts.section.created).toBe(1);
    expect(delta.counts.corpse.created).toBe(1);
    // the like count and the hidden flag that changed on the live site, no record rewritten for them
    expect(delta.counts.section["state-updated"]).toBe(2);
    expect(env.club.attempts.publishes).toBe(publishes + 2);
    expect(await env.client.Sections.detail(section(sectionId("top", 0)))).toMatchObject({
      legacyLikes: 5,
    });
    expect(await env.client.Sections.detail(section(sectionId("bot", 1)))).toBeNull();
    expect(await env.client.Corpses.detail(corpse(fid("Cnew", 1)))).toMatchObject({
      title: "new corpse",
    });
  });
});

describe("the account guard", () => {
  it("refuses --write without --confirm-account, and with another account", async () => {
    const env = await boot();
    await expect(write(env, archive, { confirmAccount: undefined })).rejects.toThrow(
      Config.ConfirmError,
    );
    await expect(
      write(env, archive, { confirmAccount: "did:plc:someoneelse0000000000000" }),
    ).rejects.toThrow(/not the configured ECC_SERVICE_DID/);
    expect(env.club.attempts.publishes).toBe(0);
    expect(env.club.repo.records).toEqual([]);
  });

  it("checks the PDS session is the configured account's", () => {
    const token = (sub: string) =>
      `h.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.s`;
    expect(Config.tokenDid(token(APP))).toBe(APP);
    expect(() => Config.assertSession(token(APP), APP)).not.toThrow();
    expect(() => Config.assertSession(token("did:plc:other"), APP)).toThrow(/nothing was written/);
    expect(() => Config.assertSession("not a jwt", APP)).toThrow(Config.ConfirmError);
  });
});

describe("pacing and resuming", () => {
  it("stops cleanly on a rate limit and resumes with --skip-existing", async () => {
    const env = await boot();
    env.club.allow = 5;

    const first = await write(env, archive);
    expect(first.stopped).toBe("rate-limited");
    expect(Run.exitCode(first)).toBe(2);
    expect(first.writes).toBe(5);
    expect(first.counts.section["rate-limited"]).toBe(1);
    expect(first.counts.section["not-run"] + first.counts.corpse["not-run"]).toBeGreaterThan(0);
    expect(recordsOf(env.club, Collections.SECTION_COLLECTION)).toHaveLength(5);
    // no record was half written: the five are in the index too
    expect((await env.client.Import.snapshot()).sections).toHaveLength(5);

    env.club.allow = Number.POSITIVE_INFINITY;
    const resumed = await write(env, archive, { skipExisting: true });
    expect(resumed.stopped).toBeUndefined();
    expect(resumed.counts.section["skipped-existing"]).toBe(5);
    expect(resumed.counts.section.created).toBe(IMPORTABLE_SECTIONS - 5);
    expect(recordsOf(env.club, Collections.SECTION_COLLECTION)).toHaveLength(IMPORTABLE_SECTIONS);

    // a final plain run finds nothing left to do
    const done = await write(env, archive);
    expect(done.writes).toBe(0);
    expect(done.counts.corpse.unchanged).toBe(IMPORTABLE_CORPSES + 1);
  });

  it("pins corpses to the CIDs the repo gave, also when a resume skips their sections", async () => {
    const env = await boot();
    env.club.allow = 12; // every section, then the first corpse hits the limit
    await write(env, archive);
    env.club.allow = Number.POSITIVE_INFINITY;
    await write(env, archive, { skipExisting: true });
    const check = await env.client.Admin.dataCheck();
    expect(check.brokenPanels.map((panel) => panel.corpse).sort()).toEqual(
      [corpse(corpseId(51)), corpse(corpseId(52))].sort(),
    );
  });

  it("stops at --limit and at the write budget, and waits through the budget with --wait", async () => {
    const env = await boot();
    const limited = await write(env, archive, { limit: 3 });
    expect(limited.stopped).toBe("limit");
    expect(limited.writes).toBe(3);

    const budgeted = await write(env, archive, { skipExisting: true, budgetPerHour: 10 });
    expect(budgeted.stopped).toBe("budget");
    expect(Run.exitCode(budgeted)).toBe(2);
    expect(budgeted.writes).toBe(2); // 4 + 4 points; a third section would pass 10

    // a clock the test moves: --wait sleeps for the window instead of stopping
    let now = 0;
    const slept: number[] = [];
    const waited = await write(env, archive, {
      skipExisting: true,
      budgetPerHour: 10,
      wait: true,
      clock: {
        now: () => now,
        sleep: async (ms) => {
          slept.push(ms);
          now += ms;
        },
      },
    });
    expect(waited.stopped).toBeUndefined();
    expect(slept.length).toBeGreaterThan(0);
    expect(recordsOf(env.club, Collections.CORPSE_COLLECTION)).toHaveLength(IMPORTABLE_CORPSES + 1);
  });

  it("pauses between chunks", async () => {
    const env = await boot();
    const slept: number[] = [];
    await write(env, archive, {
      chunk: 5,
      pauseMs: 750,
      clock: { now: () => 0, sleep: async (ms) => void slept.push(ms) },
      budgetPerHour: 0,
    });
    // 12 + 7 PDS writes, a pause after every fifth
    expect(slept).toEqual([750, 750, 750]);
  });

  it("reports a failure, goes on, and exits nonzero", async () => {
    const env = await boot();
    const publish = env.club.repo.publish.bind(env.club.repo);
    let calls = 0;
    const flaky = {
      client: (
        await memoryClient({
          ...env.club,
          appRepo: new Proxy(env.club.repo, {
            get(target, property) {
              if (property === "publish")
                return async (...args: Parameters<typeof publish>) => {
                  calls += 1;
                  if (calls === 2) throw new Error("the PDS fell over");
                  return publish(...args);
                };
              return Reflect.get(target, property, target);
            },
          }),
        })
      ).client,
    };
    const report = await write(flaky, archive);
    expect(report.counts.section.failed).toBe(1);
    expect(Run.exitCode(report)).toBe(1);
    // the corpses that need the failed section wait for a re-run instead of getting a tombstone
    const waiting = report.results.filter(
      (r) =>
        r.kind === "corpse" && r.outcome === "skipped" && /failed to import/.test(r.detail ?? ""),
    );
    expect(waiting.length).toBeGreaterThan(0);
    expect(report.counts.section.created).toBe(IMPORTABLE_SECTIONS - 1);
  });
});

describe("the budget window", () => {
  it("frees points as the hour passes", () => {
    let now = 0;
    const budget = Budget.create({ perHour: 8, clock: { now: () => now, sleep: async () => {} } });
    expect(budget.msUntilAvailable(4)).toBe(0);
    budget.spend(4);
    budget.spend(4);
    expect(budget.msUntilAvailable(4)).toBe(3_600_000);
    now = 1_000_000;
    expect(budget.msUntilAvailable(4)).toBe(2_600_000);
    now = 3_600_000;
    expect(budget.msUntilAvailable(4)).toBe(0);
  });

  it("has no ceiling at 0", () => {
    const budget = Budget.create({ perHour: 0, clock: { now: () => 0, sleep: async () => {} } });
    budget.spend(1_000_000);
    expect(budget.msUntilAvailable(1_000_000)).toBe(0);
  });
});

describe("the environment", () => {
  const full = {
    ECC_DATABASE_URL: "postgres://x",
    ECC_SERVICE_DID: APP,
    ECC_SERVICE_PDS: "https://pds.test",
    ECC_SERVICE_HANDLE: "club.test",
    ECC_SERVICE_PASSWORD: "secret",
  };

  it("names every variable that is missing, and never a value", () => {
    expect(() => Config.read({}, "write")).toThrow(
      "missing in the environment: ECC_DATABASE_URL (or NETLIFY_DB_URL), ECC_SERVICE_DID, ECC_SERVICE_PDS, ECC_SERVICE_HANDLE (or ECC_SERVICE_IDENTIFIER), ECC_SERVICE_PASSWORD",
    );
    expect(() => Config.read({ ...full, ECC_SERVICE_PASSWORD: undefined }, "write")).toThrow(
      "missing in the environment: ECC_SERVICE_PASSWORD",
    );
    expect(() => Config.read({ ...full, ECC_SERVICE_PASSWORD: undefined }, "index")).not.toThrow();
    expect(() =>
      Config.read(
        { ...full, NETLIFY_DB_URL: "postgres://y", ECC_DATABASE_URL: undefined },
        "write",
      ),
    ).not.toThrow();
  });

  it("refuses sample data and a name that is not a DID", () => {
    expect(() => Config.read({ ...full, ECC_FIXTURES: "1" }, "write")).toThrow(/sample data/);
    expect(() => Config.read({ ...full, ECC_SERVICE_DID: "club.test" }, "write")).toThrow(
      /not a DID/,
    );
    try {
      Config.read({ ...full, ECC_SERVICE_DID: "club.test" }, "write");
    } catch (error) {
      expect(String(error)).not.toContain("secret");
    }
  });
});
