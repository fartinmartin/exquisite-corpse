// No `#lib` aliases or `$app` imports here: the scheduled flush function
// (`netlify/functions/flush.ts`) imports this file directly.
import pg from "pg";
import { Backend, Client, Fixtures, OAuth, Pds, atprotoIdentity } from "@ecc/core/server";

export const APP_HANDLE = process.env.ECC_SERVICE_HANDLE ?? "exquisitecorpse.club";
export const APP_DID = process.env.ECC_SERVICE_DID ?? Backend.DEFAULT_APP_DID;

export interface AppLoom extends Backend.Instance {
  readonly client: Client.Instance;
  readonly appDid: string;
  readonly appHandle: string;
  readonly oauth: OAuth.Instance;
}

/**
 * `serve` is the SvelteKit server: it publishes the lexicons and, on the
 * memory store, rebuilds the index at boot. `flush` is the scheduled function:
 * it only needs a backend to drain.
 */
export type BootMode = "serve" | "flush";

/** How every adapter reaches ATProto: the public network, or the box `ECC_PLC_URL` names. */
const network = OAuth.networkFromEnv(process.env);

/** Cached handle and DID lookups (L9). */
export const identity = atprotoIdentity({ network });

/**
 * One pool, and one pinned-connection wrapper over it, per function instance
 * (L2): the Store, the outbox and the OAuth stores all share it.
 */
let database: { readonly url: string; readonly db: Backend.PoolDatabase } | undefined;

function sharedDatabase(url: string): Backend.PoolDatabase {
  if (database?.url !== url) {
    // Netlify Database is Neon behind a pooler; a handful of connections is plenty per instance.
    database = {
      url,
      db: Backend.createPoolDatabase(new pg.Pool({ connectionString: url, max: 5 })),
    };
  }
  return database.db;
}

export async function openBackend(mode: BootMode): Promise<AppLoom> {
  const store = Backend.chooseStore(process.env);
  const db = store.kind === "postgres" ? sharedDatabase(store.url) : undefined;
  const config = OAuth.configFromEnv(process.env);

  // With `ECC_SERVICE_PDS` the app's records live on a real PDS (Vivarium
  // locally), written with the server's own credential (L1).
  const service = process.env.ECC_SERVICE_PDS;
  let appRepo: ReturnType<typeof Pds.appRepo> | undefined;
  if (service) {
    const session = Pds.appPasswordSession({
      service,
      identifier: process.env.ECC_SERVICE_IDENTIFIER ?? APP_HANDLE,
      password: process.env.ECC_SERVICE_PASSWORD ?? "",
      network,
    });
    appRepo = Pds.appRepo({
      service,
      network,
      telemetry: config.telemetry,
      token: () => session.token(),
    });
  }

  const keyset = await OAuth.keysetFromEnv(process.env);
  const oauth = OAuth.create({
    ...config,
    ...(keyset ? { keyset } : {}),
    ...(db ? { db } : {}),
  });
  const backend =
    db && appRepo
      ? await Backend.createPostgres({
          appDid: APP_DID,
          db,
          auth: oauth,
          personal: OAuth.personalRepos(oauth, config),
          appRepo,
        })
      : await Backend.createMemory({
          appDid: APP_DID,
          auth: oauth,
          personal: OAuth.personalRepos(oauth, config),
          ...(appRepo ? { appRepo } : {}),
        });
  const client = Client.create(backend.backend, { appDid: APP_DID });

  if (mode === "serve") {
    if (appRepo) {
      await Pds.publishLexicons(appRepo, APP_DID);
      // The memory index is empty at every boot; a Postgres index persists, so
      // rebuilding it is a choice (`ECC_REBUILD_ON_BOOT=1`, e.g. after a
      // restore), never a cold-start cost.
      if (!db || process.env.ECC_REBUILD_ON_BOOT === "1") {
        const report = await Pds.rebuildIndex({
          client,
          appDid: APP_DID,
          appRepo,
          pdsFor: async (did) =>
            (await identity.resolvePds?.(did)) ?? new Error("this resolver cannot name a PDS"),
          extraDids: (process.env.ECC_REBUILD_DIDS ?? "")
            .split(",")
            .map((did) => did.trim())
            .filter(Boolean),
          network,
        });
        console.log(
          `index rebuilt from ${report.sources.length} repos: ${report.sections} sections, ${report.corpses} corpses, ${report.likes} likes` +
            (report.skipped.length || report.failed.length
              ? `; ${report.skipped.length} skipped, ${report.failed.length} failed`
              : ""),
        );
      }
    } else {
      await Fixtures.seed(backend.store, { appDid: APP_DID });
    }
  }
  return { ...backend, client, appDid: APP_DID, appHandle: APP_HANDLE, oauth };
}
