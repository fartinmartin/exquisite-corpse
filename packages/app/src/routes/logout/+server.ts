import { redirect } from "@sveltejs/kit";
import { ECC_SESSION_COOKIE } from "@ecc/loom";
import { getLoom } from "#lib/server/loom.ts";
import { safeReturn } from "#lib/server/cookies.ts";
import type { RequestHandler } from "./$types";

/** POST only: SvelteKit's origin check keeps another site from signing you out. */
export const POST: RequestHandler = async ({ cookies, url }) => {
  const session = cookies.get(ECC_SESSION_COOKIE);
  if (session) {
    const { oauth } = await getLoom();
    // Revokes the grant and every loom session for the account.
    await oauth.signOut(session).catch(() => {});
  }
  cookies.delete(ECC_SESSION_COOKIE, { path: "/" });
  redirect(303, safeReturn(url.searchParams.get("return")));
};
