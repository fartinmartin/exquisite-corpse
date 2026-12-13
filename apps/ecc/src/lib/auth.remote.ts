import * as v from "valibot";
import { invalid, redirect } from "@sveltejs/kit";
import { form, getRequestEvent } from "$app/server";
import { ECC_OAUTH_BINDING_COOKIE, ECC_SESSION_COOKIE, createOAuthBinding } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";
import { clearViewerHint, safeReturn, setBinding } from "#lib/server/cookies.ts";

/**
 * Sign out: revoke the grant and every loom session for the account, clear the
 * cookie, and go back to `return` (same-origin paths only; see `safeReturn`).
 * A remote form, so SvelteKit's origin check keeps another site from signing
 * you out, and it works without JavaScript.
 */
export const logout = form(v.object({ return: v.optional(v.string()) }), async (data) => {
  const { cookies } = getRequestEvent();
  const session = cookies.get(ECC_SESSION_COOKIE);
  if (session) {
    const { oauth } = await getLoom();
    await oauth.signOut(session).catch(() => {});
  }
  cookies.delete(ECC_SESSION_COOKIE, { path: "/" });
  clearViewerHint(cookies);
  redirect(303, safeReturn(data.return));
});

/**
 * Start sign-in: binds the flow to this browser with a cookie (the callback
 * must present it), then sends the artist to their own PDS to authorize.
 */
export const login = form(
  v.object({ handle: v.optional(v.string(), ""), return: v.optional(v.string()) }),
  async (data, issue) => {
    const handle = data.handle.trim().replace(/^@/, "");
    if (!handle) invalid(issue.handle("enter your handle"));

    const { cookies, url } = getRequestEvent();
    const { oauth } = await getLoom();
    const binding = createOAuthBinding();
    setBinding(cookies, url, binding);

    const authorization = await oauth.authorize(handle, {
      binding,
      state: safeReturn(data.return),
    });
    if (authorization instanceof Error) {
      cookies.delete(ECC_OAUTH_BINDING_COOKIE, { path: "/" });
      invalid(issue.handle(`couldn't start sign-in for ${handle}`));
    }
    // the PDS's authorize page is on another origin; SvelteKit 3 refuses that without `external`
    redirect(303, authorization.toString(), { external: true });
  },
);
