import { error } from "@sveltejs/kit";
import { query } from "$app/server";
import * as v from "valibot";
import { didForHandle, getLoom, resolveHandles } from "#lib/server/loom.ts";
import { sectionView } from "#lib/server/loom-views.ts";

/** An artist page: every section that DID has drawn, by handle or DID. */
export const getArtist = query(v.object({ handle: v.string() }), async ({ handle }) => {
  const did = await didForHandle(handle);
  if (did === null) error(404, "artist not found");
  const { client } = await getLoom();
  const page = await client.Sections.list({ did, limit: 100 });
  const handles = await resolveHandles([did]);
  return {
    did,
    handle: handles.get(did) ?? did,
    sections: page.items.map((item) => sectionView(item, handles)),
  };
});
