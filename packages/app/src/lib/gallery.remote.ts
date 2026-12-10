import { query } from "$app/server";
import * as v from "valibot";
import { getLoom } from "#lib/server/loom.ts";
import { corpseView, sectionView } from "#lib/server/loom-views.ts";

const GalleryInput = v.object({
  filter: v.picklist(["corpses", "top", "mid", "bot"]),
  sort: v.picklist(["date", "likes"]),
  page: v.number(),
  pageSize: v.optional(v.number()),
});

export const listGallery = query(GalleryInput, async (input) => {
  const { client } = await getLoom();
  const pageSize = input.pageSize ?? (input.filter === "corpses" ? 9 : 21);
  const offset = input.page * pageSize;

  if (input.filter === "corpses") {
    const result = await client.Corpses.list({ offset, limit: pageSize });
    const items = result.items.map(corpseView);
    if (input.sort === "likes") items.sort((a, b) => b.likes - a.likes);
    return { kind: "corpses" as const, items, page: result.page, hasMore: result.hasMore };
  }

  const result = await client.Sections.list({ type: input.filter, offset, limit: pageSize });
  const items = result.items.map(sectionView);
  if (input.sort === "likes") items.sort((a, b) => b.likes - a.likes);
  return { kind: "sections" as const, items, page: result.page, hasMore: result.hasMore };
});
