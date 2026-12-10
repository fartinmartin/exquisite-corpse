import { error } from "@sveltejs/kit";
import { query } from "$app/server";
import * as v from "valibot";
import { SECTION_COLLECTION } from "@ecc/loom";
import { getLoom } from "#lib/server/loom.ts";
import { didForHandle } from "#lib/server/loom.ts";
import { corpseView, sectionView, sectionWithDrawing } from "#lib/server/loom-views.ts";

const SectionTarget = v.object({ handle: v.string(), rkey: v.string() });

function uriFor(handle: string, rkey: string): string {
  const did = didForHandle(handle);
  if (did === null) error(404, "artist not found");
  return `at://${did}/${SECTION_COLLECTION}/${rkey}`;
}

/** Public section page data, by handle + rkey. Per-visitor like state comes from `getLikeState`. */
export const getSection = query(SectionTarget, async ({ handle, rkey }) => {
  const { client } = await getLoom();
  const uri = uriFor(handle, rkey);
  const section = await client.Sections.detail(uri);
  if (section === null) error(404, "section not found");

  const [featured, more] = await Promise.all([
    client.Corpses.forSection(uri),
    client.Sections.list({ did: section.did, type: section.type, limit: 50 }),
  ]);

  return {
    section: sectionWithDrawing(section),
    featuredIn: featured.map(corpseView),
    moreBy: more.items.filter((item) => item.uri !== uri).map(sectionView),
  };
});

/** Every creature the section is in, newest first: the section page plays through them. */
export const getSectionCreatures = query(SectionTarget, async ({ handle, rkey }) => {
  const { client } = await getLoom();
  const section = await client.Sections.detail(uriFor(handle, rkey));
  if (section === null) error(404, "section not found");
  const corpses = await client.Corpses.forSection(section.uri);
  return corpses.map(corpseView);
});
