import { describe, expect, it } from "vite-plus/test";
import {
  OAUTH_SCOPE,
  assertMemoryBackendAllowed,
  chooseStore,
  createOAuth,
  databaseUrl,
  oauthConfigFromEnv,
} from "../src/index.js";

const SITE = "https://exquisitecorpse.club";
const PRODUCTION = {
  ECC_OAUTH_CLIENT_ID: `${SITE}/oauth-client-metadata.json`,
  ECC_OAUTH_REDIRECT_URI: `${SITE}/oauth/callback`,
};

describe("which store the server runs on", () => {
  it("reads Netlify Database's URL, and ECC_DATABASE_URL wins", () => {
    expect(databaseUrl({})).toBeUndefined();
    expect(databaseUrl({ NETLIFY_DB_URL: "" })).toBeUndefined();
    expect(databaseUrl({ NETLIFY_DB_URL: "postgres://netlify" })).toBe("postgres://netlify");
    expect(
      databaseUrl({ NETLIFY_DB_URL: "postgres://netlify", ECC_DATABASE_URL: "postgres://own" }),
    ).toBe("postgres://own");
  });

  it("is the memory store only with fixtures, and refuses to start on it otherwise", () => {
    expect(chooseStore({ ECC_FIXTURES: "1" })).toEqual({ kind: "memory" });
    expect(() => chooseStore({})).toThrow("ECC_FIXTURES=1");
    expect(() => chooseStore({ ECC_SERVICE_DID: "did:plc:app" })).toThrow("ECC_FIXTURES=1");
    expect(() => assertMemoryBackendAllowed({})).toThrow("ECC_FIXTURES=1");
  });

  it("is Postgres with a database URL and the app's PDS", () => {
    expect(
      chooseStore({ NETLIFY_DB_URL: "postgres://netlify", ECC_SERVICE_PDS: "https://pds.test" }),
    ).toEqual({ kind: "postgres", url: "postgres://netlify" });
  });

  it("never seeds fixtures into a database, and never indexes into one without a PDS", () => {
    expect(() =>
      chooseStore({
        NETLIFY_DB_URL: "postgres://x",
        ECC_SERVICE_PDS: "https://pds",
        ECC_FIXTURES: "1",
      }),
    ).toThrow("must not run against a database");
    expect(() => chooseStore({ NETLIFY_DB_URL: "postgres://x" })).toThrow("ECC_SERVICE_PDS");
  });

  it("keeps OAuth grants in Postgres only with a secret", () => {
    expect(() => createOAuth({ ...oauthConfigFromEnv({}), db: {} as never })).toThrow(
      "ECC_OAUTH_SECRET",
    );
  });
});

describe("/oauth-client-metadata.json in production mode", () => {
  const { metadata } = createOAuth(oauthConfigFromEnv(PRODUCTION));

  it("names itself and the callback by the URLs the routes serve", () => {
    expect(metadata.client_id).toBe(PRODUCTION.ECC_OAUTH_CLIENT_ID);
    expect(new URL(metadata.client_id).pathname).toBe("/oauth-client-metadata.json");
    expect(metadata.redirect_uris).toEqual([PRODUCTION.ECC_OAUTH_REDIRECT_URI]);
    expect(new URL(metadata.redirect_uris[0]!).pathname).toBe("/oauth/callback");
  });

  it("asks for exactly the scopes the app requires", () => {
    expect(metadata.scope).toBe(
      "atproto repo:club.exquisitecorpse.section repo:club.exquisitecorpse.like blob:application/json",
    );
    expect(metadata.scope).toBe(OAUTH_SCOPE);
  });

  it("is a DPoP-bound public client: no secret or keys to publish", () => {
    expect(metadata.dpop_bound_access_tokens).toBe(true);
    expect(metadata.token_endpoint_auth_method).toBe("none");
    expect(metadata).not.toHaveProperty("jwks");
    expect(metadata).not.toHaveProperty("jwks_uri");
    expect(metadata.application_type).toBe("web");
    expect(metadata.response_types).toEqual(["code"]);
    expect(metadata.grant_types).toContain("authorization_code");
  });

  it("is not the loopback client", () => {
    const local = createOAuth(oauthConfigFromEnv({})).metadata;
    expect(local.client_id.startsWith("http://localhost")).toBe(true);
    expect(metadata.client_id.startsWith("https://")).toBe(true);
  });

  it("refuses a non-https client id outside development", () => {
    expect(() =>
      createOAuth(
        oauthConfigFromEnv({
          ECC_OAUTH_CLIENT_ID: "http://example.test/oauth-client-metadata.json",
          ECC_OAUTH_REDIRECT_URI: "http://example.test/oauth/callback",
        }),
      ),
    ).toThrow();
  });
});
