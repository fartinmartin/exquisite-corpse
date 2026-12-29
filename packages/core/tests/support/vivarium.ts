import {
  approve as walk,
  attachVivarium,
  vivariumUrl,
  type AttachedVivarium,
} from "@loom-sdk/atproto/testing";

/**
 * A running Vivarium (`pnpm run dev:pds` in the loom checkout) that OAuth tests
 * sign in against. Set `VIVARIUM_URL`; the tests skip without it.
 */
export const VIVARIUM_URL = vivariumUrl()?.replace(/\/+$/, "");

export interface Account {
  did: string;
  handle: string;
}

/** Loom's shipped helpers (`@loom-sdk/atproto/testing`): account creation, the consent walk and the box's network. */
const box: AttachedVivarium | undefined =
  VIVARIUM_URL === undefined ? undefined : await attachVivarium(VIVARIUM_URL);

export async function createAccount(handle: string): Promise<Account> {
  return box!.createAccount(handle);
}

/** The box's PLC, PDS and handles, for every adapter a test builds. */
export const network = box?.network;

/** Walks the PDS's sign-in and consent pages (shipped helper): the callback URL and what the consent page asked for. */
export async function approve(authorizationUrl: URL, account: Account) {
  return walk(authorizationUrl, { account: account.handle });
}

/** An access token for an account on the box (the box accepts any password). */
export async function sessionToken(account: Account): Promise<string> {
  const response = await fetch(`${VIVARIUM_URL}/xrpc/com.atproto.server.createSession`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ identifier: account.handle, password: "vivarium" }),
  });
  if (!response.ok) throw new Error(`createSession ${response.status}`);
  return ((await response.json()) as { accessJwt: string }).accessJwt;
}

export async function xrpc(
  method: string,
  nsid: string,
  token: string | undefined,
  body?: unknown,
): Promise<Response> {
  return fetch(`${VIVARIUM_URL}/xrpc/${nsid}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
