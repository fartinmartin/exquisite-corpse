import {
  DEFAULT_CLUB_DID,
  assertMemoryBackendAllowed,
  createClient,
  createMemoryBackend,
  seedFixtures,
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
}

let pending: Promise<AppLoom> | undefined;

export function getLoom(): Promise<AppLoom> {
  pending ??= open();
  return pending;
}

async function open(): Promise<AppLoom> {
  assertMemoryBackendAllowed(process.env);

  const backend = await createMemoryBackend({ clubDid: CLUB_DID });
  await seedFixtures(backend.store, { clubDid: CLUB_DID });
  const client = createClient(backend.backend, { clubDid: CLUB_DID });
  return { ...backend, client, clubDid: CLUB_DID, clubHandle: CLUB_HANDLE };
}

/** The club's handle in fixtures; a signed-in artist's DID is its own URL segment. */
export function handleForDid(did: string, clubDid = CLUB_DID, clubHandle = CLUB_HANDLE): string {
  return did === clubDid ? clubHandle : did;
}

/** Resolve a route's handle segment. L9 replaces the club-only mapping. */
export function didForHandle(handle: string, clubDid = CLUB_DID, clubHandle = CLUB_HANDLE): string | null {
  if (handle.startsWith("did:")) return handle;
  if (handle === clubHandle) return clubDid;
  return null;
}

/** The record URI of a section or corpse in the club repo. */
export function clubUri(collection: "club.exquisitecorpse.section" | "club.exquisitecorpse.corpse", rkey: string): string {
  return `at://${CLUB_DID}/${collection}/${rkey}`;
}
