/**
 * Phase 6 end to end, with the app's records on a Vivarium PDS (never a real
 * account). Start Vivarium and the dev server like `signin-smoke.mjs`, plus:
 *
 *   ECC_SERVICE_PDS=$VIVARIUM_URL ECC_SERVICE_DID=<app did> ECC_SERVICE_HANDLE=<app handle> \
 *     ECC_SERVICE_PASSWORD=x ECC_FIXTURES=1 ECC_PLC_URL=$VIVARIUM_URL pnpm exec vite dev ...
 *
 *   VIVARIUM_URL=... node scripts/phase6-smoke.mjs seed    # draws; prints state to a file
 *   (delete one artist section and edit another directly on the PDS, restart the server)
 *   VIVARIUM_URL=... node scripts/phase6-smoke.mjs check   # reads the state file
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const devalue = await import(
  createRequire(require.resolve("@sveltejs/kit/package.json")).resolve("devalue")
);
import { fixtureDrawing } from "@ecc/loom";
const PDS = process.env.VIVARIUM_URL ?? "http://localhost:2583";
const BASE = process.env.SMOKE_BASE ?? "http://127.0.0.1:5173";
const STATE = process.env.PHASE6_STATE ?? "phase6-state.json";
const mode = process.argv[2];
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
  return {
    status: back.status,
    location: back.headers.get("location"),
    cookie: jar.c.has("ecc_session"),
  };
}

const hash = async (file, name) => {
  const t = await (await fetch(BASE + "/src/" + file)).text();
  return new RegExp("export const " + name + " = __remote\\.\\w+\\('([^']+)'").exec(t)[1];
};
const id = await hash("routes/draw/draw.remote.ts", "saveDrawing");
const save = (jar, type, title, seed) =>
  remote(
    jar,
    id,
    { type, title, artist: "Gus", drawing: fixtureDrawing(type, seed), siblings: {} },
    "command",
  );
const rkey = (uri) => uri.split("/").pop();
const listed = async (did, collection) =>
  (
    await (
      await fetch(
        PDS +
          "/xrpc/com.atproto.repo.listRecords?" +
          new URLSearchParams({ repo: did, collection }),
      )
    ).json()
  ).records;
const page = async (path) => {
  const r = await fetch(BASE + path);
  return {
    status: r.status,
    type: r.headers.get("content-type"),
    text: r.headers.get("content-type")?.includes("html") ? await r.text() : "",
  };
};

if (mode === "seed") {
  const ARTIST_HANDLE = process.env.SMOKE_ARTIST_HANDLE,
    ARTIST_DID = process.env.SMOKE_ARTIST_DID,
    APP_DID = process.env.ECC_SERVICE_DID;
  const guest = new Jar();
  const g1 = await save(guest, "top", "guest top", 1),
    g2 = await save(guest, "bot", "guest bottom", 2);
  check(
    "guest draws land in the app repo",
    g1.data?.sectionUri?.includes(APP_DID) && g2.data?.sectionUri?.includes(APP_DID),
    JSON.stringify(g1).slice(0, 200),
  );
  const artist = new Jar();
  const s = await signIn(artist, ARTIST_HANDLE, ARTIST_HANDLE, "/");
  check("artist signs in by handle", s.status === 303 && s.cookie, JSON.stringify(s));
  const gone = await save(artist, "mid", "soon gone", 3),
    edited = await save(artist, "mid", "to be edited", 4);
  check(
    "signed-in draws land in the artist's repo",
    gone.data?.sectionUri?.includes(ARTIST_DID) && gone.data?.corpseUri?.includes(APP_DID),
    JSON.stringify(gone).slice(0, 200),
  );
  check(
    "app repo holds the sections, corpses and lexicons",
    (await listed(APP_DID, "club.exquisitecorpse.section")).length === 2 &&
      (await listed(APP_DID, "club.exquisitecorpse.corpse")).length === 4 &&
      (await listed(APP_DID, "com.atproto.lexicon.schema")).length === 3,
  );
  const c = await page("/corpse/" + rkey(gone.data.corpseUri));
  check(
    "corpse page shows the section before it is gone",
    c.status === 200 && !c.text.includes("this section is gone"),
  );
  writeFileSync(
    STATE,
    JSON.stringify({ gone: gone.data, edited: edited.data, ARTIST_DID, APP_DID }),
  );
} else {
  const { gone, edited, ARTIST_DID, APP_DID } = JSON.parse(readFileSync(STATE, "utf8"));
  for (const [name, item, problem] of [
    ["deleted", gone, "missing"],
    ["edited", edited, "changed"],
  ]) {
    const c = await page("/corpse/" + rkey(item.corpseUri));
    check(
      name + ": corpse page is public with a tombstone section",
      c.status === 200 && c.text.includes("this section is gone"),
      "status " + c.status,
    );
    const a = await page("/@" + ARTIST_DID);
    check(name + ": artist page renders", a.status === 200);
    const t = await page("/thumbs/corpses/" + APP_DID + "/" + rkey(item.corpseUri));
    check(
      name + ": thumb renders",
      t.status === 200 && /image/.test(t.type ?? ""),
      "status " + t.status + " " + t.type,
    );
    const o = await page("/og/corpses/" + APP_DID + "/" + rkey(item.corpseUri));
    check(
      name + ": og image renders",
      o.status === 200 && /image/.test(o.type ?? ""),
      "status " + o.status + " " + o.type,
    );
  }
  const sect = await page("/@" + ARTIST_DID + "/" + rkey(gone.sectionUri));
  check("the deleted section's page is a 404", sect.status === 404, "status " + sect.status);
  const sect2 = await page("/@" + ARTIST_DID + "/" + rkey(edited.sectionUri));
  check(
    "the edited section's page shows its new title",
    sect2.status === 200 && sect2.text.includes("edited elsewhere"),
    "status " + sect2.status,
  );
}
console.log(failures ? failures + " FAILED" : "ALL PASSED");
process.exit(failures ? 1 : 0);
