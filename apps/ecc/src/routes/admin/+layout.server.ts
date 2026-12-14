import { getActor } from "#lib/auth/session.server.ts";
import { adminDids } from "#lib/server/admin.ts";
import type { LayoutServerLoad } from "./$types";

/**
 * Who is looking: an allowlisted admin, a signed-in account that isn't one, or
 * a guest. The admin pages show a sign-in page to everyone but the first; the
 * remote functions refuse them regardless (`requireAdmin`).
 */
export const load: LayoutServerLoad = async ({ cookies }) => {
  const actor = await getActor(cookies);
  const authed = actor !== undefined && adminDids().has(actor.did);
  return { authed, signedInAs: actor && !authed ? actor.did : null };
};
