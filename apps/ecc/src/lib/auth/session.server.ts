import { getRequestEvent } from "$app/server";
import { error, type RequestEvent } from "@sveltejs/kit";
import { OAuth } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";

/** The signed-in artist behind this request's session cookie, or undefined for a guest. */
/** What a session lookup reads: the request's cookies and its origin (the session cookie's name depends on https). */
export type SessionEvent = Pick<RequestEvent, "cookies" | "url">;

export async function getActor(
  { cookies, url }: SessionEvent = getRequestEvent(),
): Promise<{ did: string } | undefined> {
  const { backend } = await getLoom();
  return OAuth.actorFromCookies(
    backend,
    cookies,
    OAuth.browserFlow(undefined).sessionCookieName(url),
  );
}

/** Throws 401 for a guest. */
export async function requireActor(): Promise<{ did: string }> {
  const actor = await getActor();
  if (!actor) error(401, "sign in first");
  return actor;
}
