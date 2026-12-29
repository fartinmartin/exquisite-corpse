import { query } from "$app/server";
import * as v from "valibot";
import { getLoom, resolveHandles } from "#lib/server/loom.ts";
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
    const result = await client.Corpses.list({ offset, limit: pageSize, sort: input.sort });
    return {
      kind: "corpses" as const,
      items: result.items.map(corpseView),
      page: result.page,
      hasMore: result.hasMore,
    };
  }

  const result = await client.Sections.list({
    type: input.filter,
    offset,
    limit: pageSize,
    sort: input.sort,
  });
  const handles = await resolveHandles(result.items.map((item) => item.did));
  return {
    kind: "sections" as const,
    items: result.items.map((item) => sectionView(item, handles)),
    page: result.page,
    hasMore: result.hasMore,
  };
});
