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
  /** The club account: guests draw here, and every corpse is assembled here. */
  readonly clubDid: string;
  readonly now?: () => number;
  readonly random?: () => number;
  /** Tests and fixtures keep the store to inspect or seed rows. */
  readonly store?: Store;
  /**
   * Who a request is. Defaults to "always the club". The app passes the OAuth
   * adapter (`atprotoOAuth`), so a session cookie authenticates a signed-in
   * artist. The club is a service actor and never goes through this.
   */
  readonly auth?: Auth;
  /**
   * Where every actor but the club writes. Defaults to a memory repo per DID;
   * the app passes `oauthRepoResolver` so a signed-in artist's section is
   * published to their own PDS with their grant. It must not be asked to
   * restore the club DID: the club's repo is routed to the service repo.
   */
  readonly personal?: RepoResolver;
  /**
   * The club's repo. Defaults to a memory repo; Phase 6 passes `pdsRepo` with
   * the club's credential, so the club's records land on a real PDS.
   */
  readonly clubRepo?: Atproto;
}

export interface MemoryBackend {
  readonly backend: Backend<typeof tables, EccFunctions>;
  readonly functions: EccFunctions;
  readonly store: Store;
  readonly clubDid: string;
  readonly repos: Map<string, MemoryRepo>;
}

export const DEFAULT_CLUB_DID = "did:plc:clubexquisitecorpse00000";

/**
 * The memory store forgets every drawing on restart, so a server may only run
 * on it with sample data. A club DID alone is not a backend.
 *
 * @throws Error unless `ECC_FIXTURES=1`
 */
export function assertMemoryBackendAllowed(env: Readonly<Record<string, string | undefined>>): void {
  if (env.ECC_FIXTURES === "1") return;
  throw new Error(
    "there is no persistent loom backend yet (Phase 7), so this server would lose every drawing: set ECC_FIXTURES=1 to run on sample data",
  );
}

/**
 * A memory backend with one actor-bound repo per DID. The server holds the
 * club's repo (D2); a signed-in artist gets their own repo. Publishing into a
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

  // The production shape (L1): the club's repo is a credential the server
  // holds, and every other actor gets their own repo.
  const resolver: RepoResolver = serviceRepoResolver({
    services: new Map([[options.clubDid as Did, options.clubRepo ?? repoFor(options.clubDid)]]),
    personal: options.personal ?? {
      forActor: (actor) => repoFor(actor.did),
      forRead: (_actor, repo) => repoFor(repo),
    },
  });

  const functions = createFunctions({
    clubDid: options.clubDid,
    now: options.now,
    random: options.random,
  });

  const adapters = await serverAdapters({
    store,
    auth: options.auth ?? { authenticate: async () => ({ did: options.clubDid as Did }) },
    repos: resolver,
    groups: createMemoryGroups({}),
    spaces: createMemorySpaces(),
  });

  const backend = await createBackend({ tables, functions, adapters });
  return { backend, functions, store, clubDid: options.clubDid, repos };
}
