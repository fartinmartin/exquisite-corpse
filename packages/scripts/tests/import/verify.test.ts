import { Collections } from "@ecc/core/server";
import { describe, expect, it } from "vite-plus/test";
import { Migrate } from "../../src/import/migrate.js";
import { Verify } from "../../src/import/verify.js";
import { APP, corpseId, sectionId, syntheticArchive } from "../support/archive.js";
import { fakePds } from "../support/fake-pds.js";
import { clubRepo, memoryClient } from "../support/repos.js";
import { drawSection } from "../support/draw.js";

const archive = syntheticArchive();

async function imported(only?: string[]) {
  const club = clubRepo();
  const { client } = await memoryClient(club);
  await Migrate.execute({
    archive,
    appDid: APP,
    client,
    write: true,
    confirmAccount: APP,
    pauseMs: 0,
    ...(only === undefined ? {} : { only }),
  });
  const deps = { client, appDid: APP, service: "https://pds.test", fetch: fakePds(club.repo) };
  return { club, client, deps };
}

const everything = { archive, sample: 100 };
const failing = (report: Verify.Report) =>
  report.checks.filter((entry) => !entry.ok).map((e) => e.name);

describe("Verify.verify", () => {
  it("verifies a full import, round-tripping every item of a big sample", async () => {
    const { deps } = await imported();
    const report = await Verify.verify(deps, everything);
    expect(failing(report)).toEqual([]);
    expect(report.ok).toBe(true);
    // 12 sections and 7 corpses all round-tripped
    expect(report.checks.filter((entry) => entry.name.startsWith("round trip"))).toHaveLength(19);
    expect(report.notWritten).toEqual([corpseId(53)]);
    expect(Verify.format(report).at(-1)).toBe("VERIFIED");
  });

  it("verifies a rehearsal against the same --only", async () => {
    const { deps } = await imported([corpseId(2)]);
    const report = await Verify.verify(deps, { archive, only: [corpseId(2)], sample: 10 });
    expect(failing(report)).toEqual([]);
    // against the whole archive the same repo is not verified: most items are missing
    const whole = await Verify.verify(deps, everything);
    expect(failing(whole)).toEqual(
      expect.arrayContaining([
        "sections in the index",
        "sections in the repo",
        "corpses in the repo",
      ]),
    );
  });

  it("counts a random sample of the size asked, repeatably with a seeded random", async () => {
    const { deps } = await imported();
    const run = (seed: number) => {
      let state = seed;
      return Verify.verify(deps, {
        archive,
        sample: 4,
        random: () => (state = (state * 48271) % 2147483647) / 2147483647,
      });
    };
    const first = await run(7);
    const names = (report: Verify.Report) =>
      report.checks.filter((entry) => entry.name.startsWith("round trip")).map((e) => e.name);
    expect(names(first)).toHaveLength(4);
    expect(names(await run(7))).toEqual(names(first));
  });

  it("fails when a record is gone from the repo", async () => {
    const { club, deps } = await imported();
    const index = club.repo.records.findIndex(
      (entry) =>
        entry.uri === `at://${APP}/${Collections.SECTION_COLLECTION}/${sectionId("top", 1)}`,
    );
    (club.repo.records as unknown[]).splice(index, 1);
    const report = await Verify.verify(deps, everything);
    expect(failing(report)).toContain("sections in the repo");
    expect(report.ok).toBe(false);
  });

  it("fails when a drawing blob is not the archive's drawing", async () => {
    const { club, deps } = await imported();
    const blob = club.repo.blobs[0]!;
    (blob as { data: Uint8Array }).data = new TextEncoder().encode(
      JSON.stringify({ width: 1, height: 1, version: "x", paths: [] }),
    );
    const report = await Verify.verify(deps, everything);
    expect(report.checks.some((e) => !e.ok && /drawing blob is not/.test(e.detail))).toBe(true);
  });

  it("fails when a legacy like count or hidden flag differs, and when audit rows are missing", async () => {
    const { client, deps } = await imported();
    await client.Import.state({
      uri: `at://${APP}/${Collections.SECTION_COLLECTION}/${sectionId("top", 3)}`,
      hidden: true,
      hiddenBy: APP,
      legacyLikes: 99,
    });
    const report = await Verify.verify(deps, everything);
    expect(failing(report)).toEqual(expect.arrayContaining(["legacy likes", "hidden flags"]));

    const fresh = await imported();
    const stripped = {
      ...fresh.deps,
      client: {
        ...fresh.client,
        Import: {
          ...fresh.client.Import,
          snapshot: async () => ({ ...(await fresh.client.Import.snapshot()), audit: [] }),
        },
      },
    };
    expect(failing(await Verify.verify(stripped, everything))).toContain("audit log");
  });

  it("says what is in the index that the archive does not account for", async () => {
    const { club, client, deps } = await imported();
    const draw = await drawSection(client, APP, {
      type: "top",
      title: "drawn on the new site",
      artist: "Late",
      drawingJson: JSON.stringify({ width: 1, height: 1, version: "2", paths: [] }),
    });
    expect(draw.section.did).toBe(APP);
    const report = await Verify.verify(deps, everything);
    expect(report.ok).toBe(true);
    expect(report.extras).toMatchObject({ sections: 1, corpses: 1 });
    expect(
      club.repo.records.some((entry) => entry.collection === Collections.CORPSE_COLLECTION),
    ).toBe(true);
  });
});
