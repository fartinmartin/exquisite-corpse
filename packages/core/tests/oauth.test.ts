import { actorFromCookies } from "@loom-sdk/app";
import { describe, expect, it } from "vite-plus/test";
import { Backend, Client, Collections, Fixtures, OAuth } from "../src/server/index.js";
import { VIVARIUM_URL, approve, createAccount, vivariumFetch } from "./support/vivarium.js";
import { drawSection } from "./support/draw.js";

const APP = "did:plc:appexquisitecorpse000000";
const BINDING = "ecc-oauth-test-binding";

/** Needs a running Vivarium: `VIVARIUM_URL=http://localhost:2583 pnpm test`. */
describe.skipIf(VIVARIUM_URL === undefined)("sign-in against Vivarium", () => {
  async function setup() {
    const oauth = OAuth.create({
      ...OAuth.loopbackConfig(),
      development: true,
      fetch: vivariumFetch,
    });
    const env = await Backend.createMemory({
      appDid: APP,
      auth: oauth,
      personal: OAuth.personalRepos(oauth),
    });
    await Fixtures.seed(env.store, { appDid: APP, perType: 2 });
    const client = Client.create(env.backend, { appDid: APP });
    return { oauth, env, client };
  }

  async function signIn(oauth: ReturnType<typeof OAuth.create>, handle: string) {
    const account = await createAccount(`${handle}${Date.now().toString(36).slice(-5)}`);
    const url = await oauth.authorize(account.did, { binding: BINDING });
    if (url instanceof Error) throw url;
    const { callback, consent } = await approve(url, account);
    // the consent page asks for what the app needs and nothing wider
    expect(consent.scopes).toEqual(expect.arrayContaining(["atproto"]));
    expect(
      consent.scopes.every((scope) => scope === "atproto" || /^(repo|blob):/.test(scope)),
    ).toBe(true);
    const signedIn = await oauth.callback(callback.searchParams, { binding: BINDING });
    if (signedIn instanceof Error) throw signedIn;
    expect(signedIn.did).toBe(account.did);
    return { account, sessionId: signedIn.sessionId };
  }

  it("a session cookie names the artist, who draws into their own PDS while the corpse goes to the app", async () => {
    const { oauth, env, client } = await setup();
    const { account, sessionId } = await signIn(oauth, "draw");

    const actor = await actorFromCookies(env.backend, `${OAuth.SESSION_COOKIE}=${sessionId}`, {
      name: OAuth.SESSION_COOKIE,
    });
    expect(actor?.did).toBe(account.did);

    const { section, corpse } = await drawSection(client, actor!.did, {
      type: "mid",
      title: "signed middle",
      artist: "",
      drawingJson: JSON.stringify(Fixtures.drawing("mid", 3)),
    });
    expect(section.did).toBe(account.did);
    expect(corpse.did).toBe(APP);

    // the section is a real record on the artist's PDS, with the PDS's CID
    const listed = await fetch(
      `${VIVARIUM_URL}/xrpc/com.atproto.repo.listRecords?${new URLSearchParams({ repo: account.did, collection: Collections.SECTION_COLLECTION })}`,
    );
    const body = (await listed.json()) as { records: { uri: string; cid: string }[] };
    expect(body.records.map((record) => record.uri)).toContain(section.uri);
    expect(body.records.find((record) => record.uri === section.uri)?.cid).toBe(section.cid);

    // the corpse is in the app repo, which the server holds
    expect(env.repos.get(APP)!.records.map((record) => record.uri)).toContain(corpse.uri);
  });

  it("likes and unlikes as a record in the liker's own repo", async () => {
    const { oauth, client } = await setup();
    const { account } = await signIn(oauth, "like");
    const target = (await client.Sections.list({ limit: 1 })).items[0]!;

    const liked = await client.Likes.toggle(account.did, target.uri, target.cid);
    expect(liked.liked).toBe(true);
    const records = async () =>
      (
        (await (
          await fetch(
            `${VIVARIUM_URL}/xrpc/com.atproto.repo.listRecords?${new URLSearchParams({ repo: account.did, collection: "club.exquisitecorpse.like" })}`,
          )
        ).json()) as { records: unknown[] }
      ).records;
    expect(await records()).toHaveLength(1);

    const unliked = await client.Likes.toggle(account.did, target.uri, target.cid);
    expect(unliked.liked).toBe(false);
    expect(await records()).toHaveLength(0);
  });

  it("a signed-out session stops authenticating and the grant is revoked", async () => {
    const { oauth, env } = await setup();
    const { sessionId } = await signIn(oauth, "out");
    const cookie = `${OAuth.SESSION_COOKIE}=${sessionId}`;
    expect(
      await actorFromCookies(env.backend, cookie, { name: OAuth.SESSION_COOKIE }),
    ).toBeDefined();
    await oauth.signOut(sessionId);
    expect(
      await actorFromCookies(env.backend, cookie, { name: OAuth.SESSION_COOKIE }),
    ).toBeUndefined();
  });

  it("names a DID by its verified handle, and signs in by handle (L13)", async () => {
    const { oauth } = await setup();
    const { account } = await signIn(oauth, "name");
    const identity = OAuth.createIdentity({
      fetch: vivariumFetch,
      plcDirectoryUrl: VIVARIUM_URL,
      development: true,
    });
    expect(await OAuth.handleOf(identity, account.did)).toBe(account.handle);
    expect(await OAuth.didOf(identity, account.handle)).toBe(account.did);

    const url = await oauth.authorize(account.handle, { binding: BINDING });
    if (url instanceof Error) throw url;
    const signedIn = await oauth.callback((await approve(url, account)).callback.searchParams, {
      binding: BINDING,
    });
    if (signedIn instanceof Error) throw signedIn;
    expect(signedIn.did).toBe(account.did);
  });

  it("signing out and back in draws with the new grant", async () => {
    const { oauth, env, client } = await setup();
    const account = await createAccount(`again${Date.now().toString(36).slice(-5)}`);
    const login = async () => {
      const url = await oauth.authorize(account.did, { binding: BINDING });
      if (url instanceof Error) throw url;
      const signedIn = await oauth.callback((await approve(url, account)).callback.searchParams, {
        binding: BINDING,
      });
      if (signedIn instanceof Error) throw signedIn;
      return signedIn.sessionId;
    };
    const draw = async (sessionId: string) => {
      const actor = await actorFromCookies(env.backend, `${OAuth.SESSION_COOKIE}=${sessionId}`, {
        name: OAuth.SESSION_COOKIE,
      });
      return drawSection(client, actor!.did, {
        type: "top",
        title: "again",
        artist: "",
        drawingJson: JSON.stringify(Fixtures.drawing("top", 5)),
      });
    };
    const first = await login();
    await draw(first);
    await oauth.signOut(first);
    expect(
      await actorFromCookies(env.backend, `${OAuth.SESSION_COOKIE}=${first}`, {
        name: OAuth.SESSION_COOKIE,
      }),
    ).toBeUndefined();
    const second = await login();
    // the default repo TTL is enough: loom drops the cached repo on sign-out and sign-in (L12)
    expect(
      (
        await actorFromCookies(env.backend, `${OAuth.SESSION_COOKIE}=${second}`, {
          name: OAuth.SESSION_COOKIE,
        })
      )?.did,
    ).toBe(account.did);
    expect((await draw(second)).section.did).toBe(account.did);
  });

  it("a valid session under loom's default cookie name does not sign anyone in", async () => {
    const { oauth, env } = await setup();
    const { account, sessionId } = await signIn(oauth, "oldname");
    expect(OAuth.SESSION_COOKIE).toBe("ecc_session");
    expect(
      await actorFromCookies(env.backend, `loom_session=${sessionId}`, {
        name: OAuth.SESSION_COOKIE,
      }),
    ).toBeUndefined();
    expect(
      (
        await actorFromCookies(env.backend, `ecc_session=${sessionId}`, {
          name: OAuth.SESSION_COOKIE,
        })
      )?.did,
    ).toBe(account.did);
  });

  it("anonymous requests have no actor", async () => {
    const { env } = await setup();
    expect(await actorFromCookies(env.backend, "", { name: OAuth.SESSION_COOKIE })).toBeUndefined();
  });
});

describe("handles", () => {
  it("names a DID by its verified handle and falls back to the DID", async () => {
    const known = {
      resolveHandle: async () => "did:plc:a" as never,
      resolveDid: async () => ({}) as never,
      resolveHandleOf: async () => "alice.test",
    };
    const broken = {
      ...known,
      resolveHandleOf: async () => {
        throw new Error("down");
      },
    };
    expect(await OAuth.handleOf(known, "did:plc:a")).toBe("alice.test");
    expect(await OAuth.handleOf(broken, "did:plc:a")).toBe("did:plc:a");
  });
});
