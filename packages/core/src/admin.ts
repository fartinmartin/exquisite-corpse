import { createHmac, timingSafeEqual } from "node:crypto";

/** Admin sessions last a day. Checked server-side: the cookie's own expiry is only a hint. */
export const SESSION_MS = 24 * 60 * 60 * 1000;

function hmac(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

/** Signs a timestamp so the token can be verified without server storage. */
export function signAdminToken(secret: string, now = Date.now()): string {
  const issued = now.toString();
  return `${issued}.${hmac(issued, secret)}`;
}

/** True when the token was signed with `secret` and is younger than a day. */
export function verifyAdminToken(token: string, secret: string, now = Date.now()): boolean {
  const [issued, signature] = token.split(".");
  if (!issued || !signature) return false;

  // A signed but old token (say, from a leaked cookie) is rejected.
  const age = now - Number(issued);
  if (!Number.isFinite(age) || age < 0 || age > SESSION_MS) return false;

  const expected = hmac(issued, secret);
  const actual = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (actual.length !== wanted.length) return false;
  return timingSafeEqual(actual, wanted);
}

/**
 * Constant-time password check. Both sides are HMAC'd first so the comparison
 * is always over equal-length buffers, whatever was typed.
 */
export function checkPassword(password: string, expected: string): boolean {
  return timingSafeEqual(Buffer.from(hmac(password, expected)), Buffer.from(hmac(expected, expected)));
}
