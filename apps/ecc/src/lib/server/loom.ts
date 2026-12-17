import { Collections, OAuth } from "@ecc/core/server";
import { APP_DID, APP_HANDLE, identity, openBackend, type AppLoom } from "./loom-backend.ts";

export { APP_DID, APP_HANDLE, type AppLoom };

/**
 * The app's loom backend. One per process, created lazily. Postgres when a
 * database URL is set (`NETLIFY_DB_URL`, or `ECC_DATABASE_URL`); otherwise the
 * memory store, which the server refuses to use without `ECC_FIXTURES=1`.
 */
let pending: Promise<AppLoom> | undefined;

export function getLoom(): Promise<AppLoom> {
  pending ??= openBackend("serve");
  return pending;
}

/** DID → handle for every DID seen so far, so views can link `/@handle` without awaiting. */
const handles = new Map<string, string>([[APP_DID, APP_HANDLE]]);

/** Resolve (and remember) the handles of these DIDs. Call before mapping rows to views. */
export async function warmHandles(dids: Iterable<string>): Promise<void> {
  await Promise.all(
    [...new Set(dids)]
      .filter((did) => !handles.has(did))
      .map(async (did) => {
        const handle = await OAuth.handleOf(identity, did);
        // An unresolved DID is not remembered, so a later request tries again.
        if (handle !== did) handles.set(did, handle);
      }),
  );
}

/** The handle for a DID once warmed; the DID itself works wherever a handle does (D9). */
export function handleForDid(did: string): string {
  return handles.get(did) ?? did;
}

/** Resolve a route's handle segment: the app's, a DID, or any handle that resolves (L9). */
export async function didForHandle(handle: string): Promise<string | null> {
  if (handle === APP_HANDLE) return APP_DID;
  const did = await OAuth.didOf(identity, handle);
  if (did !== null && !handle.startsWith("did:")) handles.set(did, handle);
  return did;
}

/** The record URI of a section or corpse in the app repo. */
export function appUri(
  collection: "club.exquisitecorpse.section" | "club.exquisitecorpse.corpse",
  rkey: string,
): string {
  return Collections.uri(APP_DID, collection, rkey);
}
