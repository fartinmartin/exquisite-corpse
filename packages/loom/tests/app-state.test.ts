import { describe, expect, it } from "vite-plus/test";
import {
  createClient,
  createMemoryBackend,
  fixtureDrawing,
  rebuildIndex,
  type MemoryBackend,
} from "../src/index.js";

const APP = "did:plc:appexquisitecorpse000000";
const ARTIST = "did:plc:artistexquisitecorpse00";
const LIKER = "did:plc:likerexquisitecorpse0000";
const ADMIN = "did:plc:adminexquisitecorpse000";
const PDS = "https://pds.test";

const drawing = (type: "top" | "mid" | "bot", seed: number) =>
  JSON.stringify(fixtureDrawing(type, seed));

/** A PDS in front of the memory repos: `listRecords` and `getBlob`, which is all a rebuild reads. */
function fakePds(env: MemoryBackend): typeof fetch {
  return async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.pathname.endsWith("com.atproto.repo.listRecords")) {
      const repo = env.repos.get(url.searchParams.get("repo") ?? "");
      const collection = url.searchParams.get("collection");
      const records = (repo?.records ?? [])
        .filter((entry) => entry.collection === collection)
        .map((entry) => ({ uri: entry.uri, cid: entry.cid, value: entry.record }));
      return Response.json({ records });
    }
    if (url.pathname.endsWith("com.atproto.sync.getBlob")) {
      const cid = url.searchParams.get("cid");
      for (const repo of env.repos.values()) {
        const blob = repo.blobs.find((entry) => entry.ref.ref.$link === cid);
        if (blob !== undefined) return new Response(blob.data);
      }
    }
    return new Response("not found", { status: 404 });
  };
}

/** What the record-derived tables hold, and what only this app knows, side by side. */
async function view(client: ReturnType<typeof createClient>) {
  const sections = (await client.Sections.list({ limit: 1000, includeHidden: true })).items;
  const corpses = (await client.Corpses.list({ limit: 1000, includeHidden: true })).items;
  const byUri = (a: { uri: string }, b: { uri: string }) => a.uri.localeCompare(b.uri);
  return {
    sections: sections.sort(byUri),
    corpses: corpses.sort(byUri),
    summaries: await client.Admin.summaries(),
    audit: await client.Admin.audit(100),
    artists: (await client.Admin.artists()).sort(),
    deleted: (await client.Admin.deleted()).sort(),
  };
}

async function count(env: MemoryBackend, table: string): Promise<number> {
  return env.store.transaction(async (tx) => (await tx.scan(table)).length).then((r) => r.result);
}

describe("app-only data survives a rebuild of the record-derived tables", () => {
  it("wipes sections, corpses and likes, rebuilds from the repos, and finds everything still applied", async () => {
    const env = await createMemoryBackend({
      appDid: APP,
      now: () => Date.parse("2026-12-12T00:00:00Z"),
    });
    const client = createClient(env.backend, { appDid: APP, random: () => 0.5 });

    // guests draw into the app repo; an artist draws into their own
    const guest = await client.Sections.draw(APP, {
      type: "top",
      title: "guest top",
      artist: "Gus",
      drawingJson: drawing("top", 1),
    });
    const hiddenOne = await client.Sections.draw(APP, {
      type: "mid",
      title: "to hide",
      artist: "Gus",
      drawingJson: drawing("mid", 2),
    });
    const bot = await client.Sections.draw(APP, {
      type: "bot",
      title: "guest bottom",
      artist: "",
      drawingJson: drawing("bot", 3),
    });
    const owned = await client.Sections.draw(ARTIST, {
      type: "mid",
      title: "artist middle",
      artist: "",
      drawingJson: drawing("mid", 4),
    });
    const adminDeleted = await client.Sections.draw(ARTIST, {
      type: "bot",
      title: "artist bottom, deleted by admin",
      artist: "",
      drawingJson: drawing("bot", 5),
    });
    await client.Likes.toggle(LIKER, guest.section.uri, guest.section.cid);

    // app-only data: moderation (with its cascade), legacy likes, a delete that leaves the record, the audit log
    const cascaded = await client.Admin.hide(ADMIN, "sections", hiddenOne.section.uri);
    expect(cascaded.length).toBeGreaterThan(0);
    await client.Admin.hide(ADMIN, "corpses", bot.corpse.uri);
    await env.store.transaction(async (tx) => {
      for (const [uri, legacyLikes] of [
        [guest.section.uri, 7],
        [owned.corpse.uri, 3],
      ] as const)
        await tx.put("itemState", { id: uri, uri, hidden: false, hiddenBy: "", legacyLikes });
    });
    expect(await client.Admin.remove(ADMIN, "sections", adminDeleted.section.uri)).toBe(true);

    const before = await view(client);
    expect(before.artists).toEqual([ARTIST, LIKER].sort());
    expect(before.summaries.hidden).toBeGreaterThan(1);
    expect(before.audit.length).toBeGreaterThanOrEqual(3);
    expect(before.deleted).toEqual([adminDeleted.section.uri]);
    const hiddenBefore = before.sections.filter((section) => section.hidden);
    expect(hiddenBefore.map((section) => section.uri)).toEqual([hiddenOne.section.uri]);
    expect(before.corpses.find((c) => c.uri === bot.corpse.uri)).toMatchObject({
      hidden: true,
      hiddenBy: ADMIN,
    });
    expect(before.sections.find((s) => s.uri === guest.section.uri)).toMatchObject({
      legacyLikes: 7,
      likes: 8,
    });

    // wipe exactly the record-derived tables
    await env.store.transaction(async (tx) => {
      for (const table of ["sections", "corpses", "likes"])
        for (const row of await tx.scan(table)) await tx.delete(table, row.id as string);
    });
    expect(await count(env, "sections")).toBe(0);
    expect(await count(env, "corpses")).toBe(0);
    expect(await count(env, "likes")).toBe(0);
    expect((await client.Sections.list({ includeHidden: true })).items).toEqual([]);
    expect(await count(env, "itemState")).toBeGreaterThan(0);
    expect((await client.Admin.audit(100)).length).toBe(before.audit.length);

    // rebuild from the repos: the app's, and the artist's and liker's over the fake PDS
    const report = await rebuildIndex({
      client,
      appDid: APP,
      appRepo: env.repos.get(APP)!,
      pdsFor: async () => PDS,
      fetch: fakePds(env),
    });
    expect(report.failed).toEqual([]);
    expect(report.sources.sort()).toEqual([APP, ARTIST, LIKER].sort());
    // the admin-deleted section's record is still in its owner's repo; the rebuild leaves it out
    expect(report.skipped.map((skip) => skip.uri)).toEqual([adminDeleted.section.uri]);

    // the same rows, with the same app-only data applied
    const after = await view(client);
    expect(after.sections).toHaveLength(4);
    expect(after.corpses).toHaveLength(5);
    expect(after).toEqual(before);
    expect(
      (await client.Sections.list({ limit: 1000 })).items.some(
        (s) => s.uri === hiddenOne.section.uri,
      ),
    ).toBe(false);
    expect((await client.Corpses.detail(bot.corpse.uri)) === null).toBe(true);
    expect(await client.Likes.state(guest.section.uri, LIKER)).toEqual({ likes: 8, liked: true });
  });

  it("keeps hidden and legacy likes across a rebuild into a store that was never populated", async () => {
    const source = await createMemoryBackend({ appDid: APP });
    const sourceClient = createClient(source.backend, { appDid: APP });
    const { section } = await sourceClient.Sections.draw(APP, {
      type: "top",
      title: "kept",
      artist: "Gus",
      drawingJson: drawing("top", 6),
    });
    await sourceClient.Admin.hide(ADMIN, "sections", section.uri);

    // a new index whose app-only table already has the state (restored from a backup, say)
    const fresh = await createMemoryBackend({ appDid: APP, appRepo: source.repos.get(APP)! });
    await fresh.store.transaction(async (tx) => {
      await tx.put("itemState", {
        id: section.uri,
        uri: section.uri,
        hidden: true,
        hiddenBy: ADMIN,
        legacyLikes: 4,
      });
    });
    const client = createClient(fresh.backend, { appDid: APP });
    await rebuildIndex({
      client,
      appDid: APP,
      appRepo: source.repos.get(APP)!,
      pdsFor: async () => PDS,
      fetch: fakePds(source),
    });
    expect(await client.Sections.detail(section.uri)).toBeNull();
    expect(await client.Sections.detail(section.uri, true)).toMatchObject({
      hidden: true,
      hiddenBy: ADMIN,
      legacyLikes: 4,
    });
  });
});
