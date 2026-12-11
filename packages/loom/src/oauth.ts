import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import {
  LOOM_OAUTH_BINDING_COOKIE,
  LOOM_SESSION_COOKIE,
  actorFromCookies,
  atprotoIdentity,
  atprotoOAuth,
  clearSessionCookie,
  createOAuthBinding,
  memoryOAuthStores,
  oauthRepoResolver,
  sqliteOAuthStores,
  type AtprotoOAuth,
  type Did,
  type Identity,
  type RepoResolver,
} from "@loom-sdk/app";
import { LIKE_COLLECTION, SECTION_COLLECTION } from "./constants.js";

export { LOOM_OAUTH_BINDING_COOKIE, LOOM_SESSION_COOKIE, actorFromCookies, createOAuthBinding, clearSessionCookie };
export type { AtprotoOAuth };

/**
 * What a signed-in artist grants the site: write their own sections and likes,
 * and upload the drawing's JSON blob. The corpse goes to the club's repo with
 * the server's own credential (L1), so the grant has no club scope.
 */
export const REQUIRED_SCOPES = [`repo:${SECTION_COLLECTION}`, `repo:${LIKE_COLLECTION}`, "blob:application/json"] as const;
export const OAUTH_SCOPE = ["atproto", ...REQUIRED_SCOPES].join(" ");

export interface OAuthConfig {
  /** The metadata URL (production) or the loopback client id (local development). */
  readonly clientId: string;
  readonly redirectUri: string;
  /** Secret that encrypts stored grants. Required for the sqlite store. */
  readonly secret?: string;
  /** SQLite file for grants and sessions. Absent: memory stores (tests only). */
  readonly dbPath?: string;
  /** Allows loopback and `http:` endpoints. Local development only. */
  readonly development?: boolean;
  /** Transport for DID, PAR and token requests; a test or Vivarium rewrites plc.directory here. */
  readonly fetch?: typeof fetch;
}

/**
 * The loopback client for `vite dev`: ATProto allows only the literal
 * `http://localhost` client id with its metadata in the query, and a loopback
 * IP redirect.
 */
export function loopbackConfig(origin = "http://127.0.0.1:5173"): Pick<OAuthConfig, "clientId" | "redirectUri"> {
  const redirectUri = new URL("/oauth/callback", origin).href;
  return {
    clientId: `http://localhost?${new URLSearchParams({ redirect_uri: redirectUri, scope: OAUTH_SCOPE })}`,
    redirectUri,
  };
}

export function createOAuth(config: OAuthConfig): AtprotoOAuth {
  let stores: ReturnType<typeof memoryOAuthStores> | ReturnType<typeof sqliteOAuthStores>;
  if (config.dbPath === undefined) {
    stores = memoryOAuthStores();
  } else {
    if (!config.secret) throw new Error("ECC_OAUTH_SECRET is required to keep OAuth grants on disk");
    mkdirSync(dirname(config.dbPath), { recursive: true });
    stores = sqliteOAuthStores({ path: config.dbPath, secret: config.secret });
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
    ...(config.development ? { development: true } : {}),
    ...(config.fetch === undefined ? {} : { fetch: config.fetch }),
  });
}

/**
 * Signed-in artists write to their own PDS with their grant. Never asked to
 * restore the club.
 *
 * `ttlMs: 0` restores the session on every call. With the default 5-minute
 * cache a sign-out followed by a sign-in keeps using the repo handle built from
 * the old grant, and the PDS refuses it ("DPoP proof key does not match token
 * binding"). See "Edges hit" in the plan.
 */
export function personalRepos(oauth: AtprotoOAuth): RepoResolver {
  return oauthRepoResolver({ client: oauth.client, ttlMs: 0 });
}

/** Cached handle ↔ DID lookups (L9). */
export function createIdentity(options: { fetch?: typeof fetch; plcDirectoryUrl?: string; development?: boolean } = {}): Identity {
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
