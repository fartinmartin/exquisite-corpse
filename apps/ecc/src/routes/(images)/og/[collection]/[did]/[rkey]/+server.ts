import { error } from "@sveltejs/kit";
import { Og } from "@ecc/core/render";
import { isAdmin } from "#lib/server/admin.ts";
import { serverCanvas } from "#lib/server/canvas.ts";
import { readCached, writeCached } from "#lib/server/thumbs.ts";
import { renderSource } from "#lib/server/render-source.ts";
import type { RequestHandler } from "./$types";

/** A 1200×630 link card for a loom record, keyed by collection/did/rkey. */
export const GET: RequestHandler = async ({ params, url, cookies, request }) => {
  const collection =
    params.collection === "sections"
      ? "sections"
      : params.collection === "corpses"
        ? "corpses"
        : null;
  if (collection === null) error(404, "not found");

  const version = url.searchParams.get("v");
  const cache = version ? "public, max-age=31536000, immutable" : "public, max-age=300";
  const headers = {
    "cache-control": cache,
    "netlify-cdn-cache-control": `${cache}, durable`,
    "netlify-cache-id": `thumb:${collection}:${params.did}:${params.rkey}`,
  };

  const key = `${collection}/${params.did}/${params.rkey}/og/${version ?? "latest"}`;
  const cached = version ? await readCached(key) : null;
  if (cached) return image(cached, { ...headers, "x-og-source": "blob" });

  const source = await renderSource({
    collection,
    did: params.did,
    rkey: params.rkey,
    admin: await isAdmin({ cookies, request }),
  });
  if (source === null) error(404, "not found");
  const { panels, hidden } = source;

  const rendered = await Og.renderPanels(panels, { key, createCanvas: await serverCanvas() });
  if (rendered instanceof Error) {
    console.error(rendered.message, rendered.cause);
    error(500, "og render failed");
  }

  if (hidden) {
    const noStore = "private, no-store";
    return image(rendered, {
      ...headers,
      "cache-control": noStore,
      "netlify-cdn-cache-control": noStore,
      "x-og-source": "render-hidden",
    });
  }

  // A `?v=` that isn't the current one is never stored: anyone can type one, and
  // a stored render would outlive a later hide or delete at that URL.
  if (version && version !== source.version) {
    const short = "public, max-age=300";
    return image(rendered, {
      ...headers,
      "cache-control": short,
      "netlify-cdn-cache-control": short,
      "x-og-source": "render-stale",
    });
  }

  if (version) await writeCached(key, rendered);
  return image(rendered, { ...headers, "x-og-source": "render" });
};

function image(bytes: Uint8Array<ArrayBuffer>, headers: Record<string, string>) {
  return new Response(bytes, {
    headers: {
      ...headers,
      "content-type": "image/jpeg",
      "content-length": String(bytes.byteLength),
    },
  });
}
