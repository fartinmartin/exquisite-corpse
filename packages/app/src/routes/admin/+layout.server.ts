import { redirect } from "@sveltejs/kit";
import { isAdmin } from "#lib/server/admin.ts";
import type { LayoutServerLoad } from "./$types";

/** Every admin route needs the cookie; only the login page is open. */
export const load: LayoutServerLoad = ({ cookies, url }) => {
  const authed = isAdmin(cookies);
  if (!authed && url.pathname !== "/admin/login") redirect(307, "/admin/login");
  return { authed };
};
