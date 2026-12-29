import { atprotoNetwork } from "@loom-sdk/app";
import { describe, expect, it } from "vite-plus/test";
import {
  Backend,
  Client,
  Collections,
  Fixtures,
  OAuth,
  Pds,
  Records,
} from "../src/server/index.js";
import {
  VIVARIUM_URL,
  approve,
  createAccount,
  sessionToken,
  network,
  xrpc,
} from "./support/vivarium.js";
import { drawSection } from "./support/draw.js";

const BINDING = "ecc-pds-test-binding";
const unique = () =>
  Date.now().toString(36).slice(-6) + Math.floor(Math.random() * 36 ** 2).toString(36);

describe("the app credential", () => {
  it("surfaces a rejected sign-in as a tagged RepoRequestError, not a message", async () => {
    const fetchStub: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          error: "AuthenticationRequired",
          message: "Invalid identifier or password",
        }),
        {
          status: 401,
          headers: { "content-type": "application/json" },
        },
      );
    const session = Pds.appPasswordSession({
      service: "https://pds.test",
      identifier: "app.test",
      password: "wrong",
      network: atprotoNetwork({ fetch: fetchStub }),
    });
    const error = await session.token().catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(Pds.RepoRequestError);
    expect(error).toMatchObject({ kind: "xrpc", status: 401, error: "AuthenticationRequired" });
  });
});

/** Needs a running Vivarium: `VIVARIUM_URL=http://localhost:2583 pnpm test`. */
describe.skipIf(VIVARIUM_URL === undefined)(
  "publishing and rebuilding on Vivarium (Phase 6)",
  () => {
    async function setup() {
      const appAccount = await createAccount(`app${unique()}`);
      const oauth = OAuth.create({
        ...OAuth.loopbackConfig(),
        network,
      });
      const session = Pds.appPasswordSession({
        service: VIVARIUM_URL!,
        identifier: appAccount.handle,
        password: "vivarium",
      });
      const appRepo = Pds.appRepo({
        service: VIVARIUM_URL!,
        token: () => session.token(),
      });
      const env = await Backend.createMemory({
        appDid: appAccount.did,
        auth: oauth,
        personal: OAuth.personalRepos(oauth),
        appRepo,
      });
      const client = Client.create(env.backend, { appDid: appAccount.did });
      return { appAccount, oauth, appRepo, env, client };
    }

    async function signIn(oauth: ReturnType<typeof OAuth.create>, label: string) {
      const account = await createAccount(`${label}${unique()}`);
      const url = await oauth.authorize(account.handle, { binding: BINDING });
      if (url instanceof Error) throw url;
      const signedIn = await oauth.callback((await approve(url, account)).callback.searchParams, {
        binding: BINDING,
      });
      if (signedIn instanceof Error) throw signedIn;
      return { account, sessionId: signedIn.sessionId };
    }

    const record = async (did: string, collection: string, rkey: string) => {
      const response = await xrpc(
        "GET",
        `com.atproto.repo.getRecord?${new URLSearchParams({ repo: did, collection, rkey })}`,
        undefined,
      );
      return response.ok
        ? ((await response.json()) as { uri: string; cid: string; value: Record<string, any> })
        : undefined;
    };
    const rkeyOf = (uri: string) => uri.split("/").pop()!;
    const draw = (type: "top" | "mid" | "bot", seed: number) =>
      JSON.stringify(Fixtures.drawing(type, seed));

    /** The record-derived columns of every row, the part a rebuild must reproduce. */
    async function snapshot(client: ReturnType<typeof Client.create>) {
      const sections = (await client.Sections.list({ limit: 1000, includeHidden: true })).items.map(
        (s) => ({
          uri: s.uri,
          cid: s.cid,
          type: s.type,
          title: s.title,
          artist: s.artist ?? "",
          createdAt: s.createdAt,
          drawing: s.drawing,
        }),
      );
      const corpses = (await client.Corpses.list({ limit: 1000, includeHidden: true })).items.map(
        (c) => ({
          uri: c.uri,
          cid: c.cid,
          title: c.title,
          createdAt: c.createdAt,
          refs: c.refs,
        }),
      );
      const byUri = (a: { uri: string }, b: { uri: string }) => a.uri.localeCompare(b.uri);
      return { sections: sections.sort(byUri), corpses: corpses.sort(byUri) };
    }

    it("publishes the lexicons, a guest draw and a signed-in draw, likes, hide and delete", async () => {
      const { appAccount, oauth, appRepo, env, client } = await setup();

      // 1. the lexicons are records in the app repo
      const lexicons = await Pds.publishLexicons(appRepo, appAccount.did);
      expect(lexicons).toHaveLength(3);
      for (const id of [
        Collections.SECTION_COLLECTION,
        Collections.CORPSE_COLLECTION,
        Collections.LIKE_COLLECTION,
      ]) {
        expect((await record(appAccount.did, "com.atproto.lexicon.schema", id))?.value.id).toBe(id);
      }

      // 2. a guest draw: drawing blob fetchable, section validates, corpse refs resolve
      const guest = await drawSection(client, appAccount.did, {
        type: "top",
        title: "guest top",
        artist: "Gus",
        drawingJson: draw("top", 1),
      });
      const guestRecord = (await record(
        appAccount.did,
        Collections.SECTION_COLLECTION,
        guest.section.rkey,
      ))!;
      expect(guestRecord.cid).toBe(guest.section.cid);
      expect(() =>
        Records.assertValidEccRecord(Collections.SECTION_COLLECTION, guestRecord.value),
      ).not.toThrow();
      const blob = await fetch(
        `${VIVARIUM_URL}/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did: appAccount.did, cid: guestRecord.value.drawing.ref.$link })}`,
      );
      expect(blob.ok).toBe(true);
      expect(JSON.parse(await blob.text())).toEqual(JSON.parse(draw("top", 1)));
      const corpseRecord = (await record(
        appAccount.did,
        Collections.CORPSE_COLLECTION,
        guest.corpse.rkey,
      ))!;
      expect(() =>
        Records.assertValidEccRecord(Collections.CORPSE_COLLECTION, corpseRecord.value),
      ).not.toThrow();
      for (const section of ["top", "mid", "bot"] as const) {
        const ref = corpseRecord.value[section] as { uri: string; cid: string };
        const target = await record(
          ref.uri.split("/")[2]!,
          Collections.SECTION_COLLECTION,
          rkeyOf(ref.uri),
        );
        expect(target?.cid).toBe(ref.cid);
      }

      // 3. a signed-in draw: the section is in the artist's repo, the corpse in the app's
      const { account, sessionId } = await signIn(oauth, "artist");
      const loopback = new URL("http://127.0.0.1:5173");
      const actor = await OAuth.actorFromCookies(
        env.backend,
        `${OAuth.browserFlow(undefined).sessionCookieName(loopback)}=${sessionId}`,
        OAuth.cookies(loopback),
      );
      expect(actor?.did).toBe(account.did);
      const own = await drawSection(client, account.did, {
        type: "mid",
        title: "own middle",
        artist: "",
        drawingJson: draw("mid", 2),
      });
      expect(own.section.did).toBe(account.did);
      expect(
        (await record(account.did, Collections.SECTION_COLLECTION, own.section.rkey))?.cid,
      ).toBe(own.section.cid);
      expect(
        await record(appAccount.did, Collections.SECTION_COLLECTION, own.section.rkey),
      ).toBeUndefined();
      expect(
        (await record(appAccount.did, Collections.CORPSE_COLLECTION, own.corpse.rkey))?.cid,
      ).toBe(own.corpse.cid);

      // 4. likes: a record in the liker's repo, gone on unlike
      const liked = await client.Likes.toggle(account.did, guest.section.uri, guest.section.cid);
      expect(liked.liked).toBe(true);
      const listLikes = async () =>
        (
          (await (
            await xrpc(
              "GET",
              `com.atproto.repo.listRecords?${new URLSearchParams({ repo: account.did, collection: Collections.LIKE_COLLECTION })}`,
              undefined,
            )
          ).json()) as { records: unknown[] }
        ).records;
      expect(await listLikes()).toHaveLength(1);
      await client.Likes.toggle(account.did, guest.section.uri, guest.section.cid);
      expect(await listLikes()).toHaveLength(0);

      // 5. hide touches no record; delete removes only app records
      const admin = "did:plc:adminexquisitecorpse000";
      await client.Admin.hide(admin, { collection: "sections", uri: guest.section.uri });
      expect(
        await record(appAccount.did, Collections.SECTION_COLLECTION, guest.section.rkey),
      ).toBeDefined();
      await client.Admin.unhide(admin, { collection: "sections", uri: guest.section.uri });

      await client.Admin.remove(admin, "sections", own.section.uri);
      expect(
        await record(account.did, Collections.SECTION_COLLECTION, own.section.rkey),
      ).toBeDefined();
      expect(await client.Sections.detail(own.section.uri, { includeHidden: true })).toBeNull();
      expect(await client.Admin.deleted()).toContain(own.section.uri);

      await client.Admin.remove(admin, "sections", guest.section.uri);
      expect(
        await record(appAccount.did, Collections.SECTION_COLLECTION, guest.section.rkey),
      ).toBeUndefined();
    });

    it("rebuilds the index from the repos, in place and from nothing, and shows tombstones", async () => {
      const { appAccount, oauth, appRepo, client } = await setup();
      const identityFor = async () => VIVARIUM_URL!;
      const { account: artist } = await signIn(oauth, "builder");

      await drawSection(client, appAccount.did, {
        type: "top",
        title: "app top",
        artist: "Gus",
        drawingJson: draw("top", 1),
      });
      await drawSection(client, appAccount.did, {
        type: "bot",
        title: "app bottom",
        artist: "",
        drawingJson: draw("bot", 2),
      });
      const gone = await drawSection(client, artist.did, {
        type: "mid",
        title: "soon gone",
        artist: "",
        drawingJson: draw("mid", 3),
      });
      const edited = await drawSection(client, artist.did, {
        type: "mid",
        title: "to be edited",
        artist: "",
        drawingJson: draw("mid", 4),
      });
      const liked = await client.Likes.toggle(artist.did, gone.section.uri, gone.section.cid);
      expect(liked.liked).toBe(true);

      const before = await snapshot(client);
      expect(before.sections).toHaveLength(4);

      // app-only data on the live index, which an in-place rebuild must keep
      const admin = "did:plc:adminexquisitecorpse000";
      const hidden = before.sections.find((section) => section.title === "app bottom")!;
      await client.Admin.hide(admin, { collection: "sections", uri: hidden.uri });

      // in place: nothing changes, hidden and the like survive
      const again = await Pds.rebuildIndex({
        client,
        appDid: appAccount.did,
        appRepo,
        pdsFor: identityFor,
        network,
      });
      expect(again.failed).toEqual([]);
      expect(again.skipped).toEqual([]);
      expect(again.removed).toEqual([]);
      expect(again.sources.sort()).toEqual([appAccount.did, artist.did].sort());
      expect(await snapshot(client)).toEqual(before);
      expect((await client.Sections.detail(hidden.uri, { includeHidden: true }))?.hidden).toBe(
        true,
      );
      expect((await client.Likes.state(gone.section.uri, artist.did)).likes).toBe(1);

      // from nothing: a new index over the same repos (the artist roll is app data, so it is told)
      const fresh = await Backend.createMemory({ appDid: appAccount.did, appRepo });
      const freshClient = Client.create(fresh.backend, { appDid: appAccount.did });
      const rebuilt = await Pds.rebuildIndex({
        client: freshClient,
        appDid: appAccount.did,
        appRepo,
        pdsFor: identityFor,
        extraDids: [artist.did],
        network,
      });
      expect(rebuilt.failed).toEqual([]);
      expect(rebuilt.skipped).toEqual([]);
      expect(await snapshot(freshClient)).toEqual(before);
      expect((await freshClient.Likes.state(gone.section.uri, artist.did)).likes).toBe(1);
      // a brand-new store has none of the app-only tables (they are not in the repos); a wipe of
      // the record tables alone keeps them (tests/app-state.test.ts)
      expect((await freshClient.Sections.detail(hidden.uri, { includeHidden: true }))?.hidden).toBe(
        false,
      );
      expect(await freshClient.Admin.artists()).toEqual([]);

      await client.Admin.unhide(admin, { collection: "sections", uri: hidden.uri });

      // a section deleted in the artist's repo, another edited there
      const token = await sessionToken(artist);
      expect(
        (
          await xrpc("POST", "com.atproto.repo.deleteRecord", token, {
            repo: artist.did,
            collection: Collections.SECTION_COLLECTION,
            rkey: gone.section.rkey,
          })
        ).ok,
      ).toBe(true);
      const current = (await record(
        artist.did,
        Collections.SECTION_COLLECTION,
        edited.section.rkey,
      ))!;
      expect(
        (
          await xrpc("POST", "com.atproto.repo.putRecord", token, {
            repo: artist.did,
            collection: Collections.SECTION_COLLECTION,
            rkey: edited.section.rkey,
            record: { ...current.value, title: "edited elsewhere" },
          })
        ).ok,
      ).toBe(true);

      const after = await Pds.rebuildIndex({
        client,
        appDid: appAccount.did,
        appRepo,
        pdsFor: identityFor,
        network,
      });
      expect(after.failed).toEqual([]);
      expect(after.removed).toContain(gone.section.uri);

      const check = await client.Admin.dataCheck();
      const problems = check.brokenPanels.map((panel) => `${panel.section} ${panel.problem}`);
      expect(problems).toContain(`${gone.section.uri} missing`);
      expect(problems).toContain(`${edited.section.uri} changed`);
      const corpse = (await client.Corpses.detail(gone.corpse.uri, { includeHidden: true }))!;
      expect(Object.values(corpse.panels).map((panel) => panel.state)).toContain("missing");
      expect(
        Object.values(
          (await client.Corpses.detail(edited.corpse.uri, { includeHidden: true }))!.panels,
        ).map((panel) => panel.state),
      ).toContain("changed");
      // the corpse itself is still public
      expect((await client.Corpses.detail(gone.corpse.uri))?.hidden).toBe(false);
      expect((await client.Corpses.list({ limit: 100 })).items.map((item) => item.uri)).toContain(
        gone.corpse.uri,
      );
    });

    it("an admin-deleted section from an artist's repo stays out of a rebuild", async () => {
      const { appAccount, oauth, appRepo, client } = await setup();
      const { account } = await signIn(oauth, "kept");
      const mine = await drawSection(client, account.did, {
        type: "mid",
        title: "mine",
        artist: "",
        drawingJson: draw("mid", 5),
      });
      await client.Admin.remove("did:plc:adminexquisitecorpse000", "sections", mine.section.uri);
      const report = await Pds.rebuildIndex({
        client,
        appDid: appAccount.did,
        appRepo,
        pdsFor: async () => VIVARIUM_URL!,
        network,
      });
      expect(report.skipped.map((skip) => skip.uri)).toContain(mine.section.uri);
      expect(await client.Sections.detail(mine.section.uri, { includeHidden: true })).toBeNull();
    });
  },
);
