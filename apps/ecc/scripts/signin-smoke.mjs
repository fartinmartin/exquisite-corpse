/**
 * HTTP smoke test for sign-in, draw, like and admin, against a running dev
 * server and a Vivarium (never a real account).
 *
 *   # in the loom checkout: pnpm run dev:pds   (note its port, e.g. 2583)
 *   # here, with the dev server on 127.0.0.1:5173:
 *   VIVARIUM_URL=http://localhost:2583 ECC_FIXTURES=1 ECC_PLC_URL=$VIVARIUM_URL \\
 *     ECC_ADMIN_DIDS=<admin did> pnpm exec vite dev --host 127.0.0.1 --port 5173
 *   VIVARIUM_URL=http://localhost:2583 SMOKE_ADMIN_DID=<admin did> SMOKE_ADMIN_HANDLE=<admin handle> \\
 *     node scripts/signin-smoke.mjs
 *   # For guest-session assertions, also pass ECC_GUEST_SESSION_FIXTURE=1 and
 *   # configure ECC_SERVICE_DID on both commands with a local Vivarium repo.
 *   # Link the Loom guest-accounts worktree before building @ecc/core.
 *   # Set the same ECC_GUEST_SESSION_SECRET on both dev servers to test restart.
 *
 * It makes one extra Vivarium account for the non-admin checks. The remote
 * function hashes are read from the dev server's transformed modules, so this
 * only works against `vite dev`.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const devalue = await import(
  createRequire(require.resolve("@sveltejs/kit/package.json")).resolve("devalue")
);
import { Fixtures } from "@ecc/core/server";
const PDS = process.env.VIVARIUM_URL ?? "http://localhost:2583";
const BASE = process.env.SMOKE_BASE ?? "http://127.0.0.1:5173";
const ADMIN_DID = process.env.SMOKE_ADMIN_DID,
  ADMIN_HANDLE = process.env.SMOKE_ADMIN_HANDLE;
const guestFixture = process.env.ECC_GUEST_SESSION_FIXTURE === "1";
const GUEST_SESSION = "ecc_guest_session";
if (!ADMIN_DID || !ADMIN_HANDLE)
  throw new Error("set SMOKE_ADMIN_DID and SMOKE_ADMIN_HANDLE (the account in ECC_ADMIN_DIDS)");
const created = await (
  await fetch(PDS + "/xrpc/localhost.vivarium.createAccount", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      handle: "smoke" + Date.now().toString(36).slice(-5) + ".vivarium.test",
    }),
  })
).json();
const OTHER_DID = created.did,
  OTHER_HANDLE = created.handle;
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log((ok ? "PASS" : "FAIL") + " " + name + (extra ? "  " + extra : ""));
  if (!ok) failures++;
};

class Jar {
  constructor() {
    this.c = new Map();
  }
  take(res) {
    for (const line of res.headers.getSetCookie()) {
      const [kv] = line.split(";");
      const i = kv.indexOf("=");
      const k = kv.slice(0, i),
        v = kv.slice(i + 1);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(line) || v === "") this.c.delete(k);
      else this.c.set(k, v);
    }
  }
  get header() {
    return [...this.c].map(([k, v]) => k + "=" + v).join("; ");
  }
}

const b64 = (s) => Buffer.from(s).toString("base64url");
async function http(jar, path, init = {}) {
  const res = await fetch(path.startsWith("http") ? path : BASE + path, {
    redirect: "manual",
    ...init,
    headers: { cookie: jar.header, ...init.headers },
  });
  jar.take(res);
  return res;
}
async function remote(jar, id, arg, kind) {
  if (kind === "query") {
    const res = await http(
      jar,
      "/_app/remote/" + id + (arg === undefined ? "" : "?payload=" + b64(devalue.stringify(arg))),
    );
    return unwrap(res);
  }
  const res = await http(jar, "/_app/remote/" + id, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE },
    body: JSON.stringify({
      payload: arg === undefined ? "" : b64(devalue.stringify(arg)),
      refreshes: [],
    }),
  });
  return unwrap(res);
}
async function unwrap(res) {
  const text = await res.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    return { status: res.status, error: text.slice(0, 200) };
  }
  if (j.type === "result") {
    const d = devalue.parse(j.result ?? j.data);
    if (d && typeof d === "object" && "q" in d && d._ == null) {
      const first = Object.values(d.q)[0];
      return { status: res.status, data: first?.v, raw: first };
    }
    return { status: res.status, data: d && "_" in d ? d._ : d };
  }
  return { status: j.error?.status ?? res.status, ...j };
}

const form = (html, part) => {
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const a = /\baction="([^"]*)"/i.exec(m[1])?.[1];
    if (!a || !a.includes(part)) continue;
    const f = new URLSearchParams();
    for (const i of m[2].matchAll(/<input\b[^>]*>/gi)) {
      const n = /\bname="([^"]*)"/i.exec(i[0])?.[1];
      if (n)
        f.set(
          n,
          (/\bvalue="([^"]*)"/i.exec(i[0])?.[1] ?? "")
            .replace(/&amp;/g, "&")
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'"),
        );
    }
    return { action: a.replace(/&amp;/g, "&"), fields: f };
  }
  throw new Error("no form " + part);
};
const post = (f, extra) => {
  const b = new URLSearchParams(f.fields);
  for (const [k, v] of Object.entries(extra)) b.set(k, v);
  return fetch(f.action, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: b,
    redirect: "manual",
  });
};

// Remote forms: the action URL carries a build-specific hash, so read it off the rendered page
// (/admin renders both the sign-in and the sign-out form, depending on who is looking).
async function submitRemote(jar, pagePath, hasField, overrides) {
  const html = await (await http(jar, pagePath)).text();
  for (const m of html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)) {
    const action = /\baction="([^"]*)"/i.exec(m[1])?.[1];
    if (!action || !action.includes("?/remote=")) continue;
    // field names carry the form id (`handle/<hash>/login`); overrides are given by the bare name
    const fields = new FormData();
    for (const i of m[2].matchAll(/<input\b[^>]*>/gi)) {
      const n = /\bname="([^"]*)"/i.exec(i[0])?.[1];
      if (n)
        fields.set(
          n,
          (/\bvalue="([^"]*)"/i.exec(i[0])?.[1] ?? "")
            .replace(/&amp;/g, "&")
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'"),
        );
    }
    const names = [...fields.keys()];
    const bare = (n) => n.split("/")[0];
    if (
      hasField ? !names.some((k) => bare(k) === hasField) : names.some((k) => bare(k) === "handle")
    )
      continue;
    for (const [k, v] of Object.entries(overrides))
      fields.set(
        names.find((n) => bare(n) === k),
        v,
      );
    return http(jar, new URL(action.replace(/&amp;/g, "&"), BASE + pagePath).href, {
      method: "POST",
      headers: { origin: BASE, accept: "text/html" },
      body: fields,
    });
  }
  throw new Error("no remote form on " + pagePath + (hasField ? " with field " + hasField : ""));
}
const logoutVia = (jar, page, ret) => submitRemote(jar, page, null, { return: ret });

async function signIn(jar, who, handle, ret = "/") {
  const start = await submitRemote(jar, "/admin", "handle", { handle: who, return: ret });
  if (start.status !== 303)
    throw new Error("login answered " + start.status + " " + (await start.text()).slice(0, 200));
  const auth = start.headers.get("location");
  const page = await (await fetch(auth)).text();
  const consent = await (
    await post(form(page, "/oauth/authorize/sign-in"), { account: handle })
  ).text();
  const decided = await post(form(consent, "/oauth/authorize/decide"), { decision: "allow" });
  const cb = decided.headers.get("location");
  const back = await http(jar, cb);
  // The callback navigates in HTML so Netlify cannot forward the OAuth query.
  const html = await back.text();
  const landed =
    back.status === 200 &&
    jar.c.has("ecc_session") &&
    html.includes(`location.replace(${JSON.stringify(ret)});`) &&
    html.includes(`http-equiv="refresh" content="0;url=${ret}"`);
  return {
    status: back.status,
    landed,
    cookie: jar.c.has("ecc_session"),
  };
}

const hash = async (file, name) => {
  const t = await (await fetch(BASE + "/src/" + file)).text();
  return new RegExp("export const " + name + " = __remote\\.\\w+\\('([^']+)'").exec(t)[1];
};
const ids = {
  viewer: await hash("lib/auth/viewer.remote.ts", "getViewer"),
  like: await hash("lib/corpse/likes.remote.ts", "toggleLike"),
  likeState: await hash("lib/corpse/likes.remote.ts", "getLikeState"),
  save: await hash("routes/(site)/draw/draw.remote.ts", "saveDrawing"),
  gallery: await hash("routes/(site)/gallery/gallery.remote.ts", "listGallery"),
  summaries: await hash("routes/admin/admin.remote.ts", "summaries"),
  recent: await hash("routes/admin/admin.remote.ts", "recentActions"),
  setSiteMode: await hash("routes/admin/admin.remote.ts", "setSiteMode"),
  setHidden: await hash("routes/admin/browse/browse.remote.ts", "setHidden"),
};

const guest = new Jar();
if (guestFixture) {
  const blank = await http(guest, "/gallery");
  check("anonymous gallery issues no cookie", blank.ok && guest.c.size === 0);
  const draw = await http(guest, "/draw");
  const token = guest.c.get(GUEST_SESSION);
  const cookie = draw.headers.getSetCookie().find((line) => line.startsWith(`${GUEST_SESSION}=`));
  check(
    "guest draw issues a separate expiring HttpOnly session",
    token &&
      /HttpOnly/i.test(cookie) &&
      /Max-Age=3600/i.test(cookie) &&
      !guest.c.has("ecc_session"),
  );
  await http(guest, "/draw");
  check("guest reload keeps its session", token && guest.c.get(GUEST_SESSION) === token);
  const otherGuest = new Jar();
  await http(otherGuest, "/draw");
  check(
    "separate guest browsers have separate sessions",
    otherGuest.c.get(GUEST_SESSION) && otherGuest.c.get(GUEST_SESSION) !== token,
  );
  const drawing = {
    type: "mid",
    title: "guest drawing",
    artist: "local guest",
    drawing: Fixtures.drawing("mid", 8),
    siblings: {},
    repo: OTHER_DID,
  };
  const forged = new Jar();
  forged.c.set(GUEST_SESSION, `${token.slice(0, -1)}${token.endsWith("0") ? "1" : "0"}`);
  check(
    "forged guest session cannot draw",
    (await remote(forged, ids.save, drawing, "command")).status === 403,
  );
  const saved = await remote(guest, ids.save, drawing, "command");
  const service = process.env.ECC_SERVICE_DID;
  check(
    "guest section uses only the configured service repo",
    service && saved.data?.sectionUri?.startsWith(`at://${service}/`),
    JSON.stringify(saved.data),
  );
  if (saved.data?.sectionUri) {
    const [repo, collection, rkey] = saved.data.sectionUri.slice(5).split("/");
    const read = new URL("/xrpc/com.atproto.repo.getRecord", PDS);
    read.search = new URLSearchParams({ repo, collection, rkey });
    const record = await (await fetch(read)).json();
    check("guest byline survives the PDS write", record.value?.artist === drawing.artist);
  }
}
const g = await remote(guest, ids.viewer, undefined, "query");
check("guest has no viewer", g.data === null, JSON.stringify(g));

const gal = await remote(guest, ids.gallery, { filter: "mid", sort: "date", page: 0 }, "query");
const target = gal.data.items[0];
const gl = await remote(guest, ids.like, { collection: "sections", uri: target.uri }, "command");
check("guest like is refused (401)", gl.status === 401, JSON.stringify(gl).slice(0, 160));
const ga = await http(guest, "/admin");
const gah = await ga.text();
check(
  "guest /admin shows the door, not the dashboard",
  ga.status === 200 && gah.includes("admin sign-in"),
);
const gs = await remote(guest, ids.summaries, undefined, "query");
check(
  "guest admin remote is refused",
  gs.status === 401 || gs.status === 403,
  "status " + gs.status,
);

// other account (not on the allowlist)
const other = new Jar();
if (guestFixture) await http(other, "/draw");
const guestBeforeSignIn = other.c.get(GUEST_SESSION);
// the other account signs in by DID, the admin by handle (L13: handles verify against the box)
const so = await signIn(other, OTHER_DID, OTHER_HANDLE, "/");
check(
  "other signs in (callback sets session cookie, redirects back)",
  so.landed,
  JSON.stringify(so),
);
const ov = await remote(other, ids.viewer, undefined, "query");
check("viewer is the other account", ov.data?.did === OTHER_DID, JSON.stringify(ov.data));
if (guestFixture) {
  check(
    "OAuth wins with the guest cookie still present",
    guestBeforeSignIn &&
      other.c.get(GUEST_SESSION) === guestBeforeSignIn &&
      ov.data?.did === OTHER_DID,
  );
}

const saved = await remote(
  other,
  ids.save,
  {
    type: "mid",
    title: "other middle",
    artist: "ignored typed name",
    drawing: Fixtures.drawing("mid", 7),
    siblings: {},
  },
  "command",
);
check(
  "signed-in draw saved",
  saved.status === 200 && saved.data?.sectionUri?.includes(OTHER_DID),
  JSON.stringify(saved).slice(0, 300),
);
if (saved.data) {
  const rec = await (
    await fetch(
      PDS +
        "/xrpc/com.atproto.repo.listRecords?repo=" +
        OTHER_DID +
        "&collection=club.exquisitecorpse.section",
    )
  ).json();
  check(
    "section record is in the artist's own PDS repo",
    rec.records.some((r) => r.uri === saved.data.sectionUri),
  );
  const pageHtml = await (
    await http(
      guest,
      new URL(
        saved.data.sectionUri.replace("at://", "/@").replace("/club.exquisitecorpse.section", ""),
        BASE,
      ).pathname,
    )
  ).text();
  check(
    "section page shows 'by @…' as a link to the artist",
    /href="\/@[^"]+"[^>]*>@/.test(pageHtml),
  );

  const like = await remote(
    other,
    ids.like,
    { collection: "sections", uri: saved.data.sectionUri },
    "command",
  );
  check(
    "like: liked, count 1",
    like.data?.liked === true && like.data?.likes === 1,
    JSON.stringify(like.data),
  );
  const lrec = await (
    await fetch(
      PDS +
        "/xrpc/com.atproto.repo.listRecords?repo=" +
        OTHER_DID +
        "&collection=club.exquisitecorpse.like",
    )
  ).json();
  check("like record is in the liker's repo", lrec.records.length === 1);
  const st = await remote(
    other,
    ids.likeState,
    { collection: "sections", uri: saved.data.sectionUri },
    "query",
  );
  check("like state for the liker", st.data?.liked === true, JSON.stringify(st.data));
  const gst = await remote(
    guest,
    ids.likeState,
    { collection: "sections", uri: saved.data.sectionUri },
    "query",
  );
  check(
    "guest sees the count but not liked",
    gst.data?.liked === false && gst.data?.likes === 1,
    JSON.stringify(gst.data),
  );
  const unlike = await remote(
    other,
    ids.like,
    { collection: "sections", uri: saved.data.sectionUri },
    "command",
  );
  check(
    "unlike: not liked, count 0",
    unlike.data?.liked === false && unlike.data?.likes === 0,
    JSON.stringify(unlike.data),
  );
  const lrec2 = await (
    await fetch(
      PDS +
        "/xrpc/com.atproto.repo.listRecords?repo=" +
        OTHER_DID +
        "&collection=club.exquisitecorpse.like",
    )
  ).json();
  check("like record is gone", lrec2.records.length === 0);
}

// admin
const oa = await http(other, "/admin");
const oah = await oa.text();
check(
  "non-allowlisted account is refused at /admin",
  oah.includes("isn&#39;t on the admin list") || oah.includes("isn't on the admin list"),
);
const os = await remote(other, ids.summaries, undefined, "query");
check(
  "non-allowlisted account is refused by admin remotes",
  os.status === 401 || os.status === 403,
  "status " + os.status,
);

const admin = new Jar();
const sa = await signIn(admin, ADMIN_HANDLE, ADMIN_HANDLE, "/admin");
check("admin signs in and returns to /admin", sa.landed, JSON.stringify(sa));
const aa = await http(admin, "/admin");
const aah = await aa.text();
check("allowlisted account gets the dashboard", aa.status === 200 && aah.includes("data check"));
const as = await remote(admin, ids.summaries, undefined, "query");
check(
  "allowlisted account can call admin remotes",
  as.status === 200 && as.data?.sections?.length > 0,
  "status " + as.status,
);
if (saved.data) {
  const hid = await remote(
    admin,
    ids.setHidden,
    { collection: "sections", ids: [saved.data.sectionId], hidden: true },
    "command",
  );
  check("admin hide works", hid.status === 200, JSON.stringify(hid).slice(0, 200));
  const act = await remote(admin, ids.recent, undefined, "query");
  check(
    "audit row records the admin's DID",
    act.data?.some?.((a) => JSON.stringify(a).includes(ADMIN_DID)),
    JSON.stringify(act.data?.[0]).slice(0, 300),
  );
}

// sign out, then in again, then /admin (the earlier unexplained refusal)
{
  const out1 = await logoutVia(admin, "/admin", "/admin");
  check("admin signs out", out1.status === 303);
  const gone = await http(admin, "/admin");
  const goneHtml = await gone.text();
  check("signed-out admin sees the door", goneHtml.includes("admin sign-in"));
  const again = await signIn(admin, ADMIN_HANDLE, ADMIN_HANDLE, "/admin");
  check("admin signs in again", again.landed, JSON.stringify(again));
  const back = await http(admin, "/admin");
  const backHtml = await back.text();
  check(
    "/admin lets the same account in after sign-out and sign-in",
    back.status === 200 && backHtml.includes("data check"),
  );
  const sum2 = await remote(admin, ids.summaries, undefined, "query");
  check(
    "admin remotes work after sign-out and sign-in",
    sum2.status === 200,
    "status " + sum2.status,
  );

  // a second device: signing in again must not log the first one out
  const second = new Jar();
  const sec = await signIn(second, ADMIN_HANDLE, ADMIN_HANDLE, "/admin");
  check("a second browser signs in as admin", sec.landed, JSON.stringify(sec));
  const first = await remote(admin, ids.viewer, undefined, "query");
  check(
    "the first browser is still signed in after a second sign-in",
    first.data?.did === ADMIN_DID,
    JSON.stringify(first.data),
  );
}

// A fresh browser must be able to sign in and reopen a closed site.
const closed = await remote(admin, ids.setSiteMode, "closed", "command");
check("admin closes the site", closed.data?.mode === "closed", JSON.stringify(closed));
try {
  check("guest sees the holding page", (await http(guest, "/gallery")).status === 503);
  check("signed-in non-admin remains gated", (await http(other, "/gallery")).status === 503);
  check(
    "non-admin cannot reopen the site",
    (await remote(other, ids.setSiteMode, "open", "command")).status === 503,
  );
  const metadata = await http(guest, "/oauth-client-metadata.json");
  check(
    "OAuth metadata is public while closed",
    metadata.ok && typeof (await metadata.json()).client_id === "string",
  );
  check(
    "OAuth callback still requires a browser binding while closed",
    (await http(guest, "/oauth/callback")).status === 400,
  );
  check(
    "OAuth exception does not cover neighboring paths",
    (await http(guest, "/oauth/callback-extra")).status === 503 &&
      (await http(guest, "/oauth-client-metadata.json-extra")).status === 503,
  );
  const recovery = new Jar();
  const signedIn = await signIn(recovery, ADMIN_HANDLE, ADMIN_HANDLE, "/admin");
  check("fresh admin signs in while closed", signedIn.landed, JSON.stringify(signedIn));
  const reopened = await remote(recovery, ids.setSiteMode, "open", "command");
  check("fresh admin reopens the site", reopened.data?.mode === "open", JSON.stringify(reopened));
  check("guest can browse after reopening", (await http(guest, "/gallery")).status === 200);
} finally {
  if ((await http(guest, "/gallery")).status === 503)
    await remote(admin, ids.setSiteMode, "open", "command");
}

// sign out revokes
const out = await logoutVia(other, "/admin", "/");
check("logout redirects", out.status === 303);
const ov2 = await remote(other, ids.viewer, undefined, "query");
check("after logout the viewer is gone", ov2.data === null);
const stale = new Jar();
stale.c.set("ecc_session", "forged-token-123");
const sv = await remote(stale, ids.viewer, undefined, "query");
check("a forged session cookie is anonymous", sv.data === null);

console.log(failures ? failures + " FAILED" : "ALL PASSED");
process.exit(failures ? 1 : 0);
