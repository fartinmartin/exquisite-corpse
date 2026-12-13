import { palette } from "@ecc/core/shapes";
import { error } from "@sveltejs/kit";
import { ECC_OAUTH_BINDING_COOKIE } from "@ecc/core/server";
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
  return landOn(safeReturn(signedIn.state));
};

/**
 * Go to `target` without an HTTP redirect. Netlify appends the request's query
 * string (state, iss, code) to the `Location` of any redirect that doesn't have a
 * query of its own, so a clean `redirect(303, "/")` ends up as
 * `/?state=...&iss=...&code=...` in the address bar. A tiny page that navigates
 * with `location.replace` keeps the URL clean and drops the callback from
 * history; the meta refresh covers a browser without JavaScript.
 */
function landOn(target: string): Response {
  const attribute = target
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
  const script = JSON.stringify(target).replaceAll("<", "\\u003c");
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="referrer" content="no-referrer" />
    <meta http-equiv="refresh" content="0;url=${attribute}" />
    <title>signing in…</title>
    <style>html { background: ${palette.sky}; }</style>
    <script>location.replace(${script});</script>
  </head>
  <body><noscript><a href="${attribute}">continue</a></noscript></body>
</html>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}
