export * as OAuth from "./oauth.js";

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Key } from "@atproto/oauth-client-node";
import { deriveScopes, type AtprotoNetwork } from "@loom-sdk/app";
import {
  createSignIn,
  keysetFromJwks,
  memoryOAuthStores,
  nodeNetwork,
  postgresOAuthStores,
  sqliteOAuthStores,
  type PostgresOAuthDatabase,
  type SignIn,
  type SignInOptions,
} from "@loom-sdk/app/node";
import { vivariumNetwork } from "@loom-sdk/app/vivarium";
import { Collections } from "./collections.js";
import { Model } from "./model.js";

/**
 * ECC's own cookie names (`ecc_session`, `ecc_oauth_binding`; `__Host-` first
 * over https). Loom defaults to `loom_*`, and browsers do not isolate cookies by
 * port, so two loom apps on one host would share a session cookie.
 */
const COOKIE_PREFIX = "ecc";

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

export type Instance = SignIn;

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
  /**
   * The app's origin. It decides whether cookies are `Secure` and, without
   * `clientId`, names atproto's loopback client.
   */
  readonly url: string;
  /** The metadata URL of a deployed client. Absent: the loopback client id. */
  readonly clientId?: string;
  /** Absent: `<url>/oauth/callback`. */
  readonly redirectUri?: string;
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
  readonly telemetry?: SignInOptions["telemetry"];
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
    : nodeNetwork({ development: !isConfigured(env) });
}

/**
 * Where the OAuth client lives. Production and previews name the exact
 * metadata and callback URLs (`ECC_OAUTH_CLIENT_ID`, `ECC_OAUTH_REDIRECT_URI`);
 * with neither set it is the loopback client of `vite dev` (L3).
 */
export function configFromEnv(env: Readonly<Record<string, string | undefined>>): Config {
  const secret = env.ECC_OAUTH_SECRET || undefined;
  const redirectUri = env.ECC_OAUTH_REDIRECT_URI!;
  const urls = isConfigured(env)
    ? {
        // the session cookie is set on the callback's origin
        url: URL.canParse(redirectUri) ? new URL(redirectUri).origin : redirectUri,
        clientId: env.ECC_OAUTH_CLIENT_ID!,
        redirectUri,
      }
    : { url: `http://127.0.0.1:${env.PORT ?? 5173}` };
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

/**
 * Sign-in: the backend's `auth`, each artist's repo (`repos`: their own PDS,
 * with their grant; never asked to restore the app) and the cookie half of the
 * OAuth flow. The session cookie lives as long as the loom session behind it
 * (14 days for a public client, 180 for a confidential one).
 */
export function create(config: Config): Instance {
  return createSignIn({
    url: config.url,
    ...(config.clientId === undefined ? {} : { clientId: config.clientId }),
    ...(config.redirectUri === undefined ? {} : { redirectUri: config.redirectUri }),
    cookiePrefix: COOKIE_PREFIX,
    scope: OAUTH_SCOPE,
    requiredScopes: OAUTH_SCOPE.split(" "),
    stores: storesFor(config),
    ...(config.keyset === undefined ? {} : { keyset: [...config.keyset] }),
    // without one, loom uses its SSRF-safe fetch and allows loopback only on a loopback `url`
    ...(config.network === undefined ? {} : { network: config.network }),
    telemetry: config.telemetry,
  });
}
