import { Collections, type Did } from "@ecc/core/server";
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

/** DID → verified handle. A DID without one is missing, and links as itself (D9). */
export type Handles = ReadonlyMap<string, string>;

/** The handles of these DIDs, for the views that link `/@handle`. */
export async function resolveHandles(dids: Iterable<string>): Promise<Handles> {
  const others = [...new Set(dids)].filter((did) => did !== APP_DID) as Did[];
  const found = await identity.resolveHandles?.(others);
  return new Map<string, string>([...(found ?? []), [APP_DID, APP_HANDLE]]);
}

/** Resolve a route's handle segment: the app's, a DID, or any handle that resolves (L9). */
export async function didForHandle(handle: string): Promise<string | null> {
  if (handle === APP_HANDLE) return APP_DID;
  if (handle.startsWith("did:")) return handle;
  const did = await identity.resolveHandle(handle);
  return did instanceof Error ? null : did;
}

/** The record URI of a section or corpse in the app repo. */
export function appUri(
  collection: "club.exquisitecorpse.section" | "club.exquisitecorpse.corpse",
  rkey: string,
): string {
  return Collections.uri(APP_DID, collection, rkey);
}
