import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { postgresOAuthStores } from "@loom-sdk/app";
import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { expect, it } from "vite-plus/test";
import { Backend, Client, Collections, Fixtures, OAuth, Pds } from "../src/server/index.js";
import { openPglite } from "./support/pglite.js";
import { VIVARIUM_URL, approve, createAccount, network, xrpc } from "./support/vivarium.js";
import { drawSection } from "./support/draw.js";

it.skipIf(VIVARIUM_URL === undefined)(
  "refreshes an expired persisted grant and traces the signed-in draw after a restart",
  async ({ onTestFinished }) => {
    const dir = mkdtempSync(join(tmpdir(), "ecc-refresh-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const exporter = new InMemorySpanExporter();
    const traces = new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    trace.setGlobalTracerProvider(traces);
    onTestFinished(async () => {
      context.disable();
      trace.disable();
      await traces.shutdown();
    });
    const tracer = traces.getTracer("ecc-refresh-test");
    const secret = "local test encryption secret";
    const config = {
      ...OAuth.configFromEnv({ ECC_PUBLISH_TELEMETRY: "1" }),
      secret,
      network,
    };

    const id = crypto.randomUUID().slice(0, 8);
    const app = await createAccount(`app${id}`);
    const artist = await createAccount(`artist${id}`);
    const binding = "refresh-test-browser";
    const loopback = new URL("http://127.0.0.1:5173");
    const first = await openPglite(dir);
    let cookie: string;
    try {
      const oauth = OAuth.create({ ...config, db: first.db });
      const authorize = await oauth.authorize(artist.did, { binding });
      if (authorize instanceof Error) throw authorize;
      const { callback } = await approve(authorize, artist);
      const signedIn = await oauth.callback(callback.searchParams, { binding });
      if (signedIn instanceof Error) throw signedIn;
      cookie = `${OAuth.browserFlow(undefined).sessionCookieName(loopback)}=${signedIn.sessionId}`;

      // Expire the OAuth client's copy of the access token, not the browser session or
      // refresh token. The reopened app must use its normal cookie authentication path.
      const { sessionStore } = postgresOAuthStores({ db: first.db, secret });
      const saved = await sessionStore.get(artist.did);
      if (saved === undefined) throw new Error("expected a saved OAuth grant");
      expect(Boolean(saved.tokenSet.refresh_token)).toBe(true);
      await sessionStore.set(artist.did, {
        ...saved,
        tokenSet: {
          ...saved.tokenSet,
          expires_at: new Date(Date.now() - 60_000).toISOString(),
        },
      });
    } finally {
      await first.close();
    }
    expect(exporter.getFinishedSpans()).toEqual([]);

    const reopened = await openPglite(dir);
    try {
      const oauth = OAuth.create({ ...config, db: reopened.db });
      const session = Pds.appPasswordSession({
        service: VIVARIUM_URL!,
        identifier: app.handle,
        password: "vivarium",
        network,
      });
      const appRepo = Pds.appRepo({
        service: VIVARIUM_URL!,
        token: () => session.token(),
        network,
        telemetry: config.telemetry,
      });
      const { backend } = await Backend.createPostgres({
        appDid: app.did,
        db: reopened.db,
        auth: oauth,
        personal: OAuth.personalRepos(oauth, config),
        appRepo,
      });
      const client = Client.create(backend, { appDid: app.did });
      const { section, corpse } = await tracer.startActiveSpan("ecc.draw", async (span) => {
        try {
          const actor = await OAuth.actorFromCookies(backend, cookie, OAuth.cookies(loopback));
          expect(actor?.did).toBe(artist.did);
          return await drawSection(client, actor!.did, {
            type: "mid",
            title: "drawn after refresh",
            artist: "",
            drawingJson: JSON.stringify(Fixtures.drawing("mid", 3)),
          });
        } finally {
          span.end();
        }
      });

      expect(section.did).toBe(artist.did);
      expect(corpse.did).toBe(app.did);
      const response = await xrpc(
        "GET",
        `com.atproto.repo.getRecord?${new URLSearchParams({
          repo: artist.did,
          collection: Collections.SECTION_COLLECTION,
          rkey: section.rkey,
        })}`,
        undefined,
      );
      expect(response.ok).toBe(true);
      expect(await response.json()).toMatchObject({ uri: section.uri, cid: section.cid });
      expect(
        await appRepo.get({
          repo: app.did as `did:${string}`,
          collection: Collections.CORPSE_COLLECTION,
          rkey: corpse.rkey,
        }),
      ).toMatchObject({ cid: corpse.cid });

      const spans = exporter.getFinishedSpans();
      const draw = spans.find(({ name }) => name === "ecc.draw")!;
      const drawSpans = spans.filter(
        (span) => span.spanContext().traceId === draw.spanContext().traceId,
      );
      expect(
        drawSpans.filter(
          ({ name, attributes }) =>
            name === "atproto.oauth.refresh" && attributes["http.response.status_code"] === 200,
        ),
      ).toHaveLength(1);
      expect(drawSpans.filter(({ name }) => name === "atproto.pds.put")).toHaveLength(2);
      expect(drawSpans.filter(({ name }) => name === "atproto.pds.upload_blob")).toHaveLength(1);
      const telemetry = JSON.stringify(
        drawSpans.map(({ attributes, events }) => ({ attributes, events })),
      );
      expect(telemetry).not.toContain(artist.did);
      expect(telemetry).not.toContain(section.rkey);
      expect(telemetry).not.toContain("drawn after refresh");
    } finally {
      await reopened.close();
    }
  },
  15_000,
);
