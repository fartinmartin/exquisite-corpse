import { error, redirect } from "@sveltejs/kit";
import { LOOM_OAUTH_BINDING_COOKIE, createOAuthBinding } from "@ecc/loom";
import { getLoom } from "#lib/server/loom.ts";
import { safeReturn, setBinding } from "#lib/server/cookies.ts";
import type { RequestHandler } from "./$types";

/** Start sign-in: `/login?handle=alice.bsky.social&return=/gallery`. */
export const GET: RequestHandler = async ({ url, cookies }) => {
  const handle = (url.searchParams.get("handle") ?? "").trim().replace(/^@/, "");
  if (!handle) error(400, "enter your atproto handle");

  const { oauth } = await getLoom();
  // Binds the flow to this browser: the callback must present the same cookie.
  const binding = createOAuthBinding();
  setBinding(cookies, url, binding);

  const authorization = await oauth.authorize(handle, { binding, state: safeReturn(url.searchParams.get("return")) });
  if (authorization instanceof Error) {
    cookies.delete(LOOM_OAUTH_BINDING_COOKIE, { path: "/" });
    error(400, `couldn't start sign-in for ${handle}`);
  }
  redirect(303, authorization.toString(), { external: true });
};
