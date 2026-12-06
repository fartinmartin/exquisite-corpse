import { isAdmin } from "#lib/server/admin.ts";
import type { LayoutServerLoad } from "./$types";

/** Whether to offer "sign out" in the admin header. */
export const load: LayoutServerLoad = ({ cookies }) => {
  return { authed: isAdmin(cookies) };
};
