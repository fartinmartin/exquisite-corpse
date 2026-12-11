import { error, redirect } from "@sveltejs/kit";
import { LOOM_OAUTH_BINDING_COOKIE } from "@ecc/loom";
import { getLoom } from "#lib/server/loom.ts";
import { safeReturn, setSession } from "#lib/server/cookies.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, cookies }) => {
  const binding = cookies.get(LOOM_OAUTH_BINDING_COOKIE);
  if (binding === undefined) error(400, "this sign-in didn't start in this browser; start again");

  const { oauth } = await getLoom();
  const signedIn = await oauth.callback(url.searchParams, { binding });
  cookies.delete(LOOM_OAUTH_BINDING_COOKIE, { path: "/" });
  if (signedIn instanceof Error) {
    // A person who pressed "deny" lands here too.
    error(400, "sign-in didn't go through");
  }

  // The browser only ever holds a loom session token, never an atproto token.
  setSession(cookies, url, signedIn.sessionId);
  redirect(303, safeReturn(signedIn.state));
};
