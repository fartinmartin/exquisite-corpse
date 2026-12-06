import { error } from "@sveltejs/kit";
import { Og } from "@ecc/core";
import { Thumbs, type Collection } from "@ecc/firestore";
import { isAdmin } from "#lib/server/admin.ts";
import { serverCanvas } from "#lib/server/canvas.ts";
import { readCached, writeCached } from "#lib/server/thumbs.ts";
import type { RequestHandler } from "./$types";

const COLLECTIONS: Collection[] = ["sections", "corpses"];

/**
 * A 1200×630 link-preview card: the section or corpse mounted on the site's
 * dotted background, so previews fill the 1.91:1 embed area instead of being
 * letterboxed.
 *
 * Same lookup and caching as `/thumbs`: CDN → Netlify Blobs → render, with
 * `?v=<renderVersion>-<thumbVersion>` making versioned URLs immutable.
 */
export const GET: RequestHandler = async ({ params, url, cookies }) => {
  const collection = params.collection as Collection;
  if (!COLLECTIONS.includes(collection)) error(404, "not found");

  const version = url.searchParams.get("v");
  const cache = version ? "public, max-age=31536000, immutable" : "public, max-age=300";
  const headers = {
    "cache-control": cache,
    "netlify-cdn-cache-control": `${cache}, durable`,
    // Shares the thumbnail's purge tag, so hiding or deleting an item drops both.
    "netlify-cache-id": `thumb:${collection}:${params.id}`,
  };

  // Lives under the item's thumbnail prefix, so `forgetThumbs` clears it too.
  const key = `${collection}/${params.id}/og/${version ?? "latest"}`;
  const cached = version ? await readCached(key) : null;
  if (cached) return image(cached, { ...headers, "x-og-source": "blob" });

  const source = await Thumbs.drawings(collection, params.id, { includeHidden: isAdmin(cookies) });
  if (source instanceof Thumbs.ThumbNotFoundError) error(404, "not found");
  if (source instanceof Error) error(500, source.message);

  const rendered = await Og.renderOg(source.drawings, {
    key,
    createCanvas: await serverCanvas(),
  });
  if (rendered instanceof Error) {
    console.error(rendered.message, rendered.cause);
    error(500, "og render failed");
  }

  if (source.hidden) {
    // Admin viewing a hidden item: never cached, never shared.
    const noStore = "private, no-store";
    return image(rendered, {
      ...headers,
      "cache-control": noStore,
      "netlify-cdn-cache-control": noStore,
      "x-og-source": "render-hidden",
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
