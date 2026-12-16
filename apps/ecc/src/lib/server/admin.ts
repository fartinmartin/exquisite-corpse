import { getRequestEvent } from "$app/server";
import { error } from "@sveltejs/kit";
import { getActor, type SessionEvent } from "#lib/auth/session.server.ts";

/** `ECC_ADMIN_DIDS`: comma-separated DIDs allowed into /admin (D10). */
export function adminDids(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ReadonlySet<string> {
  return new Set(
    (env.ECC_ADMIN_DIDS ?? "")
      .split(",")
      .map((did) => did.trim())
      .filter(Boolean),
  );
}

/** The signed-in admin's DID, or undefined for everyone else (guests and signed-in non-admins). */
export async function adminDid(
  event: SessionEvent = getRequestEvent(),
): Promise<string | undefined> {
  const actor = await getActor(event);
  return actor && adminDids().has(actor.did) ? actor.did : undefined;
}

export async function isAdmin(event: SessionEvent): Promise<boolean> {
  return (await adminDid(event)) !== undefined;
}

/** Throws 401 unless the request's session is an allowlisted admin. Returns their DID. */
export async function requireAdmin(event: SessionEvent): Promise<string> {
  const did = await adminDid(event);
  if (did === undefined) error(401, "not authorised");
  return did;
}
