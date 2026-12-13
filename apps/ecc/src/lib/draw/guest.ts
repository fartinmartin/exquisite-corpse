export const GUEST_HANDLE_COOKIE = "ecc_guest_handle";
export const COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  maxAge: 60 * 60 * 24 * 365,
};
