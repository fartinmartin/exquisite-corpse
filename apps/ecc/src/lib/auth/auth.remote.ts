import * as v from "valibot";
import { invalid, redirect } from "@sveltejs/kit";
import { form, getRequestEvent } from "$app/server";
import { OAuth } from "@ecc/core/server";
import { getLoom } from "#lib/server/loom.ts";
import { clearViewerHint } from "./cookies.server.ts";
import { safeReturn } from "./return-path.ts";

/**
 * Sign out: revoke the grant and every loom session for the account, clear the
 * cookie, and go back to `return` (same-origin paths only; see `safeReturn`).
 * A remote form, so SvelteKit's origin check keeps another site from signing
 * you out, and it works without JavaScript.
 */
export const logout = form(v.object({ return: v.optional(v.string()) }), async (data) => {
  const { cookies, url } = getRequestEvent();
  const { oauth } = await getLoom();
  // The browser is signed out whatever happens; a failed revocation is only logged.
  const failure = await OAuth.browserFlow(oauth).end(cookies, url);
  if (failure) console.warn("sign-out:", failure.message, failure.cause);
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
    const authorization = await OAuth.browserFlow(oauth).begin(cookies, {
      url,
      handle,
      returnTo: safeReturn(data.return),
    });
    if (authorization instanceof Error)
      invalid(issue.handle(`couldn't start sign-in for ${handle}`));
    // the PDS's authorize page is on another origin; SvelteKit 3 refuses that without `external`
    redirect(303, authorization.toString(), { external: true });
  },
);
