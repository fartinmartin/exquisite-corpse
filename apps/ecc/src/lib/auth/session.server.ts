import { getRequestEvent } from "$app/server";
import { error, type RequestEvent } from "@sveltejs/kit";
import { getLoom } from "#lib/server/loom.ts";

/** What a session lookup reads: the request's cookies. */
export type SessionEvent = Pick<RequestEvent, "cookies">;

/** The signed-in artist behind this request's session cookie, or undefined for a guest. */
export async function getActor(
  event: SessionEvent = getRequestEvent(),
): Promise<{ did: string } | undefined> {
  const { signIn } = await getLoom();
  return signIn.actor(event.cookies);
}

/** Throws 401 for a guest. */
export async function requireActor(): Promise<{ did: string }> {
  const actor = await getActor();
  if (!actor) error(401, "sign in first");
  return actor;
}
