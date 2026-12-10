import { error } from "@sveltejs/kit";
import { query } from "$app/server";
import * as v from "valibot";
import { getLoom } from "#lib/server/loom.ts";
import { didForHandle } from "#lib/server/loom.ts";
import { sectionView } from "#lib/server/loom-views.ts";

/** An artist page: every section that DID has drawn. Handles other than the club's need L9. */
export const getArtist = query(v.object({ handle: v.string() }), async ({ handle }) => {
  const did = didForHandle(handle);
  if (did === null) error(404, "artist not found");
  const { client } = await getLoom();
  const page = await client.Sections.list({ did, limit: 100 });
  return { did, handle, sections: page.items.map(sectionView) };
});
