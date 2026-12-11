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

/** plc.directory lookups go to the box; everything else passes through. */
export const vivariumFetch: typeof fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.origin === "https://plc.directory") return fetch(new URL(url.pathname + url.search, VIVARIUM_URL), init);
  return fetch(input, init);
};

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
