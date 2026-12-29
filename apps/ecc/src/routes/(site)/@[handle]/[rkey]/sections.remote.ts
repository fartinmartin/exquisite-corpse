import { error } from "@sveltejs/kit";
import { query } from "$app/server";
import * as v from "valibot";
import { Collections } from "@ecc/core/server";
import { didForHandle, getLoom, resolveHandles } from "#lib/server/loom.ts";
import { corpseView, sectionView, sectionWithDrawing } from "#lib/server/loom-views.ts";

const SectionTarget = v.object({ handle: v.string(), rkey: v.string() });

async function uriFor(handle: string, rkey: string): Promise<string> {
  const did = await didForHandle(handle);
  if (did === null) error(404, "artist not found");
  return Collections.uri(did, Collections.SECTION_COLLECTION, rkey);
}

/** Public section page data, by handle + rkey. Per-visitor like state comes from `getLikeState`. */
export const getSection = query(SectionTarget, async ({ handle, rkey }) => {
  const { client } = await getLoom();
  const uri = await uriFor(handle, rkey);
  const section = await client.Sections.detail(uri);
  if (section === null) error(404, "section not found");

  const [featured, more] = await Promise.all([
    client.Corpses.forSection(uri),
    client.Sections.moreBy(section),
  ]);

  const handles = await resolveHandles([section.did, ...more.map((item) => item.did)]);
  return {
    section: sectionWithDrawing(section, handles),
    featuredIn: featured.map(corpseView),
    moreBy: more.map((item) => sectionView(item, handles)),
  };
});

/** Every corpse the section is in, newest first: the section page plays through them. */
export const getSectionCorpses = query(SectionTarget, async ({ handle, rkey }) => {
  const { client } = await getLoom();
  const section = await client.Sections.detail(await uriFor(handle, rkey));
  if (section === null) error(404, "section not found");
  const corpses = await client.Corpses.forSection(section.uri);
  return corpses.map(corpseView);
});
