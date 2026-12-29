export * as OAuth from "./oauth.js";

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Key } from "@atproto/oauth-client-node";
import {
  actorFromCookies,
  atprotoNetwork,
  atprotoOAuth,
  createBrowserOAuthFlow,
  deriveScopes,
  keysetFromJwks,
  memoryOAuthStores,
  oauthRepoResolver,
  postgresOAuthStores,
  sqliteOAuthStores,
  type AtprotoNetwork,
  type PostgresOAuthDatabase,
  type AtprotoOAuth as Instance,
  type RepoResolver,
} from "@loom-sdk/app";
import { vivariumNetwork } from "@loom-sdk/app/testing";
import type { BrowserOAuthFlow } from "@loom-sdk/app/types";
import { Collections } from "./collections.js";
import { Model } from "./model.js";

/**
 * ECC's own cookie names (`ecc_session`, `ecc_oauth_binding`). Loom defaults to
 * `loom_*`, and browsers do not isolate cookies by port, so two loom apps on one
 * host would share a session cookie.
 */
const COOKIE_PREFIX = "ecc";

/** Which cookies this origin uses: over https the names carry `__Host-`. */
export function cookies(url: URL): { cookiePrefix: string; secure: boolean } {
  return { cookiePrefix: COOKIE_PREFIX, secure: url.protocol === "https:" };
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
 * each returning a `BrowserFlowError` rather than throwing. The session cookie
 * lives as long as the loom session behind it (`oauth.sessionMaxAge`: 14 days
 * for a public client, 180 for a confidential one).
 */
export function browserFlow(oauth: Instance | undefined): BrowserOAuthFlow {
  return createBrowserOAuthFlow({ oauth, cookiePrefix: COOKIE_PREFIX });
}

export { actorFromCookies };
export type { Instance };

/**
 * What a signed-in artist grants the site: write their own sections and likes,
 * and upload the drawing's JSON blob. The corpse goes to the app's repo with
 * the server's own credential (L1), so the grant has no app scope.
 */
export const OAUTH_SCOPE = deriveScopes(Model.tables, {
  collections: [Collections.SECTION_COLLECTION, Collections.LIKE_COLLECTION],
  blobs: ["application/json"],
});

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
  /** How ATProto is reached. Absent: the public network. */
  readonly network?: AtprotoNetwork;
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

/** Production and previews name the exact metadata and callback URLs. */
const isConfigured = (env: Readonly<Record<string, string | undefined>>) =>
  Boolean(env.ECC_OAUTH_CLIENT_ID && env.ECC_OAUTH_REDIRECT_URI);

/**
 * The network every adapter shares. `ECC_PLC_URL` is a local Vivarium box (its
 * PLC, PDS and handles); otherwise the public network, with loopback and `http:`
 * allowed only for the loopback client.
 */
export function networkFromEnv(env: Readonly<Record<string, string | undefined>>): AtprotoNetwork {
  return env.ECC_PLC_URL
    ? vivariumNetwork({ url: env.ECC_PLC_URL })
    : atprotoNetwork({ development: !isConfigured(env) });
}

/**
 * Where the OAuth client lives. Production and previews name the exact
 * metadata and callback URLs (`ECC_OAUTH_CLIENT_ID`, `ECC_OAUTH_REDIRECT_URI`);
 * with neither set it is the loopback client of `vite dev` (L3).
 */
export function configFromEnv(env: Readonly<Record<string, string | undefined>>): Config {
  const secret = env.ECC_OAUTH_SECRET || undefined;
  const urls = isConfigured(env)
    ? { clientId: env.ECC_OAUTH_CLIENT_ID!, redirectUri: env.ECC_OAUTH_REDIRECT_URI! }
    : loopbackConfig(`http://127.0.0.1:${env.PORT ?? 5173}`);
  return {
    ...urls,
    ...(secret ? { secret, dbPath: env.ECC_OAUTH_DB ?? ".data/oauth.sqlite" } : {}),
    network: networkFromEnv(env),
    ...(env.ECC_PUBLISH_TELEMETRY === "1" ? { telemetry: true } : {}),
  };
}

function storesFor(config: Config) {
  if (config.db !== undefined) {
    if (!config.secret)
      throw new Error("ECC_OAUTH_SECRET is required to keep OAuth grants in Postgres");
    return postgresOAuthStores({ db: config.db, secret: config.secret });
  }
  if (config.dbPath === undefined) return memoryOAuthStores();
  if (!config.secret) throw new Error("ECC_OAUTH_SECRET is required to keep OAuth grants on disk");
  mkdirSync(dirname(config.dbPath), { recursive: true });
  return sqliteOAuthStores({ path: config.dbPath, secret: config.secret });
}

export function create(config: Config): Instance {
  return atprotoOAuth({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scope: OAUTH_SCOPE,
    requiredScopes: OAUTH_SCOPE.split(" "),
    stores: storesFor(config),
    ...(config.keyset === undefined ? {} : { keyset: [...config.keyset] }),
    ...(config.network === undefined ? {} : { network: config.network }),
    telemetry: config.telemetry,
  });
}

/**
 * Signed-in artists write to their own PDS with their grant. Never asked to
 * restore the app. The resolver drops a DID's cached repo when that account
 * signs out or in again (loom L12), so the default TTL is fine.
 */
export function personalRepos(
  oauth: Instance,
  options: Pick<Config, "network" | "telemetry"> = {},
): RepoResolver {
  return oauthRepoResolver({
    client: oauth.client,
    network: options.network,
    telemetry: options.telemetry,
  });
}
