import type { Cookies } from "@sveltejs/kit";
import {
  ECC_OAUTH_BINDING_COOKIE,
  ECC_SESSION_COOKIE,
  sessionLifetimeMsFromEnv,
} from "@ecc/core/server";

/** A sign-in flow is only valid for this long, in this browser. */
export const BINDING_MAX_AGE = 10 * 60;
/**
 * The session cookie lives as long as the loom session behind it: 180 days with
 * a confidential client (`ECC_OAUTH_PRIVATE_KEY`), 14 days (the public-client
 * cap) without. The store TTL uses the same function.
 */
export const SESSION_MAX_AGE = sessionLifetimeMsFromEnv(process.env) / 1000;

const secure = (url: URL) => url.protocol === "https:";

export function setBinding(cookies: Cookies, url: URL, binding: string): void {
  cookies.set(ECC_OAUTH_BINDING_COOKIE, binding, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: secure(url),
    maxAge: BINDING_MAX_AGE,
  });
}

export function setSession(cookies: Cookies, url: URL, sessionId: string): void {
  cookies.set(ECC_SESSION_COOKIE, sessionId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: secure(url),
    maxAge: SESSION_MAX_AGE,
  });
}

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

export { safeReturn } from "#lib/return-path.ts";
