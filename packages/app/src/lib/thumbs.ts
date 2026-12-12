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
  did: string;
  /** The record CID. */
  cid: string;
  /** Corpses only: their record doesn't change when a section is hidden or deleted. */
  panelKey?: string;
}

/** The `?v=` of an item's images: new content, new URL, so old renders are never reused. */
export function imageVersion({ cid, panelKey }: Pick<ThumbRef, "cid" | "panelKey">): string {
  return [RENDER_VERSION, cid, panelKey].filter(Boolean).join("-");
}

/** Cache-forever URL for a thumbnail rendered from the item's drawing(s). */
export function thumbUrl(collection: Collection, item: ThumbRef): string {
  return `/thumbs/${collection}/${item.did}/${item.id}?v=${imageVersion(item)}`;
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
    url: `${origin}/og/${collection}/${item.did}/${item.id}?v=${imageVersion(item)}`,
    width: OG_WIDTH,
    height: OG_HEIGHT,
  };
}
