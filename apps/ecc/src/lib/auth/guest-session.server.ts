import { randomBytes } from "node:crypto";
import { dev } from "$app/env";
import type { Cookies } from "@sveltejs/kit";
import { createGuestSessions } from "@ecc/core/server";

export const enabled =
  dev && process.env.ECC_FIXTURES === "1" && process.env.ECC_GUEST_SESSION_FIXTURE === "1";

// Loom names the cookie `<cookiePrefix>_guest` and does not tell us, so this repeats it.
const name = "ecc_guest";
const maxAgeSeconds = 3600;
const configuredSecret = process.env.ECC_GUEST_SESSION_SECRET;
const guests = enabled
  ? createGuestSessions({
      cookiePrefix: "ecc",
      // the fixture is for `vite dev` over http, so no `__Host-` name
      secure: false,
      audience: "ecc:fixture",
      secret: configuredSecret ? Buffer.from(configuredSecret, "base64") : randomBytes(32),
      maxAgeSeconds,
    })
  : undefined;

/** A guest ID is an ECC identifier, with no ATProto actor or repo. */
export function read(cookies: Cookies) {
  return guests?.read(cookies);
}

export async function ensure(cookies: Cookies, url: URL): Promise<void> {
  if (guests === undefined || (await guests.read(cookies)) !== undefined) return;
  const { token } = await guests.issue();
  cookies.set(name, token, {
    path: "/",
    httpOnly: true,
    secure: url.protocol === "https:",
    sameSite: "lax",
    maxAge: maxAgeSeconds,
  });
}
