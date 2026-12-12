import { getStore } from "@netlify/blobs";

/**
 * The store is site-wide: previews and production share it. That's safe
 * because keys contain the render version and the content depends only on
 * the data. So any change to rendering must bump `RENDER_VERSION` in
 * `lib/thumbs.ts`, or a preview could overwrite production thumbs.
 *
 * Rendered thumbs persist in Netlify Blobs so a deploy (which empties the CDN)
 * doesn't mean re-rendering everything. Outside Netlify there's no store and
 * every miss renders, which is fine for local dev.
 */
function store() {
  try {
    return getStore("thumbs");
  } catch {
    return null; // not on Netlify (no Blobs environment)
  }
}

export async function readCached(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const blob = await store()
    ?.get(key, { type: "arrayBuffer" })
    .catch(() => null);
  return blob ? new Uint8Array(blob) : null;
}

/** Best-effort: a failed write just means the next miss renders again. */
export async function writeCached(key: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
  await store()
    ?.set(key, bytes.buffer)
    .catch(() => {});
}

export interface ThumbTarget {
  collection: "sections" | "corpses";
  id: string;
  did: string;
}

/**
 * After a delete (or hide): drop every stored render of these thumbs and purge
 * them from the CDN. Thumbs are cached for a year and the `/thumbs` route
 * checks Blobs before Firestore, so without this a deleted drawing keeps
 * being served at its old URL.
 *
 * Best-effort: failures are logged, not thrown. The delete itself has already
 * happened and shouldn't be reported as failed.
 */
export async function forgetThumbs(targets: ThumbTarget[]): Promise<void> {
  if (targets.length === 0) return;

  const blobs = store();
  const removals = blobs
    ? targets.map(async ({ collection, did, id }) => {
        const { blobs: entries } = await blobs.list({ prefix: `${collection}/${did}/${id}/` });
        await Promise.all(entries.map((entry) => blobs.delete(entry.key)));
      })
    : [];

  const purge = import("@netlify/cache")
    .then(({ purgeCache }) =>
      purgeCache({
        tags: targets.map(({ collection, did, id }) => `thumb:${collection}:${did}:${id}`),
      }),
    )
    .catch((cause: unknown) => {
      // Throws outside Netlify (no purge token). Nothing is cached locally anyway.
      if (process.env.NETLIFY) throw cause;
    });

  const results = await Promise.allSettled([...removals, purge]);
  for (const result of results) {
    if (result.status === "rejected") console.error("forgetThumbs:", result.reason);
  }
}
