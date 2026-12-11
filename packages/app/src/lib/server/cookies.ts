import type { Cookies } from "@sveltejs/kit";
import { LOOM_OAUTH_BINDING_COOKIE, LOOM_SESSION_COOKIE } from "@ecc/loom";

/** A sign-in flow is only valid for this long, in this browser. */
export const BINDING_MAX_AGE = 10 * 60;
/** Matches the store's default 30-day Loom session. */
export const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

const secure = (url: URL) => url.protocol === "https:";

export function setBinding(cookies: Cookies, url: URL, binding: string): void {
  cookies.set(LOOM_OAUTH_BINDING_COOKIE, binding, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: secure(url),
    maxAge: BINDING_MAX_AGE,
  });
}

export function setSession(cookies: Cookies, url: URL, sessionId: string): void {
  cookies.set(LOOM_SESSION_COOKIE, sessionId, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: secure(url),
    maxAge: SESSION_MAX_AGE,
  });
}

/** Only a path on this site is a valid place to return to. */
export function safeReturn(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return "/";
  return value;
}
