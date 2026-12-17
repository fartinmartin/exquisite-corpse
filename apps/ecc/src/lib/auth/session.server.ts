import { getRequestEvent } from "$app/server";
import { error, type RequestEvent } from "@sveltejs/kit";
import { OAuth } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";

/**
 * What a session lookup reads: the request's cookies and its URL (the session
 * cookie's name depends on https). A remote query may not read `event.url`, so
 * the URL comes from `event.request`.
 */
export type SessionEvent = Pick<RequestEvent, "cookies" | "request">;

/** The signed-in artist behind this request's session cookie, or undefined for a guest. */
export async function getActor(
  event: SessionEvent = getRequestEvent(),
): Promise<{ did: string } | undefined> {
  const { backend } = await getLoom();
  return OAuth.actorFromCookies(backend, event.cookies, {
    name: OAuth.browserFlow(undefined).sessionCookieName(new URL(event.request.url)),
  });
}

/** Throws 401 for a guest. */
export async function requireActor(): Promise<{ did: string }> {
  const actor = await getActor();
  if (!actor) error(401, "sign in first");
  return actor;
}
