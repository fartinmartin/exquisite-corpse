import type { Cookies } from "@sveltejs/kit";
import { OAuth } from "@ecc/core/server";

/** The viewer hint lives as long as the session cookie it describes. */
const SESSION_MAX_AGE = OAuth.sessionLifetimeMsFromEnv(process.env) / 1000;

const secure = (url: URL) => url.protocol === "https:";

/**
 * The viewer hint: the handle only, readable by the page so the header can show
 * the account on first paint. UI only. It is never trusted for authorization
 * (anyone can forge it); `getViewer()` confirms or corrects it, and the session
 * cookie is what actually authorizes.
 */
export const VIEWER_HINT_COOKIE = "ecc_viewer";

export function setViewerHint(cookies: Cookies, url: URL, handle: string): void {
  cookies.set(VIEWER_HINT_COOKIE, handle, {
    path: "/",
    httpOnly: false,
    sameSite: "lax",
    secure: secure(url),
    maxAge: SESSION_MAX_AGE,
  });
}

export function clearViewerHint(cookies: Cookies): void {
  cookies.delete(VIEWER_HINT_COOKIE, { path: "/" });
}
