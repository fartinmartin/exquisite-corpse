import { vivariumTransport } from "../../src/oauth.js";

/**
 * A running Vivarium (`pnpm run dev:pds` in the loom checkout) that OAuth tests
 * sign in against. Set `VIVARIUM_URL`; the tests skip without it.
 */
export const VIVARIUM_URL = process.env.VIVARIUM_URL?.replace(/\/+$/, "");

export interface Account {
  did: string;
  handle: string;
}

export async function createAccount(handle: string): Promise<Account> {
  const response = await fetch(`${VIVARIUM_URL}/xrpc/localhost.vivarium.createAccount`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ handle: `${handle}.vivarium.test` }),
  });
  if (!response.ok) throw new Error(`createAccount ${response.status}: ${await response.text()}`);
  return (await response.json()) as Account;
}

/** DID, DNS and well-known lookups are answered from the box (L13); see `vivariumTransport`. */
export const vivariumFetch: typeof fetch = vivariumTransport(VIVARIUM_URL ?? "http://localhost:2583");

const decode = (value: string) =>
  value.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

const attr = (tag: string, name: string) => new RegExp(`\\b${name}="([^"]*)"`, "i").exec(tag)?.[1];

function form(html: string, actionPart: string): { action: string; fields: URLSearchParams } {
  for (const match of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const action = attr(match[1] ?? "", "action");
    if (action === undefined || !action.includes(actionPart)) continue;
    const fields = new URLSearchParams();
    for (const input of (match[2] ?? "").matchAll(/<input\b[^>]*>/gi)) {
      const name = attr(input[0], "name");
      if (name !== undefined) fields.set(name, decode(attr(input[0], "value") ?? ""));
    }
    return { action: decode(action), fields };
  }
  throw new Error(`no form posting to ${actionPart}`);
}

async function post(target: { action: string; fields: URLSearchParams }, extra: Record<string, string>): Promise<Response> {
  const body = new URLSearchParams(target.fields);
  for (const [key, value] of Object.entries(extra)) body.set(key, value);
  return fetch(target.action, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
    redirect: "manual",
  });
}

/** Walks the PDS's sign-in and consent pages and returns the callback's query. */
export async function approve(authorizationUrl: URL, account: Account): Promise<URLSearchParams> {
  const signInPage = await (await fetch(authorizationUrl)).text();
  const consentPage = await (await post(form(signInPage, "/oauth/authorize/sign-in"), { account: account.handle })).text();
  const decided = await post(form(consentPage, "/oauth/authorize/decide"), { decision: "allow" });
  const location = decided.headers.get("location");
  if (decided.status !== 303 || !location) throw new Error(`consent answered ${decided.status}`);
  return new URL(location).searchParams;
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

export async function xrpc(method: string, nsid: string, token: string | undefined, body?: unknown): Promise<Response> {
  return fetch(`${VIVARIUM_URL}/xrpc/${nsid}`, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
