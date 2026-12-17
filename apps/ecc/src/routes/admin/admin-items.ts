import type { Collection } from "#lib/types.ts";
import { thumbUrl, type ThumbRef } from "#lib/thumbs.ts";

/** The admin workbench, opened on a collection and optionally on one item. */
export function browseHref(collection: Collection, { id }: { id?: string } = {}): string {
  const params = new URLSearchParams();
  if (collection === "corpses") params.set("c", "corpses");
  if (id) params.set("open", `${collection}:${id}`);
  const query = params.toString();
  return `/admin/browse${query ? `?${query}` : ""}`;
}

/**
 * Thumb URL for admin views. Fetched directly rather than through the Image
 * CDN, because the CDN fetches without the admin cookie and hidden items would
 * 404 there.
 */
export function adminThumb(collection: Collection, item: ThumbRef): string {
  return thumbUrl(collection, item);
}
