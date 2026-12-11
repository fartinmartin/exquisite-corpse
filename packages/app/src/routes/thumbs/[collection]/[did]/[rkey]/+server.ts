import { error } from "@sveltejs/kit";
import { Thumb, type Compose } from "@ecc/core";
import { CORPSE_COLLECTION, SECTION_COLLECTION } from "@ecc/loom";
import { isAdmin } from "#lib/server/admin.ts";
import { serverCanvas } from "#lib/server/canvas.ts";
import { readCached, writeCached } from "#lib/server/thumbs.ts";
import { getLoom } from "#lib/server/loom.ts";
import type { RequestHandler } from "./$types";

/**
 * A loom section or corpse thumbnail, keyed by `collection/did/rkey` and
 * versioned by the record CID. Lookup order: CDN → Blobs → render.
 * CDN/Blob keys carry the version, so a versioned response is immutable.
 */
export const GET: RequestHandler = async ({ params, url, cookies }) => {
  const collection = params.collection === "sections" ? "sections" : params.collection === "corpses" ? "corpses" : null;
  if (collection === null) error(404, "not found");

  const version = url.searchParams.get("v");
  const cache = version ? "public, max-age=31536000, immutable" : "public, max-age=300";
  const headers = {
    "cache-control": cache,
    "netlify-cdn-cache-control": `${cache}, durable`,
    "netlify-cache-id": `thumb:${collection}:${params.did}:${params.rkey}`,
  };

  const key = `${collection}/${params.did}/${params.rkey}/${version ?? "latest"}`;
  const cached = version ? await readCached(key) : null;
  if (cached) return image(cached, "image/webp", { ...headers, "x-thumb-source": "blob" });

  const { client } = await getLoom();
  const includeHidden = isAdmin(cookies);
  const uri = `at://${params.did}/${collection === "sections" ? SECTION_COLLECTION : CORPSE_COLLECTION}/${params.rkey}`;

  let panels: Compose.Panel[];
  let hidden = false;
  if (collection === "sections") {
    const section = await client.Sections.detail(uri, includeHidden);
    if (section === null) error(404, "thumb not found");
    panels = [{ kind: "drawing", drawing: section.drawing }];
    hidden = section.hidden;
  } else {
    const corpse = await client.Corpses.detail(uri, includeHidden);
    if (corpse === null) error(404, "thumb not found");
    panels = (["top", "mid", "bot"] as const).map((type) => {
      const panel = corpse.panels[type];
      return panel.state === "present" && panel.section !== undefined
        ? ({ kind: "drawing", drawing: panel.section.drawing } as const)
        : ({ kind: "tombstone" } as const);
    });
    hidden = corpse.hidden;
  }

  const rendered = await Thumb.renderThumbPanels(panels, {
    key,
    createCanvas: await serverCanvas(),
  });
  if (rendered instanceof Error) {
    console.error(rendered.message, rendered.cause);
    error(500, rendered.message);
  }

  if (hidden) {
    const noStore = "private, no-store";
    return image(rendered, "image/webp", {
      ...headers,
      "cache-control": noStore,
      "netlify-cdn-cache-control": noStore,
      "x-thumb-source": "render-hidden",
    });
  }

  if (version) await writeCached(key, rendered);
  return image(rendered, "image/webp", { ...headers, "x-thumb-source": "render" });
};

function image(bytes: Uint8Array<ArrayBuffer>, contentType: string, headers: Record<string, string>) {
  return new Response(bytes, {
    headers: { ...headers, "content-type": contentType, "content-length": String(bytes.byteLength) },
  });
}
