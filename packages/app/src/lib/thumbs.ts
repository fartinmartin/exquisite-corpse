import type { Collection } from "#lib/types.ts";
import type { Compose } from "@ecc/core";

/** Set at build time from Netlify's `NETLIFY=true` build env (see vite.config.ts). */
declare const __NETLIFY_IMAGE_CDN__: boolean;

/**
 * The card size lives in `@ecc/core`'s OG renderer. Restated here because this
 * module also runs in the browser, and `@ecc/core`'s index pulls in the
 * server-only admin code (`node:crypto`).
 */
const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

const WIDTHS = [360, 720, 1080];

/** Gallery cells are ~172px wide on desktop and full-width on phones. */
const SIZES = "(max-width: 571px) 100vw, 172px";

/** Intrinsic aspect ratios, so the browser reserves space before the image loads. */
const DIMENSIONS: Record<Collection, { width: number; height: number }> = {
  corpses: { width: 540, height: 540 },
  sections: { width: 540, height: 180 },
};

/**
 * Bump when the rendered output changes (renderer, size, encoding), so every
 * thumb gets a new URL and blob key instead of the old render being served.
 */
const RENDER_VERSION = "r1";

export interface ThumbRef {
  id: string;
  /** Loom records key their URLs on the DID and record CID. */
  did?: string;
  cid?: string;
  /** Firestore-era items (still used by the admin until it moves) key on a counter. */
  thumbVersion?: number;
}

/**
 * Cache-forever URL for a thumbnail rendered from the item's drawing(s). A
 * loom record uses its CID as the version and its DID as a path segment; a
 * Firestore-era item keeps the old `/thumbs/<collection>/<id>` shape.
 */
export function thumbUrl(collection: Collection, item: ThumbRef): string {
  if (item.did !== undefined && item.cid !== undefined) {
    return `/thumbs/${collection}/${item.did}/${item.id}?v=${RENDER_VERSION}-${item.cid}`;
  }
  return `/thumbs/${collection}/${item.id}?v=${RENDER_VERSION}-${item.thumbVersion ?? 0}`;
}

function resized(source: string, width: number): string {
  return `/.netlify/images?url=${encodeURIComponent(source)}&w=${width}`;
}

/**
 * `<img>` attributes for a thumbnail. On Netlify, the Image CDN resizes the
 * 1080px render for each display size; elsewhere the render is served as-is.
 */
export function thumbAttrs(collection: Collection, item: ThumbRef) {
  const source = thumbUrl(collection, item);
  const base = { ...DIMENSIONS[collection], decoding: "async" as const };
  if (!__NETLIFY_IMAGE_CDN__) return { ...base, src: source };

  return {
    ...base,
    src: resized(source, WIDTHS[0]),
    srcset: WIDTHS.map((width) => `${resized(source, width)} ${width}w`).join(", "),
    sizes: SIZES,
  };
}

/**
 * Absolute image URL for link previews (og:image): a 1200×630 card with the
 * drawing framed on the site background, so embeds fill their 1.91:1 area.
 */
export function ogImage(collection: Collection, item: ThumbRef, origin: string): Compose.OgImage {
  return {
    url:
      item.did !== undefined && item.cid !== undefined
        ? `${origin}/og/${collection}/${item.did}/${item.id}?v=${RENDER_VERSION}-${item.cid}`
        : `${origin}/og/${collection}/${item.id}?v=${RENDER_VERSION}-${item.thumbVersion ?? 0}`,
    width: OG_WIDTH,
    height: OG_HEIGHT,
  };
}
