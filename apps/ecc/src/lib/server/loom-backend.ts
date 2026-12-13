// No `#lib` aliases or `$app` imports here: the scheduled flush function
// (`netlify/functions/flush.ts`) imports this file directly.
import pg from "pg";
import {
  DEFAULT_APP_DID,
  appPasswordSession,
  appPdsRepo,
  createClient,
  createIdentity,
  createMemoryBackend,
  createOAuth,
  createPoolDatabase,
  createPostgresBackend,
  chooseStore,
  oauthConfigFromEnv,
  oauthKeysetFromEnv,
  pdsOf,
  personalRepos,
  publishLexicons,
  rebuildIndex,
  seedFixtures,
  vivariumTransport,
  type AtprotoOAuth,
  type LoomBackend,
  type LoomClient,
  type PoolDatabase,
} from "@ecc/core/server";

export const APP_HANDLE = process.env.ECC_SERVICE_HANDLE ?? "exquisitecorpse.club";
export const APP_DID = process.env.ECC_SERVICE_DID ?? DEFAULT_APP_DID;

export interface AppLoom extends LoomBackend {
  readonly client: LoomClient;
  readonly appDid: string;
  readonly appHandle: string;
  readonly oauth: AtprotoOAuth;
}

/**
 * `serve` is the SvelteKit server: it publishes the lexicons and, on the
 * memory store, rebuilds the index at boot. `flush` is the scheduled function:
 * it only needs a backend to drain.
 */
export type BootMode = "serve" | "flush";

/**
 * One pool, and one pinned-connection wrapper over it, per function instance
 * (L2): the Store, the outbox and the OAuth stores all share it.
 */
let database: { readonly url: string; readonly db: PoolDatabase } | undefined;

function sharedDatabase(url: string): PoolDatabase {
  if (database?.url !== url) {
    // Netlify Database is Neon behind a pooler; a handful of connections is plenty per instance.
    database = { url, db: createPoolDatabase(new pg.Pool({ connectionString: url, max: 5 })) };
  }
  return database.db;
}

export async function openBackend(mode: BootMode): Promise<AppLoom> {
  const store = chooseStore(process.env);
  const db = store.kind === "postgres" ? sharedDatabase(store.url) : undefined;

  // With `ECC_SERVICE_PDS` the app's records live on a real PDS (Vivarium
  // locally), written with the server's own credential (L1).
  const service = process.env.ECC_SERVICE_PDS;
  const appRepo = service
    ? appPdsRepo({
        service,
        token: appPasswordSession({
          service,
          identifier: process.env.ECC_SERVICE_IDENTIFIER ?? APP_HANDLE,
          password: process.env.ECC_SERVICE_PASSWORD ?? "",
          ...(process.env.ECC_PLC_URL ? { fetch: vivariumTransport(process.env.ECC_PLC_URL) } : {}),
        }),
      })
    : undefined;

  const keyset = await oauthKeysetFromEnv(process.env);
  const oauth = createOAuth({
    ...oauthConfigFromEnv(process.env),
    ...(keyset ? { keyset } : {}),
    ...(db ? { db } : {}),
  });
  const backend =
    db && appRepo
      ? await createPostgresBackend({
          appDid: APP_DID,
          db,
          auth: oauth,
          personal: personalRepos(oauth),
          appRepo,
        })
      : await createMemoryBackend({
          appDid: APP_DID,
          auth: oauth,
          personal: personalRepos(oauth),
          ...(appRepo ? { appRepo } : {}),
        });
  const client = createClient(backend.backend, { appDid: APP_DID });

  if (mode === "serve") {
    if (appRepo) {
      await publishLexicons(appRepo, APP_DID);
      // The memory index is empty at every boot; a Postgres index persists, so
      // rebuilding it is a choice (`ECC_REBUILD_ON_BOOT=1`, e.g. after a
      // restore), never a cold-start cost.
      if (!db || process.env.ECC_REBUILD_ON_BOOT === "1") {
        const report = await rebuildIndex({
          client,
          appDid: APP_DID,
          appRepo,
          pdsFor: (did) => pdsOf(identity, did),
          extraDids: (process.env.ECC_REBUILD_DIDS ?? "")
            .split(",")
            .map((did) => did.trim())
            .filter(Boolean),
          ...(process.env.ECC_PLC_URL ? { fetch: vivariumTransport(process.env.ECC_PLC_URL) } : {}),
        });
        console.log(
          `index rebuilt from ${report.sources.length} repos: ${report.sections} sections, ${report.corpses} corpses, ${report.likes} likes` +
            (report.skipped.length || report.failed.length
              ? `; ${report.skipped.length} skipped, ${report.failed.length} failed`
              : ""),
        );
      }
    } else {
      await seedFixtures(backend.store, { appDid: APP_DID });
    }
  }
  return { ...backend, client, appDid: APP_DID, appHandle: APP_HANDLE, oauth };
}

export const identity = createIdentity({
  development: !process.env.ECC_OAUTH_CLIENT_ID,
  ...(process.env.ECC_PLC_URL
    ? {
        fetch: vivariumTransport(process.env.ECC_PLC_URL),
        plcDirectoryUrl: process.env.ECC_PLC_URL,
      }
    : {}),
});
