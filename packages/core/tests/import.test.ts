import { atprotoNetwork } from "@loom-sdk/app";
import { describe, expect, it } from "vite-plus/test";
import { Backend, Client, Fixtures, Pds, Records } from "../src/server/index.js";
import { fakePds } from "./support/fake-pds.js";

const APP = "did:plc:appexquisitecorpse000000";
const ARTIST = "did:plc:artistexquisitecorpse00";

async function setup() {
  const env = await Backend.createMemory({ appDid: APP });
  const client = Client.create(env.backend, { appDid: APP });
  return { ...env, client };
}

const drawingJson = JSON.stringify(Fixtures.drawing("top", 3));
const base = {
  rkey: "legacyA",
  type: "top",
  title: "old hat",
  artist: "Gus",
  drawingJson,
  createdAt: "2020-05-01T10:00:00.000Z",
  hidden: false,
  hiddenBy: "",
  legacyLikes: 0,
};

describe("import mutations", () => {
  it("put the record under the given rkey and are idempotent", async () => {
    const { client, repos } = await setup();
    const first = await client.Import.section({ ...base, legacyLikes: 4 });
    expect(first).toMatchObject({ uri: `at://${APP}/club.exquisitecorpse.section/legacyA` });
    expect(first.created).toBe(true);

    const again = await client.Import.section({ ...base, legacyLikes: 4 });
    expect(again).toMatchObject({ uri: first.uri, cid: first.cid, created: false });
    expect(await client.Sections.list({ includeHidden: true })).toMatchObject({
      items: [{ rkey: "legacyA", artist: "Gus", legacyLikes: 4 }],
    });
    expect(repos.of(APP).records.filter((record) => record.uri === first.uri)).toHaveLength(1);
  });

  it("computes the CID the repo answers with", async () => {
    const { client } = await setup();
    const written = await client.Import.section(base);
    const expected = await Records.expectedSectionCid(
      { type: "top", title: base.title, artist: base.artist, createdAt: base.createdAt },
      new TextEncoder().encode(JSON.stringify(JSON.parse(drawingJson))),
    );
    expect(written.cid).toBe(expected);

    const refs = { uri: written.uri, cid: written.cid };
    const corpse = await client.Import.corpse({
      rkey: "legacyC",
      title: "old corpse",
      createdAt: base.createdAt,
      topUri: refs.uri,
      topCid: refs.cid,
      midUri: refs.uri,
      midCid: refs.cid,
      botUri: refs.uri,
      botCid: refs.cid,
      hidden: false,
      hiddenBy: "",
      legacyLikes: 0,
    });
    expect(corpse.cid).toBe(
      await Records.expectedCorpseCid({
        title: "old corpse",
        createdAt: base.createdAt,
        top: refs,
        mid: refs,
        bot: refs,
      }),
    );
  });

  it("expands compact blobs both on import and when rebuilding an empty index", async () => {
    const { client, repos } = await setup();
    const blob = JSON.stringify({
      encoding: "ecc-legacy-v1",
      width: 544,
      height: 181,
      commands: [["fill", [[10, 12, "#fedc00", 8]]]],
    });
    const section = await client.Import.section({ ...base, drawingJson: blob });
    const before = await client.Sections.detail(section.uri, { includeHidden: true });
    expect(before?.drawing.paths[0]).toEqual({
      mode: "fill",
      cap: "round",
      join: "round",
      tolerance: 50,
      points: [{ x: 10, y: 12, color: "#fedc00", size: 8 }],
    });
    const fresh = await setup();
    const report = await Pds.rebuildIndex({
      client: fresh.client,
      appDid: APP,
      appRepo: repos.of(APP),
      pdsFor: async () => "https://pds.test",
      network: atprotoNetwork({ fetch: fakePds({ repos }) }),
    });
    expect(report).toMatchObject({ sections: 1, failed: [] });
    expect(await fresh.client.Sections.detail(section.uri, { includeHidden: true })).toEqual(
      before,
    );
  });

  it("agree with what a rebuild from the repo would index", async () => {
    const { client, repos } = await setup();
    const section = await client.Import.section({ ...base, hidden: true, hiddenBy: APP });
    const before = await client.Sections.detail(section.uri, { includeHidden: true });
    await client.Import.corpse({
      rkey: "legacyC",
      title: "c",
      createdAt: base.createdAt,
      topUri: section.uri,
      topCid: section.cid,
      midUri: section.uri,
      midCid: section.cid,
      botUri: section.uri,
      botCid: section.cid,
      hidden: false,
      hiddenBy: "",
      legacyLikes: 0,
    });
    const report = await Pds.rebuildIndex({
      client,
      appDid: APP,
      appRepo: repos.of(APP),
      pdsFor: async () => "https://pds.test",
      network: atprotoNetwork({ fetch: fakePds({ repos }) }),
    });
    expect(report).toMatchObject({ sections: 1, corpses: 1, skipped: [], failed: [] });
    expect(await client.Sections.detail(section.uri, { includeHidden: true })).toEqual(before);
  });

  it("refuse anyone but the app", async () => {
    const { backend } = await setup();
    await expect(
      backend.as({ did: ARTIST as never }).call("importSection", base),
    ).rejects.toThrow();
  });

  it("upsert an audit entry under its fixed id, keeping its time", async () => {
    const { client } = await setup();
    const entry = {
      id: "legacy-a1",
      did: APP,
      at: "2020-06-01T00:00:00.000Z",
      action: "hide",
      collection: "sections",
      idsJson: "[]",
      cascadedJson: "[]",
      detail: "",
      undoneBy: "",
      undoes: "",
    };
    expect(await client.Import.audit(entry)).toBe(true);
    expect(await client.Import.audit({ ...entry, undoneBy: "legacy-a2" })).toBe(false);
    const audit = await client.Admin.audit(10);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ id: "legacy-a1", at: entry.at, undoneBy: "legacy-a2" });
  });
});
