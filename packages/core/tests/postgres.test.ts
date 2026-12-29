import { postgresOAuthStores, type Did, type RepoResolver } from "@loom-sdk/app";
import { createMemoryRepo, type MemoryRepo } from "@loom-sdk/app/adapters";
import { assertValidRecordWrite } from "@loom-sdk/app/lexicons";
import { cidForBlob, cidForRecord } from "@loom-sdk/app/repo";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { Backend, Client, Fixtures, OAuth, Pds } from "../src/server/index.js";
import { fakePds } from "./support/fake-pds.js";
import { openPglite } from "./support/pglite.js";
import { drawSection } from "./support/draw.js";

const APP = "did:plc:appexquisitecorpse000000";
const ARTIST = "did:plc:artistexquisitecorpse00";
const ADMIN = "did:plc:adminexquisitecorpse000";

const drawing = (type: "top" | "mid" | "bot", seed: number) =>
  JSON.stringify(Fixtures.drawing(type, seed));

/** Repos stand in for the PDSs: the index is the part under test, and it is on Postgres. */
function repos() {
  const map = new Map<string, MemoryRepo>();
  const repoFor = (did: string): MemoryRepo => {
    let repo = map.get(did);
    if (repo === undefined) {
      repo = createMemoryRepo(did as Did, {
        cid: cidForRecord,
        blobCid: cidForBlob,
        validateRecord: assertValidRecordWrite,
      });
      map.set(did, repo);
    }
    return repo;
  };
  const personal: RepoResolver = {
    forActor: (actor) => repoFor(actor.did),
    forRead: (_actor, repo) => repoFor(repo),
  };
  return { map, appRepo: repoFor(APP), personal };
}

const open: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const database of open.splice(0)) await database.close();
});

async function setup(database?: Awaited<ReturnType<typeof openPglite>>) {
  const pg = database ?? (await openPglite());
  if (database === undefined) open.push(pg);
  const stores = repos();
  const oauth = OAuth.create({
    ...OAuth.configFromEnv({}),
    db: pg.db,
    secret: "a test secret, not used anywhere",
  });
  const env = await Backend.createPostgres({
    appDid: APP,
    db: pg.db,
    auth: oauth,
    personal: stores.personal,
    appRepo: stores.appRepo,
  });
  return { pg, stores, oauth, env, client: Client.create(env.backend, { appDid: APP }) };
}

describe("the app on Postgres (PGlite: a real Postgres engine, in process)", () => {
  it("runs the core flows: guest draw, signed-in draw, like and unlike", async () => {
    const { client, stores } = await setup();

    const guest = await drawSection(client, APP, {
      type: "top",
      title: "guest top",
      artist: "Gus",
      drawingJson: drawing("top", 1),
    });
    expect(guest.section.did).toBe(APP);
    expect(guest.corpse.did).toBe(APP);

    const signedIn = await drawSection(client, ARTIST, {
      type: "mid",
      title: "artist middle",
      artist: "",
      drawingJson: drawing("mid", 2),
    });
    expect(signedIn.section.did).toBe(ARTIST);
    expect(signedIn.corpse.did).toBe(APP);
    expect(stores.map.get(ARTIST)!.records.map((r) => r.uri)).toContain(signedIn.section.uri);
    expect(await client.Admin.artists()).toEqual([ARTIST]);

    const liked = await client.Likes.toggle(ARTIST, guest.section.uri, guest.section.cid);
    expect(liked).toEqual({ likes: 1, liked: true });
    expect(await client.Likes.toggle(ARTIST, guest.section.uri, guest.section.cid)).toEqual({
      likes: 0,
      liked: false,
    });

    const gallery = await client.Corpses.list({ limit: 10 });
    expect(gallery.items.map((item) => item.uri)).toEqual(
      expect.arrayContaining([guest.corpse.uri, signedIn.corpse.uri]),
    );
    expect(await client.Corpses.random()).not.toBeNull();
  });

  it("keeps hidden through a wipe and rebuild of the record tables", async () => {
    const { client, stores, env } = await setup();
    const guest = await drawSection(client, APP, {
      type: "top",
      title: "guest top",
      artist: "Gus",
      drawingJson: drawing("top", 1),
    });
    const cascade = await client.Admin.hide(ADMIN, {
      collection: "sections",
      uri: guest.section.uri,
    });
    expect(cascade).toContain(guest.corpse.uri);
    await env.store.transaction(async (tx) => {
      await tx.put("itemState", {
        id: guest.corpse.uri,
        uri: guest.corpse.uri,
        hidden: true,
        hiddenBy: `section:${guest.section.uri}`,
        legacyLikes: 9,
      });
    });

    await env.store.transaction(async (tx) => {
      for (const table of ["sections", "corpses", "likes"])
        for (const row of await tx.scan(table)) await tx.delete(table, row.id as string);
    });
    expect((await client.Sections.list({ includeHidden: true })).items).toEqual([]);

    const report = await Pds.rebuildIndex({
      client,
      appDid: APP,
      appRepo: stores.appRepo,
      pdsFor: async () => "https://pds.test",
      fetch: fakePds({ repos: stores.map }),
    });
    expect(report.failed).toEqual([]);
    expect(report.sections).toBe(1);
    expect(await client.Sections.detail(guest.section.uri)).toBeNull();
    expect(await client.Sections.detail(guest.section.uri, { includeHidden: true })).toMatchObject({
      hidden: true,
      hiddenBy: ADMIN,
    });
    expect(await client.Corpses.detail(guest.corpse.uri, { includeHidden: true })).toMatchObject({
      hidden: true,
      legacyLikes: 9,
    });
    expect((await client.Corpses.list({ limit: 10 })).items).toEqual([]);
    expect((await client.Admin.audit(10)).map((entry) => entry.action)).toEqual(["hide"]);
  });

  it("is durable: a second backend over the same database sees the first one's rows", async () => {
    const first = await setup();
    const { section } = await drawSection(first.client, APP, {
      type: "bot",
      title: "outlives the instance",
      artist: "Gus",
      drawingJson: drawing("bot", 3),
    });
    await first.client.Admin.hide(ADMIN, { collection: "sections", uri: section.uri });

    // a cold start on another function instance: new backend, same database
    const second = await setup(first.pg);
    expect(await second.client.Sections.detail(section.uri)).toBeNull();
    expect(await second.client.Sections.detail(section.uri, { includeHidden: true })).toMatchObject(
      {
        title: "outlives the instance",
        hidden: true,
      },
    );
    expect((await second.client.Admin.audit(10)).length).toBe(1);
  });

  it("flushes the outbox the scheduled function drains", async () => {
    const { env } = await setup();
    await env.backend.flush();
    expect(await env.backend.outbox()).toEqual([]);
    expect(await env.backend.recoverEffects()).toMatchObject({ failed: 0, hasMore: false });
  });

  it("shares one pool wrapper between the index and the OAuth stores", async () => {
    const { pg } = await setup();
    // `createOAuth({ db })` used `postgresOAuthStores` on the same wrapper the Store runs on
    const stores = postgresOAuthStores({ db: pg.db, secret: "a test secret, not used anywhere" });
    await stores.stateStore.set("state-1", { iss: "https://pds.test" } as never);
    expect(await stores.stateStore.get("state-1")).toMatchObject({ iss: "https://pds.test" });
    // and the index still works on that wrapper afterwards
    const { client } = await setup(pg);
    expect((await client.Sections.list({})).items).toEqual([]);
  });
});
