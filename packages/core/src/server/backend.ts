export * as Backend from "./backend.js";

import {
  createBackend,
  createPoolDatabase,
  denyAuth,
  memoryAdapters,
  postgresAdapters,
  serviceRepoResolver,
  type Atproto,
  type Auth,
  type Backend as LoomBackend,
  type Did,
  type PublishQueue,
  type RepoResolver,
  type Store,
} from "@loom-sdk/app";
import { createMemoryRepo, type MemoryRepo } from "@loom-sdk/app/adapters";
import { assertValidRecordWrite } from "@loom-sdk/app/lexicons";
import { cidForBlob, cidForRecord } from "@loom-sdk/app/repo";
import { Functions } from "./functions/index.js";
import { Model } from "./model.js";

export interface Options {
  /** The app account: guests draw here, and every corpse is assembled here. */
  readonly appDid: string;
  readonly now?: () => number;
  readonly random?: () => number;
  /**
   * Who a request is. Defaults to nobody (`denyAuth`). The app passes the OAuth
   * adapter (`atprotoOAuth`), so a session cookie authenticates a signed-in
   * artist. The app account is a service actor and never goes through this.
   */
  readonly auth?: Auth;
  /**
   * Where every actor but the app writes. Defaults to a memory repo per DID;
   * the app passes `oauthRepoResolver` so a signed-in artist's section is
   * published to their own PDS with their grant. It must not be asked to
   * restore the app DID: the app's repo is routed to the service repo.
   */
  readonly personal?: RepoResolver;
  /**
   * The app's repo. Defaults to a memory repo; Phase 6 passes `pdsRepo` with
   * the app's credential, so the app's records land on a real PDS.
   */
  readonly appRepo?: Atproto;
}

export interface Instance {
  readonly backend: LoomBackend<typeof Model.tables, Functions.Instance>;
  readonly functions: Functions.Instance;
  readonly store: Store;
  readonly appDid: string;
  /** Postgres only: the publish queue and the repos a drain writes to. */
  readonly publishing?: { readonly queue: PublishQueue; readonly repos: RepoResolver };
}

export interface Memory extends Instance {
  readonly repos: Map<string, MemoryRepo>;
}

export { createPoolDatabase, type PostgresPool } from "@loom-sdk/app";

/** The pinned-connection database `postgresAdapters` and `postgresOAuthStores` share. */
export type PoolDatabase = ReturnType<typeof createPoolDatabase>;

export interface PostgresOptions extends Options {
  /** One `createPoolDatabase(pool)` per function instance, shared with the OAuth stores. */
  readonly db: PoolDatabase;
  /** Required: a Postgres index over memory repos would publish nowhere. */
  readonly appRepo: Atproto;
  /** Absent for a process that only writes the app's repo (the import). */
  readonly personal?: RepoResolver;
  /** Absent: nobody signs in. */
  readonly auth?: Auth;
}

/**
 * The connection string of the database, or `undefined` for the memory store.
 * Netlify Database injects `NETLIFY_DB_URL`; `ECC_DATABASE_URL` is for local
 * and other hosts and wins when both are set.
 */
export function databaseUrl(env: Readonly<Record<string, string | undefined>>): string | undefined {
  return env.ECC_DATABASE_URL || env.NETLIFY_DB_URL || undefined;
}

export const DEFAULT_APP_DID = "did:plc:appexquisitecorpse000000";

/**
 * The memory store forgets every drawing on restart, so a server may only run
 * on it with sample data. A app DID alone is not a backend.
 *
 * @throws Error unless `ECC_FIXTURES=1`
 */
export function assertMemoryBackendAllowed(
  env: Readonly<Record<string, string | undefined>>,
): void {
  if (env.ECC_FIXTURES === "1") return;
  throw new Error(
    "this server would lose every drawing on the memory store: set a database (NETLIFY_DB_URL or ECC_DATABASE_URL) or ECC_FIXTURES=1 to run on sample data",
  );
}

/**
 * Which store the server runs on. A database URL means Postgres, and then
 * `ECC_SERVICE_PDS` is required (records must go somewhere real) and
 * `ECC_FIXTURES=1` is refused (sample data must never reach a real database).
 * Without one, the memory store, which only `ECC_FIXTURES=1` allows.
 *
 * @throws Error for each of the refused combinations
 */
export function chooseStore(
  env: Readonly<Record<string, string | undefined>>,
): { kind: "postgres"; url: string } | { kind: "memory" } {
  const url = databaseUrl(env);
  if (url === undefined) {
    assertMemoryBackendAllowed(env);
    return { kind: "memory" };
  }
  if (env.ECC_FIXTURES === "1")
    throw new Error("ECC_FIXTURES=1 seeds sample data and must not run against a database");
  if (!env.ECC_SERVICE_PDS)
    throw new Error("a database needs the app's PDS: set ECC_SERVICE_PDS (and its credentials)");
  return { kind: "postgres", url };
}

/** The service-repo resolver (L1): the app's repo is a credential the server holds. */
function resolverFor(
  options: Options,
  appRepo: Atproto,
  personal: RepoResolver | undefined,
): RepoResolver {
  return serviceRepoResolver({
    services: new Map([[options.appDid as Did, appRepo]]),
    ...(personal === undefined ? {} : { personal }),
  });
}

/**
 * A memory backend with one actor-bound repo per DID. The server holds the
 * app's repo (D2); a signed-in artist gets their own repo. Publishing into a
 * repo other than the acting DID is still refused by loom (L1).
 */
export async function createMemory(options: Options): Promise<Memory> {
  const repos = new Map<string, MemoryRepo>();

  const repoFor = (did: string): MemoryRepo => {
    let repo = repos.get(did);
    if (repo === undefined) {
      // The CIDs a real PDS would compute, so strongRefs hold up.
      repo = createMemoryRepo(did as Did, {
        cid: cidForRecord,
        blobCid: cidForBlob,
        validateRecord: assertValidRecordWrite,
      });
      repos.set(did, repo);
    }
    return repo;
  };

  const resolver = resolverFor(
    options,
    options.appRepo ?? repoFor(options.appDid),
    options.personal ?? {
      forActor: (actor) => repoFor(actor.did),
      forRead: (_actor, repo) => repoFor(repo),
    },
  );

  const functions = Functions.create(options);
  const adapters = await memoryAdapters({ auth: options.auth ?? denyAuth(), repos: resolver });

  const backend = await createBackend({
    tables: Model.tables,
    views: Model.views,
    functions,
    adapters,
  });
  return { backend, functions, store: adapters.store, appDid: options.appDid, repos };
}

/**
 * The backend on Postgres (L2): the Store and the publish queue on one shared
 * pinned-connection database, so rows and staged effects commit together. The
 * records go to real repos (`appRepo`, `personal`), never to memory. A
 * serverless host drains `publishing.queue` from a scheduled function.
 */
export async function createPostgres(options: PostgresOptions): Promise<Instance> {
  const functions = Functions.create(options);
  const adapters = await postgresAdapters({
    db: options.db,
    auth: options.auth ?? denyAuth(),
    repos: resolverFor(options, options.appRepo, options.personal),
  });
  const backend = await createBackend({
    tables: Model.tables,
    views: Model.views,
    functions,
    adapters,
  });
  return {
    backend,
    functions,
    store: adapters.store,
    appDid: options.appDid,
    publishing: { queue: adapters.publishQueue, repos: adapters.repos },
  };
}
