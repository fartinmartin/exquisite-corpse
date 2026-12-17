import { Collections } from "@ecc/core/server";
import { describe, expect, it } from "vite-plus/test";
import { Config } from "../../src/import/config.js";
import { Migrate } from "../../src/import/migrate.js";
import { Undo } from "../../src/import/undo.js";
import { APP, corpseId, sectionId, syntheticArchive } from "../support/archive.js";
import { clubRepo, memoryClient } from "../support/repos.js";

const archive = syntheticArchive();

async function rehearsed(only: string[]) {
  const club = clubRepo();
  const { client } = await memoryClient(club);
  await Migrate.execute({
    archive,
    appDid: APP,
    client,
    write: true,
    confirmAccount: APP,
    pauseMs: 0,
    only,
  });
  return { club, client };
}

const undo = (
  env: { client: Awaited<ReturnType<typeof rehearsed>>["client"] },
  options: Partial<Undo.Options> & { only: string[] },
) =>
  Undo.undo({
    archive,
    appDid: APP,
    client: env.client,
    write: true,
    confirmAccount: APP,
    ...options,
  });

const uris = (env: Awaited<ReturnType<typeof rehearsed>>) =>
  env.club.repo.records.map((record) => record.uri).sort();

describe("Undo.undo", () => {
  it("is a dry run until --write", async () => {
    const env = await rehearsed([corpseId(2)]);
    const before = uris(env);
    const results = await undo(env, { only: [corpseId(2)], write: false });
    expect(results.map((r) => r.outcome)).toEqual([
      "would-delete",
      "would-delete",
      "would-delete",
      "would-delete",
    ]);
    expect(uris(env)).toEqual(before);
  });

  it("deletes the rehearsal's records and index rows, and only those", async () => {
    const env = await rehearsed([corpseId(2)]);
    await Migrate.execute({
      archive,
      appDid: APP,
      client: env.client,
      write: true,
      confirmAccount: APP,
      pauseMs: 0,
      only: [corpseId(0)],
    });
    const results = await undo(env, { only: [corpseId(2)] });
    expect(results.filter((r) => r.outcome === "deleted")).toHaveLength(4);
    for (const gone of [
      `at://${APP}/${Collections.CORPSE_COLLECTION}/${corpseId(2)}`,
      `at://${APP}/${Collections.SECTION_COLLECTION}/${sectionId("top", 2)}`,
      `at://${APP}/${Collections.SECTION_COLLECTION}/${sectionId("mid", 2)}`,
      `at://${APP}/${Collections.SECTION_COLLECTION}/${sectionId("bot", 2)}`,
    ])
      expect(uris(env)).not.toContain(gone);
    // the other rehearsal item is untouched
    expect(uris(env)).toContain(`at://${APP}/${Collections.CORPSE_COLLECTION}/${corpseId(0)}`);
    expect((await env.client.Import.snapshot()).corpses).toHaveLength(1);
    // and an undo that finds nothing says so
    const again = await undo(env, { only: [corpseId(2)] });
    expect(again.every((r) => r.outcome === "absent")).toBe(true);
  });

  it("keeps a section another corpse still uses", async () => {
    // corpse 2 and the hidden-by-hand corpse 50 do not share, corpse 1 and 50 share top 1 / mid 1 / bot 1
    const env = await rehearsed([corpseId(1), corpseId(50)]);
    const results = await undo(env, { only: [corpseId(1)] });
    const kept = results.filter((r) => r.outcome === "kept");
    expect(kept.map((r) => r.id).sort()).toEqual(
      [sectionId("top", 1), sectionId("mid", 1), sectionId("bot", 1)].sort(),
    );
    expect(kept[0]!.detail).toContain(corpseId(50));
    expect(uris(env)).toContain(
      `at://${APP}/${Collections.SECTION_COLLECTION}/${sectionId("top", 1)}`,
    );
    expect(
      (await env.client.Corpses.detail(
        `at://${APP}/${Collections.CORPSE_COLLECTION}/${corpseId(50)}`,
        { includeHidden: true },
      ))!.panels.top.state,
    ).toBe("present");
  });

  it("needs --only, a short list and the account", async () => {
    const env = await rehearsed([corpseId(2)]);
    await expect(undo(env, { only: [] })).rejects.toThrow(Undo.UndoError);
    await expect(
      undo(env, { only: Array.from({ length: 21 }, (_, i) => `x${i}`) }),
    ).rejects.toThrow(/at most 20/);
    await expect(undo(env, { only: [corpseId(2)], confirmAccount: undefined })).rejects.toThrow(
      Config.ConfirmError,
    );
    expect(uris(env)).toHaveLength(4);
  });
});
