import { Admin } from "@ecc/core";
import { error, type Cookies } from "@sveltejs/kit";

const COOKIE = "ecc_admin";

/** Admin sessions last a day. Checked server-side: the cookie's own expiry is only a hint. */
export const SESSION_MS = Admin.SESSION_MS;

function secret(): string {
  const value = process.env.ECC_ADMIN_PASSWORD;
  if (!value) throw new Error("ECC_ADMIN_PASSWORD is not set");
  return value;
}

/** Signs a timestamp so the cookie can be verified without server storage. */
export function adminToken(): string {
  return Admin.signAdminToken(secret());
}

export function isAdmin(cookies: Cookies): boolean {
  const token = cookies.get(COOKIE);
  if (!token) return false;
  return Admin.verifyAdminToken(token, secret());
}

/** Constant-time password check against `ECC_ADMIN_PASSWORD`. */
export function checkPassword(password: string): boolean {
  return Admin.checkPassword(password, secret());
}

/** Throws 401 unless the current request carries a valid admin cookie. */
export function requireAdmin(cookies: Cookies): void {
  if (!isAdmin(cookies)) error(401, "not authorised");
}

export { COOKIE as ADMIN_COOKIE };
