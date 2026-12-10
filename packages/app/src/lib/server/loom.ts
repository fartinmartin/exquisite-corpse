import {
  DEFAULT_CLUB_DID,
  createClient,
  createMemoryBackend,
  seedFixtures,
  type LoomClient,
  type MemoryBackend,
} from "@ecc/loom";

/**
 * The app's loom backend. One per process, created lazily.
 *
 * Phase 4 runs on the memory store with `ECC_FIXTURES=1`; the Postgres store
 * and the durable outbox arrive in Phase 7 (L2). Without fixtures the process
 * needs `ECC_CLUB_DID` and a real store, which this phase does not wire yet.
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
  if (process.env.ECC_FIXTURES !== "1" && process.env.ECC_CLUB_DID === undefined) {
    throw new Error("loom needs ECC_FIXTURES=1 or ECC_CLUB_DID until the Postgres backend lands (Phase 7)");
  }

  const backend = await createMemoryBackend({ clubDid: CLUB_DID });
  if (process.env.ECC_FIXTURES === "1") {
    await seedFixtures(backend.store, { clubDid: CLUB_DID });
  }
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
