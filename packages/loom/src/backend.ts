import {
  cidForBlob,
  cidForRecord,
  createBackend,
  createMemoryGroups,
  createMemoryRepo,
  createMemorySpaces,
  createMemoryStore,
  serverAdapters,
  serviceRepoResolver,
  type Atproto,
  type Auth,
  type Backend,
  type Did,
  type MemoryRepo,
  type RepoResolver,
  type Store,
} from "@loom-sdk/app";
import { createFunctions, type EccFunctions } from "./functions.js";
import { tables } from "./model.js";

export interface MemoryBackendOptions {
  /** The app account: guests draw here, and every corpse is assembled here. */
  readonly appDid: string;
  readonly now?: () => number;
  readonly random?: () => number;
  /** Tests and fixtures keep the store to inspect or seed rows. */
  readonly store?: Store;
  /**
   * Who a request is. Defaults to "always the app". The app passes the OAuth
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

export interface MemoryBackend {
  readonly backend: Backend<typeof tables, EccFunctions>;
  readonly functions: EccFunctions;
  readonly store: Store;
  readonly appDid: string;
  readonly repos: Map<string, MemoryRepo>;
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
    "there is no persistent loom backend yet (Phase 7), so this server would lose every drawing: set ECC_FIXTURES=1 to run on sample data",
  );
}

/**
 * A memory backend with one actor-bound repo per DID. The server holds the
 * app's repo (D2); a signed-in artist gets their own repo. Publishing into a
 * repo other than the acting DID is still refused by loom (L1).
 */
export async function createMemoryBackend(options: MemoryBackendOptions): Promise<MemoryBackend> {
  const store = options.store ?? createMemoryStore();
  const repos = new Map<string, MemoryRepo>();

  const repoFor = (did: string): MemoryRepo => {
    let repo = repos.get(did);
    if (repo === undefined) {
      // The CIDs a real PDS would compute, so strongRefs hold up.
      repo = createMemoryRepo(did as Did, { cid: cidForRecord, blobCid: cidForBlob });
      repos.set(did, repo);
    }
    return repo;
  };

  // The production shape (L1): the app's repo is a credential the server
  // holds, and every other actor gets their own repo.
  const resolver: RepoResolver = serviceRepoResolver({
    services: new Map([[options.appDid as Did, options.appRepo ?? repoFor(options.appDid)]]),
    personal: options.personal ?? {
      forActor: (actor) => repoFor(actor.did),
      forRead: (_actor, repo) => repoFor(repo),
    },
  });

  const functions = createFunctions({
    appDid: options.appDid,
    now: options.now,
    random: options.random,
  });

  const adapters = await serverAdapters({
    store,
    auth: options.auth ?? { authenticate: async () => ({ did: options.appDid as Did }) },
    repos: resolver,
    groups: createMemoryGroups({}),
    spaces: createMemorySpaces(),
  });

  const backend = await createBackend({ tables, functions, adapters });
  return { backend, functions, store, appDid: options.appDid, repos };
}
