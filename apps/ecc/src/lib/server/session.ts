import { getRequestEvent } from "$app/server";
import { error, type Cookies } from "@sveltejs/kit";
import { ECC_SESSION_COOKIE, actorFromCookies } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";

/** The signed-in artist behind this request's session cookie, or undefined for a guest. */
export async function getActor(
  cookies: Cookies = getRequestEvent().cookies,
): Promise<{ did: string } | undefined> {
  const { backend } = await getLoom();
  return actorFromCookies(backend, cookies, ECC_SESSION_COOKIE);
}

/** Throws 401 for a guest. */
export async function requireActor(): Promise<{ did: string }> {
  const actor = await getActor();
  if (!actor) error(401, "sign in first");
  return actor;
}
