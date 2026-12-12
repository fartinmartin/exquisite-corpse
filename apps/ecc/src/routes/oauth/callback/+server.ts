import { error, redirect } from "@sveltejs/kit";
import { ECC_OAUTH_BINDING_COOKIE } from "@ecc/loom";
import { getLoom, handleForDid, warmHandles } from "#lib/server/loom.ts";
import { safeReturn, setSession, setViewerHint } from "#lib/server/cookies.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async ({ url, cookies }) => {
  const binding = cookies.get(ECC_OAUTH_BINDING_COOKIE);
  if (binding === undefined) error(400, "this sign-in didn't start in this browser. try again");

  const { oauth } = await getLoom();
  const signedIn = await oauth.callback(url.searchParams, { binding });
  cookies.delete(ECC_OAUTH_BINDING_COOKIE, { path: "/" });
  if (signedIn instanceof Error) {
    // A person who pressed "deny" lands here too.
    error(400, "sign-in didn't go through");
  }

  // The browser only ever holds a loom session token, never an atproto token.
  setSession(cookies, url, signedIn.sessionId);
  // A UI hint so the header can show the account on first paint (see `setViewerHint`).
  await warmHandles([signedIn.did]).catch(() => {});
  const handle = handleForDid(signedIn.did);
  if (handle !== signedIn.did) setViewerHint(cookies, url, handle);
  const target = safeReturn(signedIn.state);
  // TEMPORARY (2026-12-12): see hooks.server.ts.
  console.info(
    "[oauth-callback]",
    JSON.stringify({ target, hasState: signedIn.state !== undefined }),
  );
  redirect(303, target);
};
