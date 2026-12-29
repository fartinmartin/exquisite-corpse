import { cidForBlob, cidForRecord } from "@loom-sdk/app/repo";
import { describe, expect, it } from "vite-plus/test";
import { Backend, Client, Fixtures } from "../src/server/index.js";
import type { CorpseWithPanels, SectionIndex } from "@ecc/lexicons";
import { drawSection } from "./support/draw.js";

const APP = "did:plc:appexquisitecorpse000000";
const ARTIST = "did:plc:artistexquisitecorpse00";
const ADMIN = "did:plc:adminexquisitecorpse000";
const NOW = Date.parse("2026-12-10T12:00:00.000Z");

async function setup(perType = 3) {
  const env = await Backend.createMemory({
    appDid: APP,
    now: () => NOW,
    random: () => 0.5,
  });
  await Fixtures.seed(env.store, { appDid: APP, perType, now: () => NOW });
  const client = Client.create(env.backend, { appDid: APP, random: () => 0.5 });
  return { ...env, client };
}

function drawing(type: "top" | "mid" | "bot"): string {
  return JSON.stringify(Fixtures.drawing(type, 11));
}

const repoNames = (repo: { records: readonly { uri: string; collection: string }[] } | undefined) =>
  (repo?.records ?? []).map((record) => record.uri);

describe("draws", () => {
  it("a guest draw publishes the section and corpse into the app repo", async () => {
    const { client, repos } = await setup();
    const { section, corpse } = await drawSection(client, APP, {
      type: "top",
      title: "guest hat",
      artist: "anon-a",
      drawingJson: drawing("top"),
    });

    expect(section.did).toBe(APP);
    expect(section.artist).toBe("anon-a");
    expect(corpse).not.toBeNull();
    expect(corpse!.did).toBe(APP);

    const appRepoNames = repoNames(repos.get(APP));
    expect(appRepoNames).toContain(section.uri);
    expect(appRepoNames).toContain(corpse!.uri);

    const records = repos.get(APP)!.records;
    const record = records.find((entry) => entry.uri === section.uri)!.record as {
      type: string;
      drawing: { mimeType: string };
    };
    expect(record.type).toBe("top");
    expect(record.drawing.mimeType).toBe("application/json");
  });

  it("a signed-in draw puts the section in the artist repo and the corpse in the app repo", async () => {
    const { client, repos } = await setup();
    const { section, corpse } = await drawSection(client, ARTIST, {
      type: "mid",
      title: "artist middle",
      artist: "",
      drawingJson: drawing("mid"),
    });

    expect(section.did).toBe(ARTIST);
    expect(corpse!.did).toBe(APP);
    expect(repoNames(repos.get(ARTIST))).toContain(section.uri);
    expect(repoNames(repos.get(ARTIST))).not.toContain(corpse!.uri);
    expect(repoNames(repos.get(APP))).toContain(corpse!.uri);
  });
});

describe("the memory backend", () => {
  it("is refused without fixtures, even with a app DID", () => {
    expect(() => Backend.assertMemoryBackendAllowed({ ECC_SERVICE_DID: APP })).toThrow(
      "ECC_FIXTURES=1",
    );
    expect(() => Backend.assertMemoryBackendAllowed({ ECC_FIXTURES: "1" })).not.toThrow();
  });
});

describe("the first draws", () => {
  it("fills the sections nobody has drawn yet with your own", async () => {
    const env = await Backend.createMemory({ appDid: APP });
    const client = Client.create(env.backend, { appDid: APP });

    const { section, corpse } = await drawSection(client, APP, {
      type: "mid",
      title: "first",
      artist: "anon-a",
      drawingJson: drawing("mid"),
    });

    const detail = (await client.Corpses.detail(corpse.uri))!;
    for (const type of ["top", "mid", "bot"] as const) {
      expect(detail.panels[type]).toMatchObject({ state: "present", ref: { uri: section.uri } });
    }
    expect(corpse.title).toBe("first first first");
  });
});

describe("siblings", () => {
  it("assembles the corpse from the sections shown while drawing and names it from their titles", async () => {
    const { client } = await setup(5);
    const shown = (await client.Sections.list({ limit: 100 })).items;
    const mid = shown.filter((item) => item.type === "mid").at(-1)!;
    const bot = shown.filter((item) => item.type === "bot").at(-1)!;

    const { corpse } = await drawSection(client, APP, {
      type: "top",
      title: "velvet",
      artist: "anon-a",
      drawingJson: drawing("top"),
      siblings: { mid: mid.uri, bot: bot.uri },
    });

    const detail = (await client.Corpses.detail(corpse!.uri)) as CorpseWithPanels;
    expect(detail.panels.mid.ref.uri).toBe(mid.uri);
    expect(detail.panels.bot.ref.uri).toBe(bot.uri);
    const [first, second, third] = corpse!.title.split(" ");
    expect(first).toBe("velvet");
    expect(mid.title.split(" ")).toContain(second);
    expect(bot.title.split(" ")).toContain(third);
  });

  it("refuses a sibling of the other section without saving anything", async () => {
    const { client } = await setup();
    const before = (await client.Sections.list({ limit: 100 })).items;
    const top = before.find((item) => item.type === "top")!;

    await expect(
      client.Sections.tryDraw(APP, {
        type: "bot",
        title: "x",
        artist: "",
        drawingJson: drawing("bot"),
        siblings: { mid: top.uri },
      }),
    ).resolves.toBeInstanceOf(Client.SiblingSectionError);
    expect((await client.Sections.list({ limit: 100 })).items).toHaveLength(before.length);
  });
});

describe("validation", () => {
  it("refuses a record its lexicon would reject, before anything is written", async () => {
    const { client, repos } = await setup();
    const before = repos.get(APP)!.records.length;
    await expect(
      drawSection(client, APP, {
        type: "top",
        title: "x".repeat(300),
        artist: "",
        drawingJson: drawing("top"),
      }),
    ).rejects.toThrow(/title/);
    expect(repos.get(APP)!.records.length).toBe(before);
  });
});

describe("drawing size", () => {
  it("refuses a drawing over 900 KB before uploading it", async () => {
    const { client, repos } = await setup();
    const big = Fixtures.drawing("top", 1);
    big.paths[0]!.points = Array.from({ length: 20_000 }, (_, i) => ({
      x: i,
      y: i,
      color: "#231f20",
      size: 5,
    }));
    const before = repos.get(APP)!.blobs.length;
    await expect(
      client.Sections.tryDraw(APP, {
        type: "top",
        title: "huge",
        artist: "",
        drawingJson: JSON.stringify(big),
      }),
    ).resolves.toBeInstanceOf(Client.DrawingTooLargeError);
    expect(repos.get(APP)!.blobs.length).toBe(before);
    await expect(
      drawSection(client, APP, {
        type: "top",
        title: "ok",
        artist: "",
        drawingJson: drawing("top"),
      }),
    ).resolves.toBeDefined();
  });
});

describe("deleting an artist's section", () => {
  const input = (drawn: ReturnType<typeof drawing>) => ({
    type: "mid" as const,
    title: "t",
    artist: "",
    drawingJson: drawn,
  });

  it("is remembered, so a rebuild does not bring the row back", async () => {
    const { client } = await setup();
    const { section } = await drawSection(client, ARTIST, input(drawing("mid")));
    await client.Admin.remove(ADMIN, "sections", section.uri);
    expect(await client.Sections.detail(section.uri, { includeHidden: true })).toBeNull();
    expect(await client.Admin.deleted()).toEqual([section.uri]);

    // Phase 6: the rebuild walks the artist's repo, where the record still is.
    const again = await client.Admin.ingestSection({
      did: ARTIST,
      rkey: section.rkey,
      cid: section.cid,
      type: "mid",
      title: "t",
      artist: "",
      drawingJson: drawing("mid"),
      createdAt: section.createdAt,
    });
    expect(again).toBe(false);
    expect(await client.Sections.detail(section.uri, { includeHidden: true })).toBeNull();
  });

  it("does not remember a app record, and a rebuild keeps hidden and likes", async () => {
    const { client } = await setup();
    const kept = (await client.Sections.list({ limit: 1 })).items[0]!;
    await client.Admin.hide(ADMIN, { collection: "sections", uri: kept.uri });
    await client.Admin.ingestSection({
      did: kept.did,
      rkey: kept.rkey,
      cid: kept.cid,
      type: kept.type,
      title: "renamed",
      artist: "",
      drawingJson: JSON.stringify(kept.drawing),
      createdAt: kept.createdAt,
    });
    const after = (await client.Sections.detail(kept.uri, { includeHidden: true }))!;
    expect(after.title).toBe("renamed");
    expect(after.hidden).toBe(true);
    expect(after.legacyLikes).toBe(kept.legacyLikes);

    const guest = await drawSection(client, APP, input(drawing("mid")));
    await client.Admin.remove(ADMIN, "sections", guest.section.uri);
    expect(await client.Admin.deleted()).toEqual([]);
  });
});

describe("the data check", () => {
  it("reports broken section refs and unused sections, with no section-to-corpse list to drift", async () => {
    const { client } = await setup();
    const check = await client.Admin.dataCheck();
    expect(check).not.toHaveProperty("featuredIn");
    expect(check.brokenPanels).toEqual([
      expect.objectContaining({
        type: "mid",
        problem: "missing",
        section: expect.stringContaining("fx-mid-gone"),
      }),
    ]);
    const all = (await client.Sections.list({ limit: 100, includeHidden: true })).items;
    expect(check.sections).toBe(all.length);
    expect(check.unused.length).toBeGreaterThan(0);
    expect(check.unused.length).toBeLessThan(all.length);
  });
});

describe("record keys and CIDs", () => {
  it("writes TID rkeys and the CIDs a PDS would compute", async () => {
    const { client, repos } = await setup();
    const draw = () =>
      drawSection(client, APP, {
        type: "top",
        title: "hat",
        artist: "",
        drawingJson: drawing("top"),
      });
    const first = await draw();
    const second = await draw();
    const like = await client.Likes.toggle(ARTIST, first.section.uri, first.section.cid);
    expect(like.liked).toBe(true);

    const records = [...repos.get(APP)!.records, ...repos.get(ARTIST)!.records];
    for (const entry of records) {
      expect(entry.uri.split("/").at(-1)).toMatch(/^[234567abcdefghij][234567a-z]{12}$/);
      expect(entry.cid).toBe(await cidForRecord(entry.record));
    }
    expect(second.section.rkey).not.toBe(first.section.rkey);
    expect(records.find((entry) => entry.uri === first.section.uri)!.cid).toBe(first.section.cid);

    const record = records.find((entry) => entry.uri === first.section.uri)!.record as {
      drawing: { ref: { $link: string } };
      createdAt: string;
    };
    expect(record.drawing.ref.$link).toBe(
      await cidForBlob(new TextEncoder().encode(drawing("top"))),
    );
    expect(record.createdAt).toBe(first.section.createdAt);
  });
});

describe("moderation", () => {
  it("hiding a section hides the corpses it is in, and unhiding brings them back", async () => {
    const { client, client: corpses } = await setup();
    const page = await corpses.Corpses.list({ limit: 1 });
    const corpse = page.items[0]!;
    const detail = (await corpses.Corpses.detail(corpse.uri)) as CorpseWithPanels;
    const sectionUri = detail.panels.top.section!.uri;

    const featured = await client.Corpses.forSection(sectionUri);
    const changed = await client.Admin.hide(ADMIN, { collection: "sections", uri: sectionUri });
    // The corpses only: the section itself isn't counted as part of its cascade.
    expect(changed.sort()).toEqual(featured.map((item) => item.uri).sort());
    expect(changed).toContain(corpse.uri);
    expect(await client.Corpses.detail(corpse.uri)).toBeNull();
    expect(await client.Corpses.detail(corpse.uri, { includeHidden: true })).not.toBeNull();

    await client.Admin.unhide(ADMIN, { collection: "sections", uri: sectionUri });
    expect(await client.Corpses.detail(corpse.uri)).not.toBeNull();

    const audit = await client.Admin.audit();
    expect(audit.some((row) => row.action === "hide" && row.did === ADMIN)).toBe(true);
  });

  it("delete removes only app records, never an artist's record", async () => {
    const { client, repos } = await setup();
    const drawn = await drawSection(client, ARTIST, {
      type: "bot",
      title: "artist bot",
      artist: "",
      drawingJson: drawing("bot"),
    });

    const removed = await client.Admin.remove(ADMIN, "sections", drawn.section.uri);
    expect(removed).toBe(true);
    expect(repoNames(repos.get(ARTIST))).toContain(drawn.section.uri);
    expect(await client.Sections.detail(drawn.section.uri, { includeHidden: true })).toBeNull();

    const guest = await drawSection(client, APP, {
      type: "bot",
      title: "guest bot",
      artist: "anon-b",
      drawingJson: drawing("bot"),
    });
    expect(repoNames(repos.get(APP))).toContain(guest.section.uri);
    await client.Admin.remove(ADMIN, "sections", guest.section.uri);
    expect(repoNames(repos.get(APP))).not.toContain(guest.section.uri);
  });
});

describe("hidden and deleted drawings", () => {
  const featured = async (client: Awaited<ReturnType<typeof setup>>["client"]) => {
    const corpse = (await client.Corpses.list({ limit: 1 })).items[0]!;
    const detail = (await client.Corpses.detail(corpse.uri))!;
    return { corpse, top: detail.panels.top.section! };
  };
  const keyOf = async (client: Awaited<ReturnType<typeof setup>>["client"], uri: string) =>
    (await client.Corpses.list({ limit: 100, includeHidden: true })).items.find(
      (item) => item.uri === uri,
    )!.panelKey;

  it("changes the corpse's image key when a section is deleted", async () => {
    const { client } = await setup();
    const { corpse, top } = await featured(client);

    await client.Admin.remove(ADMIN, "sections", top.uri);
    const key = await keyOf(client, corpse.uri);
    expect(key).not.toBe(corpse.panelKey);
    expect((await client.Corpses.detail(corpse.uri))!.panelKey).toBe(key);
  });

  it("never shows a hidden section to the public, even if its corpse is unhidden on its own", async () => {
    const { client } = await setup();
    const { corpse, top } = await featured(client);

    await client.Admin.hide(ADMIN, { collection: "sections", uri: top.uri });
    await client.Admin.unhide(ADMIN, { collection: "corpses", uri: corpse.uri });

    const detail = (await client.Corpses.detail(corpse.uri))!;
    expect(detail.panels.top).toEqual({ ref: expect.anything(), state: "missing" });
    expect(detail.panelKey).not.toBe(corpse.panelKey);
    expect(
      (await client.Corpses.detail(corpse.uri, { includeHidden: true }))!.panels.top.state,
    ).toBe("present");
    expect(await client.Corpses.make(top.uri)).toBeNull();
  });
});

describe("more by", () => {
  it("lists only the same guest's other sections, of any type", async () => {
    const { client } = await setup(10);
    const all = (await client.Sections.list({ limit: 100 })).items;
    const section = all.find((item) => item.artist === "anon-b")!;

    const more = await client.Sections.moreBy(section);
    expect(more.length).toBeGreaterThan(0);
    expect(more.every((item) => item.artist === "anon-b" && item.uri !== section.uri)).toBe(true);
    expect(new Set(more.map((item) => item.type)).size).toBeGreaterThan(1);
    expect(await client.Sections.moreBy(all.find((item) => item.artist === undefined)!)).toEqual(
      [],
    );
  });
});

describe("likes", () => {
  it("toggles a like record in the liker's repo", async () => {
    const { client, repos } = await setup();
    const section = (await client.Sections.list({ limit: 1 })).items[0]!;

    const liked = await client.Likes.toggle(ARTIST, section.uri, section.cid);
    expect(liked.liked).toBe(true);
    expect(
      repoNames(repos.get(ARTIST)).some((uri) => uri.includes("club.exquisitecorpse.like")),
    ).toBe(true);

    const unliked = await client.Likes.toggle(ARTIST, section.uri, section.cid);
    expect(unliked.liked).toBe(false);
    expect(
      repoNames(repos.get(ARTIST)).some((uri) => uri.includes("club.exquisitecorpse.like")),
    ).toBe(false);
  });

  it("unlikes a row written without loom's mirror marker", async () => {
    const { client, repos, store } = await setup();
    const section = (await client.Sections.list({ limit: 1 })).items[0]!;
    await client.Likes.toggle(ARTIST, section.uri, section.cid);
    // as rows written before `ctx.records` are
    await store.transaction(async (tx) => {
      for (const row of await tx.scan("likes")) {
        const { _loomIndex: _marker, ...plain } = row;
        await tx.put("likes", plain as typeof row & { id: string });
      }
    });

    const unliked = await client.Likes.toggle(ARTIST, section.uri, section.cid);
    expect(unliked.liked).toBe(false);
    expect((await client.Likes.state(section.uri, ARTIST)).liked).toBe(false);
    expect(repoNames(repos.get(ARTIST)).some((uri) => uri.includes("exquisitecorpse.like"))).toBe(
      false,
    );
  });

  it("adds legacy counts to like records", async () => {
    const { client } = await setup();
    const section = (await client.Sections.list({ limit: 1 })).items[0]!;

    const before = await client.Likes.state(section.uri, ARTIST);
    expect(before.likes).toBe(section.legacyLikes ?? 0);

    await client.Likes.toggle(ARTIST, section.uri, section.cid);
    const after = await client.Likes.state(section.uri, ARTIST);
    expect(after.likes).toBe((section.legacyLikes ?? 0) + 1);

    const reset = await client.Admin.resetLegacyLikes(ADMIN);
    expect(reset).toBeGreaterThan(0);
  });
});

describe("most liked", () => {
  it("ranks every match before paging, like records included", async () => {
    const { client } = await setup(8);
    const all = (await client.Sections.list({ limit: 100 })).items;
    // the oldest of the least liked: last page by date
    const target = [...all]
      .reverse()
      .find((item) => (item.legacyLikes ?? 0) === Math.min(...all.map((s) => s.legacyLikes ?? 0)))!;
    const most = Math.max(...all.map((item) => item.legacyLikes ?? 0));
    for (let index = 0; index <= most; index++) {
      await client.Likes.toggle(`did:plc:liker${index}`, target.uri, target.cid);
    }

    const first = await client.Sections.list({ sort: "likes", limit: 3 });
    expect(first.items[0]!.uri).toBe(target.uri);
    expect(first.items[0]!.likes).toBe((target.legacyLikes ?? 0) + most + 1);
    const second = await client.Sections.list({ sort: "likes", offset: 3, limit: 3 });
    expect(second.items[0]!.likes!).toBeLessThanOrEqual(first.items[2]!.likes!);
  });
});

describe("random", () => {
  it("reaches every visible corpse, not just the newest 100, and skips the one on screen", async () => {
    let next = 0.999;
    const env = await Backend.createMemory({ appDid: APP, random: () => next });
    await Fixtures.seed(env.store, { appDid: APP, perType: 150, now: () => NOW });
    const client = Client.create(env.backend, { appDid: APP });
    const all = (await client.Corpses.list({ limit: 1000 })).items;
    expect(all.length).toBeGreaterThan(100);

    const seen = new Set<string>();
    for (let index = 0; index < all.length; index++) {
      next = (index + 0.5) / all.length;
      seen.add((await client.Corpses.random())!.uri);
    }
    expect(seen.size).toBe(all.length);

    next = 0;
    const first = (await client.Corpses.random())!;
    expect((await client.Corpses.random({ excludeUri: first.uri }))!.uri).not.toBe(first.uri);
  });
});

describe("reads", () => {
  it("picks random visible siblings and never the hidden or excluded section", async () => {
    const { client, backend } = await setup();
    const visible = await client.Sections.list({ limit: 100 });
    const target = visible.items.find((item) => item.type === "top")!;

    for (let attempt = 0; attempt < 20; attempt++) {
      const sibling = (await backend.as({ did: APP as never }).call("randomSibling", {
        type: "mid",
        excludeUri: target.uri,
        includeHidden: false,
      })) as SectionIndex | null;
      expect(sibling).not.toBeNull();
      expect(sibling!.type).toBe("mid");
      expect(sibling!.uri).not.toBe(target.uri);
      expect(sibling!.hidden).toBe(false);
    }
  });

  it("pages without overlap and keeps hidden rows out of the public list", async () => {
    const { client } = await setup(4);
    const first = await client.Sections.list({ limit: 3 });
    const second = await client.Sections.list({ offset: 3, limit: 3 });

    expect(first.page).toBe(0);
    expect(second.page).toBe(1);
    expect(new Set([...first.items, ...second.items].map((item) => item.uri)).size).toBe(
      first.items.length + second.items.length,
    );
    expect(first.items.every((item) => !item.hidden)).toBe(true);

    const all = await client.Sections.list({ limit: 100, includeHidden: true });
    expect(all.items.some((item) => item.hidden)).toBe(true);
    expect(all.items.length).toBeGreaterThan(
      (await client.Sections.list({ limit: 100 })).items.length,
    );
  });

  it("keeps a corpse public with a tombstone when a panel is missing or changed", async () => {
    const { client, store } = await setup();
    const page = await client.Corpses.list({ limit: 100 });
    const broken = page.items.find((item) => item.title.includes("missing middle"))!;
    const detail = (await client.Corpses.detail(broken.uri)) as CorpseWithPanels;
    expect(detail.panels.mid.state).toBe("missing");
    expect(detail.panels.top.state).toBe("present");

    const top = detail.panels.top.section!;
    await store.transaction(async (tx) => {
      const row = await tx.get("sections", top.rkey);
      await tx.put("sections", {
        ...row!,
        cid: "bafyreichangedchangedchangedchangedchanged",
      } as never);
    });

    const changed = (await client.Corpses.detail(broken.uri)) as CorpseWithPanels;
    expect(changed.panels.top.state).toBe("changed");
    expect(changed.panels.top.section?.cid).toBe("bafyreichangedchangedchangedchangedchanged");
  });
});

describe("paging", () => {
  it("pages by date around hidden items without gaps or repeats", async () => {
    const { client } = await setup(10);
    const everything = (await client.Sections.list({ limit: 100 })).items;
    const all = (await client.Sections.list({ limit: 100, includeHidden: true })).items;
    await client.Admin.hide(ADMIN, { collection: "sections", uri: everything[1]!.uri });
    await client.Admin.hide(ADMIN, { collection: "sections", uri: everything[2]!.uri });

    const visible = (await client.Sections.list({ limit: 100 })).items.map((item) => item.uri);
    expect(visible).toEqual(
      everything.filter((_, i) => i !== 1 && i !== 2).map((item) => item.uri),
    );

    const seen: string[] = [];
    for (let offset = 0; ; offset += 3) {
      const page = await client.Sections.list({ offset, limit: 3 });
      seen.push(...page.items.map((item) => item.uri));
      if (!page.hasMore) break;
    }
    expect(seen).toEqual(visible);

    const withHidden = (await client.Sections.list({ limit: 100, includeHidden: true })).items;
    expect(withHidden.map((item) => item.uri)).toEqual(all.map((item) => item.uri));
  });
});
