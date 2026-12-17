export * as OAuth from "./oauth.js";

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Key } from "@atproto/oauth-client-node";
import {
  actorFromCookies,
  atprotoIdentity,
  atprotoOAuth,
  clearSessionCookie,
  createBrowserOAuthFlow,
  createOAuthBinding,
  keysetFromJwks,
  memoryOAuthStores,
  oauthRepoResolver,
  postgresOAuthStores,
  sqliteOAuthStores,
  type PostgresOAuthDatabase,
  type AtprotoOAuth as Instance,
  type Did,
  type Identity,
  type RepoResolver,
} from "@loom-sdk/app";
import { Collections } from "./collections.js";

/**
 * ECC's own cookie names. Loom defaults to `loom_*`, and browsers do not isolate
 * cookies by port, so two loom apps on one host would share a session cookie.
 * Pass these to every loom call that reads or writes the cookies.
 */
export const SESSION_COOKIE = "ecc_session";
export const BINDING_COOKIE = "ecc_oauth_binding";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long a signed-in session lasts. An atproto public client's session is
 * capped at 2 weeks; a confidential client (`private_key_jwt`) may refresh for
 * up to 180 days (the refresh-token lifetime). The loom session store TTL and
 * the session cookie both use this, so neither outlives the grant behind it.
 */
export const PUBLIC_SESSION_MS = 14 * DAY_MS;
export const CONFIDENTIAL_SESSION_MS = 180 * DAY_MS;

/** Session lifetime in ms: long with a signing key (confidential client), short without. */
export function sessionLifetimeMs(confidential: boolean): number {
  return confidential ? CONFIDENTIAL_SESSION_MS : PUBLIC_SESSION_MS;
}

/** The session lifetime for this environment: confidential exactly when `ECC_OAUTH_PRIVATE_KEY` is set. */
export function sessionLifetimeMsFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): number {
  return sessionLifetimeMs(Boolean(env.ECC_OAUTH_PRIVATE_KEY?.trim()));
}

/**
 * The confidential client's signing keys from `ECC_OAUTH_PRIVATE_KEY`: a JSON
 * ES256 private JWK with a `kid`. Unset or blank is a public client
 * (`undefined`). Rotation is additive: put the new key first and publish the old
 * public key until old grants expire (loom's identity guide).
 *
 * @throws OAuthConfigError for a malformed key; its message never quotes the key.
 */
export async function keysetFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): Promise<Key[] | undefined> {
  const raw = env.ECC_OAUTH_PRIVATE_KEY?.trim();
  return raw ? keysetFromJwks(raw) : undefined;
}

/**
 * The cookie half of sign-in with ECC's cookie names: begin, complete and end,
 * each returning a `BrowserFlowError` rather than throwing. Over https the
 * session cookie is `__Host-ecc_session`; over the `127.0.0.1` loopback it is
 * `ecc_session`. The session cookie lives as long as the loom session behind it.
 */
export function browserFlow(
  oauth: Instance | undefined,
  { env = process.env }: { env?: Readonly<Record<string, string | undefined>> } = {},
) {
  return createBrowserOAuthFlow({
    oauth,
    sessionCookie: SESSION_COOKIE,
    bindingCookie: BINDING_COOKIE,
    sessionMaxAge: sessionLifetimeMsFromEnv(env) / 1000,
  });
}

export { actorFromCookies, createOAuthBinding, clearSessionCookie };
export type { Instance };

/**
 * What a signed-in artist grants the site: write their own sections and likes,
 * and upload the drawing's JSON blob. The corpse goes to the app's repo with
 * the server's own credential (L1), so the grant has no app scope.
 */
export const REQUIRED_SCOPES = [
  `repo:${Collections.SECTION_COLLECTION}`,
  `repo:${Collections.LIKE_COLLECTION}`,
  "blob:application/json",
] as const;
export const OAUTH_SCOPE = ["atproto", ...REQUIRED_SCOPES].join(" ");

export interface Config {
  /** The metadata URL (production) or the loopback client id (local development). */
  readonly clientId: string;
  readonly redirectUri: string;
  /** Secret that encrypts stored grants. Required for the sqlite and Postgres stores. */
  readonly secret?: string;
  /** SQLite file for grants and sessions. Absent: memory stores (tests only). */
  readonly dbPath?: string;
  /**
   * Postgres for grants, sessions and the shared request lock: the same
   * `createPoolDatabase(pool)` wrapper the backend uses. Wins over `dbPath`.
   */
  readonly db?: PostgresOAuthDatabase;
  /**
   * Signing keys for a confidential client (`private_key_jwt`); see
   * `keysetFromEnv`. Absent: a public client.
   */
  readonly keyset?: readonly Key[];
  /** Allows loopback and `http:` endpoints. Local development only. */
  readonly development?: boolean;
  /** Transport for DID, PAR and token requests; a test or Vivarium rewrites plc.directory here. */
  readonly fetch?: typeof fetch;
  readonly telemetry?: Parameters<typeof atprotoOAuth>[0]["telemetry"];
}

/**
 * The loopback client for `vite dev`: ATProto allows only the literal
 * `http://localhost` client id with its metadata in the query, and a loopback
 * IP redirect.
 */
export function loopbackConfig(
  origin = "http://127.0.0.1:5173",
): Pick<Config, "clientId" | "redirectUri"> {
  const redirectUri = new URL("/oauth/callback", origin).href;
  return {
    clientId: `http://localhost?${new URLSearchParams({ redirect_uri: redirectUri, scope: OAUTH_SCOPE })}`,
    redirectUri,
  };
}

/**
 * Where the OAuth client lives. Production and previews name the exact
 * metadata and callback URLs (`ECC_OAUTH_CLIENT_ID`, `ECC_OAUTH_REDIRECT_URI`);
 * with neither set it is the loopback client of `vite dev` (L3).
 *
 * `ECC_PLC_URL` points DID and handle lookups at a local Vivarium (plc.directory,
 * DNS and the well-known file are answered from the box; development only).
 */
export function configFromEnv(env: Readonly<Record<string, string | undefined>>): Config {
  const secret = env.ECC_OAUTH_SECRET || undefined;
  const configured = env.ECC_OAUTH_CLIENT_ID && env.ECC_OAUTH_REDIRECT_URI;
  const urls = configured
    ? { clientId: env.ECC_OAUTH_CLIENT_ID!, redirectUri: env.ECC_OAUTH_REDIRECT_URI! }
    : loopbackConfig(`http://127.0.0.1:${env.PORT ?? 5173}`);
  return {
    ...urls,
    ...(secret ? { secret, dbPath: env.ECC_OAUTH_DB ?? ".data/oauth.sqlite" } : {}),
    development: !configured,
    ...(env.ECC_PLC_URL ? { fetch: vivariumTransport(env.ECC_PLC_URL) } : {}),
    ...(env.ECC_PUBLISH_TELEMETRY === "1" ? { telemetry: true } : {}),
  };
}

export function create(config: Config): Instance {
  const sessionTtlMs = sessionLifetimeMs(config.keyset !== undefined);
  let stores:
    | ReturnType<typeof memoryOAuthStores>
    | ReturnType<typeof sqliteOAuthStores>
    | ReturnType<typeof postgresOAuthStores>;
  if (config.db !== undefined) {
    if (!config.secret)
      throw new Error("ECC_OAUTH_SECRET is required to keep OAuth grants in Postgres");
    stores = postgresOAuthStores({ db: config.db, secret: config.secret, sessionTtlMs });
  } else if (config.dbPath === undefined) {
    stores = memoryOAuthStores();
  } else {
    if (!config.secret)
      throw new Error("ECC_OAUTH_SECRET is required to keep OAuth grants on disk");
    mkdirSync(dirname(config.dbPath), { recursive: true });
    stores = sqliteOAuthStores({ path: config.dbPath, secret: config.secret, sessionTtlMs });
  }
  const lock = "lock" in stores ? stores.lock : undefined;
  return atprotoOAuth({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scope: OAUTH_SCOPE,
    requiredScopes: REQUIRED_SCOPES,
    stateStore: stores.stateStore,
    sessionStore: stores.sessionStore,
    sessions: stores.sessions,
    ...(lock === undefined ? {} : { requestLock: lock }),
    ...(config.keyset === undefined ? {} : { keyset: [...config.keyset] }),
    ...(config.development ? { development: true } : {}),
    ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
    telemetry: config.telemetry,
  });
}

/**
 * A transport for a local Vivarium box (development and tests only; production
 * uses loom's SSRF-safe default). A box handle has no DNS record and the box
 * serves no `/.well-known/atproto-did`, so handle verification is answered
 * from the box (L13): DNS-over-HTTPS as "no record", the well-known file from
 * `com.atproto.identity.resolveHandle`, and `plc.directory` sent to the box.
 * Everything else passes through. Give it to both `atprotoOAuth` and
 * `atprotoIdentity`.
 */
export function vivariumTransport(
  box: string,
  { base = fetch }: { base?: typeof fetch } = {},
): typeof fetch {
  const origin = box.replace(/\/+$/, "");
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.hostname === "cloudflare-dns.com" || url.hostname === "dns.google")
      return Response.json({ Status: 3, Answer: [] });
    if (url.origin === "https://plc.directory")
      return base(new URL(url.pathname + url.search, origin), { method: request.method });
    if (url.pathname === "/.well-known/atproto-did" && url.hostname.endsWith(".vivarium.test")) {
      const lookup = new URL("/xrpc/com.atproto.identity.resolveHandle", origin);
      lookup.searchParams.set("handle", url.hostname);
      const answer = await base(lookup);
      if (!answer.ok) return new Response("not found", { status: 404 });
      const body = (await answer.json()) as { did: string };
      return new Response(body.did, { headers: { "content-type": "text/plain" } });
    }
    return base(request);
  }) as typeof fetch;
}

/**
 * Signed-in artists write to their own PDS with their grant. Never asked to
 * restore the app. The resolver drops a DID's cached repo when that account
 * signs out or in again (loom L12), so the default TTL is fine.
 */
export function personalRepos(
  oauth: Instance,
  options: Pick<Config, "telemetry"> = {},
): RepoResolver {
  return oauthRepoResolver({ client: oauth.client, telemetry: options.telemetry });
}

/** Cached handle ↔ DID lookups (L9). */
export function createIdentity(
  options: { fetch?: typeof fetch; plcDirectoryUrl?: string; development?: boolean } = {},
): Identity {
  return atprotoIdentity({ cache: {}, ...options });
}

/** The handle a DID currently names, or the DID itself when it can't be resolved. */
export async function handleOf(identity: Identity, did: string): Promise<string> {
  try {
    return (await identity.resolveHandleOf?.(did as Did)) ?? did;
  } catch {
    return did;
  }
}

/** The DID behind a handle (or the DID itself), or null when it doesn't resolve. */
export async function didOf(identity: Identity, handleOrDid: string): Promise<string | null> {
  if (handleOrDid.startsWith("did:")) return handleOrDid;
  try {
    return await identity.resolveHandle(handleOrDid);
  } catch {
    return null;
  }
}

/** The PDS a DID's repo lives on, from its DID document's `#atproto_pds` service. */
export async function pdsOf(identity: Identity, did: string): Promise<string> {
  const document = await identity.resolveDid(did as Did);
  const services = Array.isArray(document.service)
    ? (document.service as { id?: string; serviceEndpoint?: unknown }[])
    : [];
  const pds = services.find(
    (service) => service.id === "#atproto_pds" || service.id === `${did}#atproto_pds`,
  );
  if (typeof pds?.serviceEndpoint !== "string") throw new Error(`${did} names no PDS`);
  return pds.serviceEndpoint;
}
