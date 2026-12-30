import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { OAuthConfigError } from "@loom-sdk/app/node";
import { Backend, OAuth } from "../src/server/index.js";

const SITE = "https://exquisitecorpse.club";
const PRODUCTION = {
  ECC_OAUTH_CLIENT_ID: `${SITE}/oauth-client-metadata.json`,
  ECC_OAUTH_REDIRECT_URI: `${SITE}/oauth/callback`,
};

describe("which store the server runs on", () => {
  it("reads Netlify Database's URL, and ECC_DATABASE_URL wins", () => {
    expect(Backend.databaseUrl({})).toBeUndefined();
    expect(Backend.databaseUrl({ NETLIFY_DB_URL: "" })).toBeUndefined();
    expect(Backend.databaseUrl({ NETLIFY_DB_URL: "postgres://netlify" })).toBe(
      "postgres://netlify",
    );
    expect(
      Backend.databaseUrl({
        NETLIFY_DB_URL: "postgres://netlify",
        ECC_DATABASE_URL: "postgres://own",
      }),
    ).toBe("postgres://own");
  });

  it("is the memory store only with fixtures, and refuses to start on it otherwise", () => {
    expect(Backend.chooseStore({ ECC_FIXTURES: "1" })).toEqual({ kind: "memory" });
    expect(() => Backend.chooseStore({})).toThrow("ECC_FIXTURES=1");
    expect(() => Backend.chooseStore({ ECC_SERVICE_DID: "did:plc:app" })).toThrow("ECC_FIXTURES=1");
    expect(() => Backend.assertMemoryBackendAllowed({})).toThrow("ECC_FIXTURES=1");
  });

  it("is Postgres with a database URL and the app's PDS", () => {
    expect(
      Backend.chooseStore({
        NETLIFY_DB_URL: "postgres://netlify",
        ECC_SERVICE_PDS: "https://pds.test",
      }),
    ).toEqual({ kind: "postgres", url: "postgres://netlify" });
  });

  it("never seeds fixtures into a database, and never indexes into one without a PDS", () => {
    expect(() =>
      Backend.chooseStore({
        NETLIFY_DB_URL: "postgres://x",
        ECC_SERVICE_PDS: "https://pds",
        ECC_FIXTURES: "1",
      }),
    ).toThrow("must not run against a database");
    expect(() => Backend.chooseStore({ NETLIFY_DB_URL: "postgres://x" })).toThrow(
      "ECC_SERVICE_PDS",
    );
  });

  it("keeps OAuth grants in Postgres only with a secret", () => {
    expect(() => OAuth.create({ ...OAuth.configFromEnv({}), db: {} as never })).toThrow(
      "ECC_OAUTH_SECRET",
    );
  });
});

describe("/oauth-client-metadata.json in production mode", () => {
  const metadata = OAuth.create(OAuth.configFromEnv(PRODUCTION)).metadata as {
    client_id: string;
    redirect_uris: string[];
    [field: string]: unknown;
  };

  it("names itself and the callback by the URLs the routes serve", () => {
    expect(metadata.client_id).toBe(PRODUCTION.ECC_OAUTH_CLIENT_ID);
    expect(new URL(metadata.client_id).pathname).toBe("/oauth-client-metadata.json");
    expect(metadata.redirect_uris).toEqual([PRODUCTION.ECC_OAUTH_REDIRECT_URI]);
    expect(new URL(metadata.redirect_uris[0]!).pathname).toBe("/oauth/callback");
  });

  it("is the loopback client atproto allows when the URLs are unset", () => {
    expect(OAuth.create(OAuth.configFromEnv({ PORT: "5175" })).metadata.client_id).toBe(
      `http://localhost?${new URLSearchParams({ redirect_uri: "http://127.0.0.1:5175/oauth/callback", scope: OAuth.OAUTH_SCOPE })}`,
    );
  });

  it("asks for exactly the scopes the app requires", () => {
    expect(metadata.scope).toBe(
      "atproto repo:club.exquisitecorpse.like repo:club.exquisitecorpse.section blob:application/json",
    );
    expect(metadata.scope).toBe(OAuth.OAUTH_SCOPE);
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
    const local = OAuth.create(OAuth.configFromEnv({})).metadata as { client_id: string };
    expect(local.client_id.startsWith("http://localhost")).toBe(true);
    expect(metadata.client_id.startsWith("https://")).toBe(true);
  });

  it("refuses a non-https client id outside development", () => {
    expect(() =>
      OAuth.create(
        OAuth.configFromEnv({
          ECC_OAUTH_CLIENT_ID: "http://example.test/oauth-client-metadata.json",
          ECC_OAUTH_REDIRECT_URI: "http://example.test/oauth/callback",
        }),
      ),
    ).toThrow();
  });
});

const KID = "ecc-test-key";
function privateJwk(extra: Record<string, unknown> = {}): string {
  const jwk = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({
    format: "jwk",
  });
  return JSON.stringify({ ...jwk, kid: KID, alg: "ES256", use: "sig", ...extra });
}

describe("the served client metadata", () => {
  it("declares refresh_token as a public client, with no keys", () => {
    const served = OAuth.create(OAuth.configFromEnv(PRODUCTION)).metadata;
    expect(served.grant_types).toEqual(["authorization_code", "refresh_token"]);
    expect(served.token_endpoint_auth_method).toBe("none");
    expect(served).not.toHaveProperty("jwks");
    expect(served).not.toHaveProperty("token_endpoint_auth_signing_alg");
  });

  it("is a private_key_jwt client publishing one public key when a key is set", async () => {
    const env = { ...PRODUCTION, ECC_OAUTH_PRIVATE_KEY: privateJwk() };
    const keyset = await OAuth.keysetFromEnv(env);
    const oauth = OAuth.create({ ...OAuth.configFromEnv(env), ...(keyset ? { keyset } : {}) });
    const served = oauth.metadata as typeof oauth.metadata & {
      jwks: { keys: Record<string, unknown>[] };
    };
    expect(served.token_endpoint_auth_method).toBe("private_key_jwt");
    expect(served.token_endpoint_auth_signing_alg).toBe("ES256");
    expect(served.grant_types).toEqual(["authorization_code", "refresh_token"]);
    expect(served.jwks.keys).toHaveLength(1);
    expect(served.jwks.keys[0]).toMatchObject({ kid: KID, kty: "EC", crv: "P-256" });
    expect(served.jwks.keys[0]).not.toHaveProperty("d");
    expect(JSON.stringify(served)).not.toContain(JSON.parse(env.ECC_OAUTH_PRIVATE_KEY).d);
    expect(served.client_id).toBe(PRODUCTION.ECC_OAUTH_CLIENT_ID);
    expect(served.redirect_uris).toEqual([PRODUCTION.ECC_OAUTH_REDIRECT_URI]);
    expect(served.scope).toBe(OAuth.OAUTH_SCOPE);
  });
});

describe("ECC_OAUTH_PRIVATE_KEY", () => {
  it("is optional: unset or blank means a public client", async () => {
    expect(await OAuth.keysetFromEnv({})).toBeUndefined();
    expect(await OAuth.keysetFromEnv({ ECC_OAUTH_PRIVATE_KEY: "  " })).toBeUndefined();
  });

  it("fails at boot with a tagged error that never quotes the value", async () => {
    const secret = "s3cr3t-do-not-print";
    const bad = [
      `not json ${secret}`,
      JSON.stringify([secret]),
      JSON.stringify({ kty: "RSA", d: secret, kid: KID }),
      privateJwk({ d: undefined }),
      privateJwk({ kid: undefined }),
      JSON.stringify({ kty: "EC", crv: "P-384", x: "AA", y: "AA", d: secret, kid: KID }),
    ];
    for (const value of bad) {
      const failure = await OAuth.keysetFromEnv({ ECC_OAUTH_PRIVATE_KEY: value }).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(OAuthConfigError);
      const error = failure as OAuthConfigError;
      expect(error.message).not.toContain(secret);
      expect(error.cause).toBeUndefined();
    }
  });
});

describe("session lifetime", () => {
  const DAY = 24 * 60 * 60;

  it("is 14 days public and 180 days confidential", async () => {
    expect(OAuth.create(OAuth.configFromEnv(PRODUCTION)).oauth.sessionMaxAge).toBe(14 * DAY);
    const keyset = await OAuth.keysetFromEnv({ ECC_OAUTH_PRIVATE_KEY: privateJwk() });
    const confidential = OAuth.create({ ...OAuth.configFromEnv(PRODUCTION), keyset });
    expect(confidential.oauth.sessionMaxAge).toBe(180 * DAY);
  });
});
