import {
  DEFAULT_CLUB_DID,
  assertMemoryBackendAllowed,
  appPasswordSession,
  clubPdsRepo,
  createClient,
  createIdentity,
  createMemoryBackend,
  createOAuth,
  didOf,
  handleOf,
  loopbackConfig,
  pdsOf,
  personalRepos,
  publishLexicons,
  rebuildIndex,
  seedFixtures,
  vivariumTransport,
  type AtprotoOAuth,
  type LoomClient,
  type MemoryBackend,
} from "@ecc/loom";

/**
 * The app's loom backend. One per process, created lazily.
 *
 * Until the Postgres store and durable outbox arrive in Phase 7 (L2) the only
 * backend is the memory store, which the server refuses to use without
 * `ECC_FIXTURES=1`.
 */
export const CLUB_HANDLE = process.env.ECC_CLUB_HANDLE ?? "exquisitecorpse.club";
export const CLUB_DID = process.env.ECC_CLUB_DID ?? DEFAULT_CLUB_DID;

export interface AppLoom extends MemoryBackend {
  readonly client: LoomClient;
  readonly clubDid: string;
  readonly clubHandle: string;
  readonly oauth: AtprotoOAuth;
}

let pending: Promise<AppLoom> | undefined;

export function getLoom(): Promise<AppLoom> {
  pending ??= open();
  return pending;
}

async function open(): Promise<AppLoom> {
  assertMemoryBackendAllowed(process.env);

  // With `ECC_CLUB_SERVICE` the club's records live on a real PDS (Vivarium
  // locally), written with the server's own credential (L1). The index is still
  // memory until Phase 7, so it is rebuilt from the repos at boot (D3, D13).
  const service = process.env.ECC_CLUB_SERVICE;
  const clubRepo = service
    ? clubPdsRepo({
        service,
        token: appPasswordSession({
          service,
          identifier: process.env.ECC_CLUB_IDENTIFIER ?? CLUB_HANDLE,
          password: process.env.ECC_CLUB_PASSWORD ?? "",
          ...(process.env.ECC_PLC_URL ? { fetch: vivariumTransport(process.env.ECC_PLC_URL) } : {}),
        }),
      })
    : undefined;

  const oauth = createOAuth(oauthConfig());
  const backend = await createMemoryBackend({
    clubDid: CLUB_DID,
    auth: oauth,
    personal: personalRepos(oauth),
    ...(clubRepo ? { clubRepo } : {}),
  });
  const client = createClient(backend.backend, { clubDid: CLUB_DID });
  if (clubRepo) {
    await publishLexicons(clubRepo, CLUB_DID);
    const report = await rebuildIndex({
      client,
      clubDid: CLUB_DID,
      clubRepo,
      pdsFor: (did) => pdsOf(identity, did),
      extraDids: (process.env.ECC_REBUILD_DIDS ?? "").split(",").map((did) => did.trim()).filter(Boolean),
      ...(process.env.ECC_PLC_URL ? { fetch: vivariumTransport(process.env.ECC_PLC_URL) } : {}),
    });
    console.log(
      `index rebuilt from ${report.sources.length} repos: ${report.sections} sections, ${report.corpses} corpses, ${report.likes} likes` +
        (report.skipped.length || report.failed.length ? `; ${report.skipped.length} skipped, ${report.failed.length} failed` : ""),
    );
  } else {
    await seedFixtures(backend.store, { clubDid: CLUB_DID });
  }
  return { ...backend, client, clubDid: CLUB_DID, clubHandle: CLUB_HANDLE, oauth };
}

/**
 * Where the OAuth client lives. Production and previews name the exact
 * metadata and callback URLs (`ECC_OAUTH_CLIENT_ID`, `ECC_OAUTH_REDIRECT_URI`);
 * with neither set it is the loopback client of `vite dev` (L3).
 *
 * `ECC_PLC_URL` points DID and handle lookups at a local Vivarium (plc.directory,
 * DNS and the well-known file are answered from the box; development only).
 */
function oauthConfig(): Parameters<typeof createOAuth>[0] {
  const secret = process.env.ECC_OAUTH_SECRET || undefined;
  const configured = process.env.ECC_OAUTH_CLIENT_ID && process.env.ECC_OAUTH_REDIRECT_URI;
  const urls = configured
    ? { clientId: process.env.ECC_OAUTH_CLIENT_ID!, redirectUri: process.env.ECC_OAUTH_REDIRECT_URI! }
    : loopbackConfig(`http://127.0.0.1:${process.env.PORT ?? 5173}`);
  return {
    ...urls,
    ...(secret ? { secret, dbPath: process.env.ECC_OAUTH_DB ?? ".data/oauth.sqlite" } : {}),
    development: !configured,
    ...(process.env.ECC_PLC_URL ? { fetch: vivariumTransport(process.env.ECC_PLC_URL) } : {}),
  };
}

const identity = createIdentity({
  development: !process.env.ECC_OAUTH_CLIENT_ID,
  ...(process.env.ECC_PLC_URL ? { fetch: vivariumTransport(process.env.ECC_PLC_URL), plcDirectoryUrl: process.env.ECC_PLC_URL } : {}),
});

/** DID → handle for every DID seen so far, so views can link `/@handle` without awaiting. */
const handles = new Map<string, string>([[CLUB_DID, CLUB_HANDLE]]);

/** Resolve (and remember) the handles of these DIDs. Call before mapping rows to views. */
export async function warmHandles(dids: Iterable<string>): Promise<void> {
  await Promise.all(
    [...new Set(dids)]
      .filter((did) => !handles.has(did))
      .map(async (did) => {
        const handle = await handleOf(identity, did);
        // An unresolved DID is not remembered, so a later request tries again.
        if (handle !== did) handles.set(did, handle);
      }),
  );
}

/** The handle for a DID once warmed; the DID itself works wherever a handle does (D9). */
export function handleForDid(did: string): string {
  return handles.get(did) ?? did;
}

/** Resolve a route's handle segment: the club's, a DID, or any handle that resolves (L9). */
export async function didForHandle(handle: string): Promise<string | null> {
  if (handle === CLUB_HANDLE) return CLUB_DID;
  const did = await didOf(identity, handle);
  if (did !== null && !handle.startsWith("did:")) handles.set(did, handle);
  return did;
}

/** The record URI of a section or corpse in the club repo. */
export function clubUri(collection: "club.exquisitecorpse.section" | "club.exquisitecorpse.corpse", rkey: string): string {
  return `at://${CLUB_DID}/${collection}/${rkey}`;
}
