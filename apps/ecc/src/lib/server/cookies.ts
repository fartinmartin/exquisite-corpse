import type { Cookies } from "@sveltejs/kit";
import { ECC_OAUTH_BINDING_COOKIE, ECC_SESSION_COOKIE, sessionLifetimeMsFromEnv } from "@ecc/loom";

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

/** Only a path on this site is a valid place to return to. */
export function safeReturn(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\"))
    return "/";
  return value;
}
