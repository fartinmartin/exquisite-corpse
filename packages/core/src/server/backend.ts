export * as Backend from "./backend.js";

import {
  createBackend,
  memoryAdapters,
  memoryRepos,
  serviceRepos,
  type Atproto,
  type Auth,
  type Backend as LoomBackend,
  type Did,
  type RepoResolver,
  type Store,
} from "@loom-sdk/app";
import { createPoolDatabase, postgresAdapters, type PublishQueue } from "@loom-sdk/app/node";
import { Functions } from "./functions/index.js";
import { Model } from "./model.js";

export interface Options {
  /** The app account: guests draw here, and every corpse is assembled here. */
  readonly appDid: string;
  readonly now?: () => number;
  readonly random?: () => number;
  /**
   * Who a request is. Defaults to nobody. The app passes its sign-in
   * (`OAuth.create`), so a session cookie authenticates a signed-in
   * artist. The app account is a service actor and never goes through this.
   */
  readonly auth?: Auth;
  /**
   * Where every actor but the app writes. Defaults to a memory repo per DID;
   * the app passes the sign-in's `repos` so a signed-in artist's section is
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
  /** Postgres only: the queue a drain empties. It remembers the repos it writes to. */
  readonly publishQueue?: PublishQueue;
}

export interface Memory extends Instance {
  readonly repos: ReturnType<typeof memoryRepos>;
}

export { createPoolDatabase, type PostgresPool } from "@loom-sdk/app/node";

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
function reposFor(
  options: Options,
  appRepo: Atproto,
  personal: RepoResolver | undefined,
): RepoResolver {
  return serviceRepos({
    services: { [options.appDid as Did]: appRepo },
    ...(personal === undefined ? {} : { personal }),
  });
}

/**
 * A memory backend with one actor-bound repo per DID. The server holds the
 * app's repo (D2); a signed-in artist gets their own repo. Publishing into a
 * repo other than the acting DID is still refused by loom (L1).
 */
export async function createMemory(options: Options): Promise<Memory> {
  // Validates records and computes the CIDs a real PDS would, so strongRefs hold up.
  const repos = memoryRepos();
  const functions = Functions.create(options);
  const adapters = await memoryAdapters({
    auth: options.auth,
    repos: reposFor(
      options,
      options.appRepo ?? repos.of(options.appDid as Did),
      options.personal ?? repos,
    ),
  });

  const backend = await createBackend({ app: Model.app, functions, adapters });
  return { backend, functions, store: adapters.store, appDid: options.appDid, repos };
}

/**
 * The backend on Postgres (L2): the Store and the publish queue on one shared
 * pinned-connection database, so rows and staged effects commit together. The
 * records go to real repos (`appRepo`, `personal`), never to memory. A
 * serverless host drains `publishQueue` from a scheduled function.
 */
export async function createPostgres(options: PostgresOptions): Promise<Instance> {
  const functions = Functions.create(options);
  const adapters = await postgresAdapters({
    db: options.db,
    auth: options.auth,
    repos: reposFor(options, options.appRepo, options.personal),
  });
  const backend = await createBackend({ app: Model.app, functions, adapters });
  return {
    backend,
    functions,
    store: adapters.store,
    appDid: options.appDid,
    publishQueue: adapters.publishQueue,
  };
}
