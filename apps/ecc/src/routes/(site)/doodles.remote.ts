import { query } from "$app/server";
import { getLoom, resolveHandles } from "#lib/server/loom.ts";
import { sectionView } from "#lib/server/loom-views.ts";
import { thumbUrl } from "#lib/thumbs.ts";

/**
 * Real sections to scatter around the page as loose doodles — a few of each
 * kind, interleaved so neighbours differ. A small pool (18) so rotation has
 * something to swap in. Thumbs are server-rendered PNGs (/thumbs).
 */
export const doodles = query(async () => {
  const { client } = await getLoom();
  const lists = await Promise.all(
    (["top", "mid", "bot"] as const).map((type) => client.Sections.list({ type, limit: 6 })),
  );

  const handles = await resolveHandles([]);

  const picked: { id: string; thumb: string }[] = [];
  for (let i = 0; i < 6; i++) {
    for (const list of lists) {
      const item = list.items[i];
      if (item) {
        const view = sectionView(item, handles);
        picked.push({ id: view.id, thumb: thumbUrl("sections", view) });
      }
    }
  }
  return picked;
});
