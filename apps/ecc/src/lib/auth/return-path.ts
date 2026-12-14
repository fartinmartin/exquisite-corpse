/**
 * Query params an OAuth authorization server appends to the callback. They are
 * single-use and must never travel on as part of a "where to go back to" path.
 */
export const OAUTH_PARAMS = ["state", "iss", "code", "error", "error_description"] as const;

/** `path?query#hash` without the OAuth callback params; other params and the path stay. */
export function stripOAuthParams(value: string): string {
  const base = "http://return.invalid";
  const url = new URL(value, base);
  for (const name of OAUTH_PARAMS) url.searchParams.delete(name);
  return url.pathname + url.search + url.hash;
}

/** Only a path on this site is a valid place to return to, minus any OAuth callback params. */
export function safeReturn(value: string | null | undefined): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\"))
    return "/";
  return stripOAuthParams(value);
}

/** True when the URL still carries the authorization server's callback query. */
export function hasOAuthCallback(url: { searchParams: { has(name: string): boolean } }): boolean {
  return ["iss", "code", "state"].every((name) => url.searchParams.has(name));
}
